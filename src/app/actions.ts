"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { and, eq, gte, isNull, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { events, rsvps, type Event, type Rsvp } from "@/db/schema";
import { newSlug, newEditToken, newGuestToken, newId } from "@/lib/slug";
import { hashToken, tokenMatches } from "@/lib/tokens";
import { getRsvpByToken } from "@/lib/queries";
import { allow, clientIp } from "@/lib/ratelimit";
import {
  sendHostManageLink,
  sendGuestConfirmation,
  sendHostRsvpNotice,
  sendCancellationNotice,
  sendGuestDeclineReceipt,
  sendGuestChangeLink,
  sendSuggestionNote,
  sendVenueSuggestion,
} from "@/lib/email";
import { MAX_SUGGESTION_LENGTH } from "@/lib/suggestions";
import { readImage, saveImage } from "@/lib/images";
import { getVenue } from "@/lib/venues";
import {
  MAX_PRICE_CENTS,
  MIN_PRICE_CENTS,
  parseDollars,
  parseVenmoHandle,
  type PayMethod,
} from "@/lib/pricing";
import { createTicketCheckout, guestPayMethods, stripeEnabled } from "@/lib/stripe";
import { normalizeShortLink, shortLinkProblem } from "@/lib/shortlink";

export type FormState = {
  error?: string;
  ok?: boolean;
  status?: "going" | "cant";
  name?: string;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// A tripped honeypot means a bot filled a field humans never see. We reject
// without saying why, so scripts can't tell they've been caught.
const SPAM_MSG = "Something went wrong. Please try again.";
const RATE_MSG =
  "You're going a little fast. Give it a minute and try again.";

function str(formData: FormData, key: string): string {
  return (formData.get(key) ?? "").toString().trim();
}

function num(formData: FormData, key: string): number | null {
  const v = str(formData, key);
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// ---- Payments (optional) ----------------------------------------------------

type PaymentValues = {
  priceCents: number | null;
  payCash: boolean;
  payVenmo: boolean;
  payCard: boolean;
  venmoHandle: string | null;
};

const FREE: PaymentValues = {
  priceCents: null,
  payCash: false,
  payVenmo: false,
  payCard: false,
  venmoHandle: null,
};

const PRICE_RANGE = `between ${"$"}${MIN_PRICE_CENTS / 100} and ${"$"}${(
  MAX_PRICE_CENTS / 100
).toLocaleString("en-US")}`;

/** The payment fields shared by the create form and the host's settings. */
function paymentValues(formData: FormData): PaymentValues | { error: string } {
  if (str(formData, "cost") !== "paid") return FREE;

  const priceCents = parseDollars(str(formData, "price"));
  if (priceCents === null || priceCents < MIN_PRICE_CENTS || priceCents > MAX_PRICE_CENTS)
    return { error: `Set a price per person ${PRICE_RANGE}.` };

  const payCash = formData.get("payCash") === "on";
  const payVenmo = formData.get("payVenmo") === "on";
  const payCard = formData.get("payCard") === "on";
  if (!payCash && !payVenmo && !payCard)
    return { error: "Pick at least one way for guests to pay." };

  let venmoHandle: string | null = null;
  if (payVenmo) {
    venmoHandle = parseVenmoHandle(str(formData, "venmoHandle"));
    if (!venmoHandle)
      return {
        error:
          "That Venmo username doesn't look right. It's 5–30 letters, numbers, - or _.",
      };
  }
  if (payCard && !stripeEnabled())
    return { error: "Card payments aren't available right now." };

  return { priceCents, payCash, payVenmo, payCard, venmoHandle };
}

const NOT_ON_SALE =
  "This event isn't taking payments yet. The host is still setting things up, so check back soon.";

/** How a guest saying "I'm in" will pay, checked against what the event offers. */
async function chosenMethod(
  event: Event,
  formData: FormData
): Promise<{ method: PayMethod | null } | { error: string }> {
  if (!event.priceCents) return { method: null };
  const offered = await guestPayMethods(event);
  if (offered.length === 0) return { error: NOT_ON_SALE };
  const asked = str(formData, "payMethod") as PayMethod;
  const method = offered.includes(asked) ? asked : offered.length === 1 ? offered[0] : null;
  if (!method) return { error: "Pick how you'll pay." };
  return { method };
}

// ---- Custom short links -----------------------------------------------------

const LINK_TAKEN = "That custom link is taken. Try another.";

/**
 * The host's custom link from the form: null when left blank, or an error if
 * it's malformed, reserved, or already used by another event.
 */
async function shortLinkValue(
  formData: FormData,
  eventId?: string
): Promise<{ shortLink: string | null } | { error: string }> {
  const shortLink = normalizeShortLink(str(formData, "shortLink"));
  if (!shortLink) return { shortLink: null };
  const problem = shortLinkProblem(shortLink);
  if (problem) return { error: problem };
  const [owner] = await getDb()
    .select({ id: events.id })
    .from(events)
    .where(eq(events.shortLink, shortLink));
  if (owner && owner.id !== eventId) return { error: LINK_TAKEN };
  return { shortLink };
}

/** Two hosts racing for the same link: the unique index catches the loser. */
function isLinkClash(err: unknown): boolean {
  const e = err as { code?: string; constraint?: string; cause?: { code?: string } };
  return (e?.code ?? e?.cause?.code) === "23505";
}

// ---- Create event -----------------------------------------------------------

export async function createEvent(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const title = str(formData, "title");
  const eventDate = str(formData, "eventDate");
  const locationName = str(formData, "locationName");
  const hostName = str(formData, "hostName");
  const hostEmail = str(formData, "hostEmail");
  const timezone =
    str(formData, "timezone") || "America/Los_Angeles";

  if (!title) return { error: "Your event needs a name." };
  if (!eventDate) return { error: "Pick a date." };
  if (!locationName) return { error: "Add a location." };
  if (!hostName) return { error: "Add your name." };
  if (!EMAIL_RE.test(hostEmail))
    return { error: "Add a real email — that's where your host link goes." };

  const payment = paymentValues(formData);
  if ("error" in payment) return payment;

  const link = await shortLinkValue(formData);
  if ("error" in link) return link;

  const image = await readImage(formData.get("image"));
  if (image && !image.ok) return { error: image.error };

  // Bot friction (free, no infra): honeypot field.
  if (str(formData, "company")) return { error: SPAM_MSG };

  // Per-IP limit: cap events per client.
  if (!(await allow("create", await clientIp(), 8, 60 * 60)))
    return { error: RATE_MSG };

  const db = getDb();

  // Per-host-email cap as well: no more than 8 events per
  // host email per hour, so one address can't be used to blast invites.
  const since = new Date(Date.now() - 60 * 60 * 1000);
  const [recent] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(events)
    .where(and(eq(events.hostEmail, hostEmail), gte(events.createdAt, since)));
  if (recent && recent.n >= 8) return { error: RATE_MSG };

  const id = newSlug();
  const editToken = newEditToken();
  const imageKey = image ? await saveImage(id, image.bytes, image.ext) : null;
  let event: Event;
  try {
    [event] = await db
      .insert(events)
      .values({
        id,
        shortLink: link.shortLink,
        editTokenHash: hashToken(editToken),
        title,
        description: str(formData, "description") || null,
        eventDate,
        startTime: str(formData, "startTime") || null,
        timezone,
        locationName: str(formData, "locationName") || null,
        address: str(formData, "address") || null,
        lat: num(formData, "lat"),
        lng: num(formData, "lng"),
        hostName,
        hostEmail,
        showHostName: formData.get("showHostName") === "on",
        allowContact: formData.get("allowContact") === "on",
        imageKey,
        ...payment,
      })
      .returning();
  } catch (err) {
    if (isLinkClash(err)) return { error: LINK_TAKEN };
    throw err;
  }

  // The plaintext token exists only here and in the host's email.
  await sendHostManageLink(event, editToken);

  redirect(`/e/${id}/manage/${editToken}?created=1`);
}

// ---- RSVP -------------------------------------------------------------------

// Caps on top of the per-IP limit so the RSVP form can't be used as a spam
// relay: one event can't email unbounded strangers, and one inbox can't be
// emailed over and over.
const RSVPS_PER_EVENT_PER_HOUR = 60;
const RSVPS_PER_EMAIL_PER_DAY = 10;
const REPLY_LINK_COOLDOWN_MS = 10 * 60 * 1000;

/** The guest-editable fields, shared by a first RSVP and later changes. */
function replyValues(formData: FormData) {
  const status: "going" | "cant" =
    str(formData, "status") === "cant" ? "cant" : "going";
  const partySize = Math.min(
    Math.max(1, Math.round(num(formData, "partySize") ?? 1)),
    20
  );
  return {
    name: str(formData, "name"),
    status,
    partySize: status === "going" ? partySize : 1,
    note: str(formData, "note") || null,
  } satisfies Partial<typeof rsvps.$inferInsert>;
}

export async function submitRsvp(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const slug = str(formData, "slug");
  const email = str(formData, "email").toLowerCase();
  const values = replyValues(formData);
  const { name, status } = values;

  if (!name) return { error: "Add your name." };
  if (!EMAIL_RE.test(email)) return { error: "Add a real email." };

  // Bot friction (free, no infra): honeypot field.
  if (str(formData, "company")) return { error: SPAM_MSG };

  // Per-IP limit: cap RSVPs per client.
  if (!(await allow("rsvp", await clientIp(), 20, 60 * 60)))
    return { error: RATE_MSG };

  const db = getDb();
  const [event] = await db.select().from(events).where(eq(events.id, slug));
  if (!event) return { error: "This event no longer exists." };
  if (event.canceledAt) return { error: "This event has been canceled." };

  // A paid event: "going" means picking a way to pay. Card means paying now.
  let method: PayMethod | null = null;
  if (status === "going") {
    const chosen = await chosenMethod(event, formData);
    if ("error" in chosen) return chosen;
    method = chosen.method;
  }
  const buying = method === "card";

  let existing: Rsvp | undefined = (
    await db
      .select()
      .from(rsvps)
      .where(and(eq(rsvps.eventId, slug), eq(rsvps.email, email)))
  )[0];

  // A checkout this email started but never paid isn't a reply yet: start over.
  if (existing?.paymentStatus === "pending") {
    await db.delete(rsvps).where(eq(rsvps.id, existing.id));
    existing = undefined;
  }

  if (existing) {
    // Never overwrite a reply from the public form: anyone with the event link
    // could type a guest's email. Instead, mail that inbox a fresh private link
    // (which retires the old one), throttled so it can't be used to spam them.
    // The response matches a new RSVP, so the form can't reveal who's replied.
    const lastSent = existing.linkSentAt?.getTime() ?? 0;
    if (Date.now() - lastSent > REPLY_LINK_COOLDOWN_MS) {
      const token = newGuestToken();
      await db
        .update(rsvps)
        .set({ editTokenHash: hashToken(token), linkSentAt: new Date() })
        .where(eq(rsvps.id, existing.id));
      await sendGuestChangeLink(event, existing, token);
    }
    return { ok: true, status, name };
  }

  const hourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [[perEvent], [perEmail]] = await Promise.all([
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(rsvps)
      .where(and(eq(rsvps.eventId, slug), gte(rsvps.createdAt, hourAgo))),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(rsvps)
      .where(and(eq(rsvps.email, email), gte(rsvps.createdAt, dayAgo))),
  ]);
  if (
    (perEvent?.n ?? 0) >= RSVPS_PER_EVENT_PER_HOUR ||
    (perEmail?.n ?? 0) >= RSVPS_PER_EMAIL_PER_DAY
  )
    return { error: RATE_MSG };

  const token = newGuestToken();
  const [rsvp] = await db
    .insert(rsvps)
    .values({
      id: newId(),
      eventId: slug,
      email,
      editTokenHash: hashToken(token),
      linkSentAt: new Date(),
      ...values,
      payMethod: method,
      amountCents: method ? event.priceCents! * values.partySize : null,
      // A card payer is held as "pending" (not counted, not emailed) until
      // Stripe confirms the payment.
      paymentStatus: buying ? "pending" : null,
    })
    .returning();

  if (buying) {
    let checkoutUrl: string;
    try {
      checkoutUrl = await createTicketCheckout(event, rsvp, rsvp.partySize);
    } catch (err) {
      console.error("[stripe] checkout failed:", err);
      await db.delete(rsvps).where(eq(rsvps.id, rsvp.id));
      return { error: "We couldn't start the payment. Please try again." };
    }
    redirect(checkoutUrl);
  }

  if (status === "going") {
    await sendGuestConfirmation(event, rsvp, token);
  } else {
    await sendGuestDeclineReceipt(event, rsvp, token);
  }
  await sendHostRsvpNotice(event, rsvp);

  revalidatePath("/e/[slug]/manage/[token]", "page");
  return { ok: true, status, name };
}

/** A guest changing their reply through the private link from their email. */
export async function updateRsvp(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const slug = str(formData, "slug");
  const token = str(formData, "token");
  const values = replyValues(formData);
  const { name, status } = values;

  if (!name) return { error: "Add your name." };

  // Bot friction (free, no infra): honeypot field.
  if (str(formData, "company")) return { error: SPAM_MSG };

  // Per-IP limit: shares the RSVP budget per client.
  if (!(await allow("rsvp", await clientIp(), 20, 60 * 60)))
    return { error: RATE_MSG };

  const found = await getRsvpByToken(slug, token);
  if (!found) {
    return {
      error:
        "This link isn't valid anymore. Reply again from the event page and we'll email you a new one.",
    };
  }
  const { event, rsvp: before } = found;
  if (event.canceledAt) return { error: "This event has been canceled." };

  const db = getDb();

  const paidByCard = before.paymentStatus === "paid";
  let payment: Partial<Rsvp> = {};
  if (paidByCard) {
    // Tickets are already bought, so the party size stays what they paid for.
    values.partySize = before.partySize;
  } else if (status === "going" && event.priceCents) {
    const chosen = await chosenMethod(event, formData);
    if ("error" in chosen) return chosen;
    if (chosen.method === "card") {
      // Paying by card comes first: the reply only changes once it lands.
      const [renamed] = await db
        .update(rsvps)
        .set({ name: values.name, note: values.note })
        .where(eq(rsvps.id, before.id))
        .returning();
      let checkoutUrl: string;
      try {
        checkoutUrl = await createTicketCheckout(event, renamed, values.partySize);
      } catch (err) {
        console.error("[stripe] checkout failed:", err);
        return { error: "We couldn't start the payment. Please try again." };
      }
      redirect(checkoutUrl);
    }
    payment = {
      payMethod: chosen.method,
      amountCents: chosen.method ? event.priceCents * values.partySize : null,
    };
  } else {
    payment = { payMethod: null, amountCents: null };
  }

  const [rsvp] = await db
    .update(rsvps)
    .set({ ...values, ...payment })
    .where(eq(rsvps.id, before.id))
    .returning();

  // Only email when something the host counts actually changed, and only send
  // a fresh calendar invite when switching to "going".
  if (
    rsvp.status !== before.status ||
    rsvp.partySize !== before.partySize ||
    rsvp.payMethod !== before.payMethod
  ) {
    if (rsvp.status === "going" && before.status !== "going") {
      await sendGuestConfirmation(event, rsvp, token);
    }
    await sendHostRsvpNotice(event, rsvp);
  }

  revalidatePath("/e/[slug]/manage/[token]", "page");
  return { ok: true, status, name };
}

// ---- Host management (token-gated) -----------------------------------------

async function requireHost(slug: string, token: string) {
  const db = getDb();
  const [event] = await db.select().from(events).where(eq(events.id, slug));
  if (!event || !tokenMatches(token, event.editTokenHash)) {
    throw new Error("Not authorized");
  }
  return { db, event };
}

export async function updateEvent(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const slug = str(formData, "slug");
  const token = str(formData, "token");
  const { db } = await requireHost(slug, token);

  const title = str(formData, "title");
  const eventDate = str(formData, "eventDate");
  if (!title) return { error: "Your event needs a name." };
  if (!eventDate) return { error: "Pick a date." };
  if (!str(formData, "locationName"))
    return { error: "Add a location." };

  const link = await shortLinkValue(formData, slug);
  if ("error" in link) return link;

  try {
    await db
      .update(events)
      .set({
        title,
        shortLink: link.shortLink,
        description: str(formData, "description") || null,
        eventDate,
        startTime: str(formData, "startTime") || null,
        locationName: str(formData, "locationName") || null,
        address: str(formData, "address") || null,
        lat: num(formData, "lat"),
        lng: num(formData, "lng"),
      })
      .where(eq(events.id, slug));
  } catch (err) {
    if (isLinkClash(err)) return { error: LINK_TAKEN };
    throw err;
  }

  revalidatePath(`/e/${slug}/manage/${token}`);
  revalidatePath(`/e/${slug}`);
  return { ok: true };
}

/** The host changing how guests pay. A ticket price is locked once anyone has paid it. */
export async function updatePayments(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const slug = str(formData, "slug");
  const token = str(formData, "token");
  const { db, event } = await requireHost(slug, token);

  const payment = paymentValues(formData);
  if ("error" in payment) return payment;

  const cardChanged =
    event.payCard && (!payment.payCard || payment.priceCents !== event.priceCents);
  if (cardChanged) {
    const [paid] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(rsvps)
      .where(and(eq(rsvps.eventId, slug), eq(rsvps.paymentStatus, "paid")));
    if ((paid?.n ?? 0) > 0)
      return {
        error:
          "Guests have already paid by card, so the price and card payments are locked. Make a new event if you need different pricing.",
      };
  }

  await db.update(events).set(payment).where(eq(events.id, slug));
  revalidatePath(`/e/${slug}/manage/${token}`);
  revalidatePath(`/e/${slug}`);
  return { ok: true };
}

export async function removeRsvp(formData: FormData): Promise<void> {
  const slug = str(formData, "slug");
  const token = str(formData, "token");
  const rsvpId = str(formData, "rsvpId");
  const { db } = await requireHost(slug, token);
  await db
    .delete(rsvps)
    .where(and(eq(rsvps.id, rsvpId), eq(rsvps.eventId, slug)));
  revalidatePath(`/e/${slug}/manage/${token}`);
}

export async function cancelEvent(formData: FormData): Promise<void> {
  const slug = str(formData, "slug");
  const token = str(formData, "token");
  const { db, event } = await requireHost(slug, token);

  await db
    .update(events)
    .set({ canceledAt: new Date() })
    .where(eq(events.id, slug));

  const going = await db
    .select()
    .from(rsvps)
    .where(
      and(
        eq(rsvps.eventId, slug),
        eq(rsvps.status, "going"),
        or(isNull(rsvps.paymentStatus), eq(rsvps.paymentStatus, "paid"))
      )
    );
  const seen = new Set<string>();
  for (const g of going) {
    if (seen.has(g.email)) continue;
    seen.add(g.email);
    await sendCancellationNotice(event, g.email, g.paymentStatus === "paid");
  }

  revalidatePath(`/e/${slug}/manage/${token}`);
  revalidatePath(`/e/${slug}`);
}

// ---- Suggestion box ---------------------------------------------------------

/** A note from the /suggest page, emailed to the site owner. */
export async function submitSuggestion(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const message = str(formData, "message");
  const name = str(formData, "name").replace(/\s+/g, " ").slice(0, 80);
  const email = str(formData, "email");

  if (!message) return { error: "Write something first." };
  if (message.length > MAX_SUGGESTION_LENGTH)
    return { error: "That's too long. Keep it under 5,000 characters." };
  if (email && (email.length > 254 || !EMAIL_RE.test(email)))
    return { error: "That email doesn't look right. Fix it, or leave it blank." };

  // Bot friction (free, no infra): honeypot field.
  if (str(formData, "company")) return { error: SPAM_MSG };

  // Per-IP limit: a handful of notes per client per hour.
  if (!(await allow("suggest", await clientIp(), 5, 60 * 60)))
    return { error: RATE_MSG };

  const sent = await sendSuggestionNote({ message, name, email });
  if (!sent)
    return {
      error: "The suggestion box is closed for a moment. Please try again later.",
    };
  return { ok: true, name };
}

// ---- Find a venue: suggestions ---------------------------------------------

/**
 * A new venue or an edit from /find-a-venue/suggest, emailed to the site owner
 * for review. Nothing here touches the site's venue data: a maintainer updates
 * the collaborator sheet and re-syncs.
 */
export async function submitVenueSuggestion(
  _prev: FormState,
  formData: FormData
): Promise<FormState> {
  const kind = str(formData, "kind") === "edit" ? "edit" : "new";
  const venueId = str(formData, "venueId");
  const known = venueId ? getVenue(venueId) : undefined;
  const venueName = (known?.name ?? str(formData, "venueName")).replace(/\s+/g, " ").slice(0, 120);
  const address = str(formData, "address").replace(/\s+/g, " ").slice(0, 200);
  const details = str(formData, "details");
  const name = str(formData, "name").replace(/\s+/g, " ").slice(0, 80);
  const email = str(formData, "email");

  if (kind === "edit" && !known) return { error: "Pick the venue you want to edit." };
  if (kind === "new" && !venueName) return { error: "What's the venue called?" };
  if (!details) return { error: "Tell us a little about it first." };
  if (details.length > MAX_SUGGESTION_LENGTH)
    return { error: "That's too long. Keep it under 5,000 characters." };
  if (email && (email.length > 254 || !EMAIL_RE.test(email)))
    return { error: "That email doesn't look right. Fix it, or leave it blank." };

  if (str(formData, "company")) return { error: SPAM_MSG };
  if (!(await allow("venue-suggest", await clientIp(), 5, 60 * 60)))
    return { error: RATE_MSG };

  const sent = await sendVenueSuggestion({
    kind,
    venueName,
    venueId: known?.id ?? "",
    address,
    details,
    name,
    email,
  });
  if (!sent)
    return { error: "Suggestions are closed for a moment. Please try again later." };
  return { ok: true, name };
}
