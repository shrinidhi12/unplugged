import Stripe from "stripe";
import { and, eq, isNull, ne, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { events, rsvps, stripeAccounts, type Event, type Rsvp, type StripeAccount } from "@/db/schema";
import { ticketTotals, type PayMethod } from "./pricing";
import { newGuestToken } from "./slug";
import { hashToken } from "./tokens";
import { baseUrl, manageUrl } from "./urls";
import { sendGuestConfirmation, sendHostRsvpNotice } from "./email";

// Stripe tickets use Connect with "Standard"-style accounts: each host has
// their own Stripe account, charges are made directly on it, and Unplugg Me
// only takes a 1% application fee. Money never passes through us, and the host
// handles refunds and disputes in their own Stripe dashboard.

let _stripe: Stripe | null = null;

/** True when STRIPE_SECRET_KEY is set. Without it, Stripe tickets are hidden. */
export function stripeEnabled(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

export function getStripe(): Stripe {
  if (!_stripe) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) throw new Error("STRIPE_SECRET_KEY is not set.");
    _stripe = new Stripe(key);
  }
  return _stripe;
}

function emailKey(email: string): string {
  return email.trim().toLowerCase();
}

export async function getHostAccount(hostEmail: string): Promise<StripeAccount | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(stripeAccounts)
    .where(eq(stripeAccounts.hostEmail, emailKey(hostEmail)));
  return row ?? null;
}

/**
 * The host's account, re-checked with Stripe while it can't take payments yet
 * (they may have just finished onboarding). Once it can, we trust our copy.
 */
export async function refreshHostAccount(hostEmail: string): Promise<StripeAccount | null> {
  const row = await getHostAccount(hostEmail);
  if (!row || row.chargesEnabled || !stripeEnabled()) return row;
  if (!(await canTakeCards(row.accountId))) return row;
  const db = getDb();
  const [updated] = await db
    .update(stripeAccounts)
    .set({ chargesEnabled: true })
    .where(eq(stripeAccounts.hostEmail, row.hostEmail))
    .returning();
  return updated;
}

/** Whether a host's account has finished onboarding and can take card payments. */
async function canTakeCards(accountId: string): Promise<boolean> {
  const account = await getStripe().v2.core.accounts.retrieve(accountId, {
    include: ["configuration.merchant"],
  });
  return account.configuration?.merchant?.capabilities?.card_payments?.status === "active";
}

/** Can this event take card payments right now? */
export async function ticketsOnSale(event: Event): Promise<boolean> {
  if (!event.payCard || !event.priceCents || !stripeEnabled()) return false;
  const account = await getHostAccount(event.hostEmail);
  return Boolean(account?.chargesEnabled);
}

/**
 * The ways a guest can pay for this event right now, in display order. Card
 * only counts once the host's Stripe account can take payments. Empty for a
 * free event.
 */
export async function guestPayMethods(event: Event): Promise<PayMethod[]> {
  if (!event.priceCents) return [];
  const methods: PayMethod[] = [];
  if (event.payCard && (await ticketsOnSale(event).catch(() => false))) methods.push("card");
  if (event.payVenmo && event.venmoHandle) methods.push("venmo");
  if (event.payCash) methods.push("cash");
  return methods;
}

/**
 * Starts (or resumes) Stripe onboarding for the host of `event` and returns
 * the Stripe-hosted URL to send them to. The caller must already have checked
 * the manage token, which proves the host owns the email.
 */
export async function onboardingUrl(event: Event, token: string): Promise<string> {
  const stripe = getStripe();
  let row = await getHostAccount(event.hostEmail);
  if (!row) {
    // Accounts v2 (Stripe requires it for new platforms). This is the v2
    // spelling of a Standard account: the host gets the full Stripe
    // dashboard, Stripe charges its fees to them and covers losses, and
    // Stripe collects their details during onboarding.
    const account = await stripe.v2.core.accounts.create({
      contact_email: event.hostEmail,
      display_name: event.hostName,
      dashboard: "full",
      identity: { country: "us" },
      configuration: {
        merchant: { capabilities: { card_payments: { requested: true } } },
      },
      defaults: {
        currency: "usd",
        responsibilities: { fees_collector: "stripe", losses_collector: "stripe" },
      },
    });
    const db = getDb();
    [row] = await db
      .insert(stripeAccounts)
      .values({ hostEmail: emailKey(event.hostEmail), accountId: account.id })
      .onConflictDoNothing()
      .returning();
    // Lost a race with another tab: use the row that won.
    if (!row) row = (await getHostAccount(event.hostEmail))!;
  }
  const manage = manageUrl(event.id, token);
  const link = await stripe.v2.core.accountLinks.create({
    account: row.accountId,
    use_case: {
      type: "account_onboarding",
      account_onboarding: {
        refresh_url: `${manage}/stripe`,
        return_url: `${manage}?stripe=done`,
      },
    },
  });
  return link.url;
}

/**
 * Creates a Checkout session for `rsvp` to pay for `people` tickets, charged
 * directly on the host's Stripe account. The RSVP only becomes "going" once
 * the payment lands (see finalizeCheckout).
 */
export async function createTicketCheckout(
  event: Event,
  rsvp: Rsvp,
  people: number
): Promise<string> {
  const account = await getHostAccount(event.hostEmail);
  if (!account?.chargesEnabled || !event.priceCents) {
    throw new Error("Tickets aren't on sale for this event.");
  }
  const totals = ticketTotals(event.priceCents, people);
  const splash = `${baseUrl()}/e/${event.id}`;
  const session = await getStripe().checkout.sessions.create(
    {
      mode: "payment",
      customer_email: rsvp.email,
      line_items: [
        {
          quantity: people,
          price_data: {
            currency: "usd",
            unit_amount: event.priceCents,
            product_data: { name: `Ticket: ${event.title}`.slice(0, 250) },
          },
        },
        {
          quantity: 1,
          price_data: {
            currency: "usd",
            unit_amount: totals.feeCents,
            product_data: {
              name: "Processing fee",
              description: "Card processing, plus 1% to keep Unplugg Me free",
            },
          },
        },
      ],
      payment_intent_data: {
        application_fee_amount: totals.platformCents,
        description: `${people} × ${event.title}`.slice(0, 250),
      },
      metadata: { rsvpId: rsvp.id, eventId: event.id, people: String(people) },
      expires_at: Math.floor(Date.now() / 1000) + 60 * 60, // 1 hour
      success_url: `${splash}/paid?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${splash}?payment=canceled`,
    },
    { stripeAccount: account.accountId }
  );

  const db = getDb();
  await db
    .update(rsvps)
    .set({ stripeSessionId: session.id })
    .where(eq(rsvps.id, rsvp.id));

  return session.url!;
}

/**
 * Marks the RSVP behind a paid Checkout session as going and sends the usual
 * emails. Safe to call more than once (the success page and the webhook both
 * do): only the first call changes anything.
 */
export async function finalizeCheckout(session: Stripe.Checkout.Session): Promise<Rsvp | null> {
  if (session.payment_status !== "paid") return null;
  const rsvpId = session.metadata?.rsvpId;
  const people = Number(session.metadata?.people);
  if (!rsvpId || !Number.isInteger(people) || people < 1) return null;

  const db = getDb();
  const [row] = await db
    .select({ event: events, rsvp: rsvps })
    .from(rsvps)
    .innerJoin(events, eq(rsvps.eventId, events.id))
    .where(eq(rsvps.id, rsvpId));
  if (!row) return null;

  // The guest's private link is re-issued here, because the plaintext token
  // only exists in the email we're about to send.
  const token = newGuestToken();
  const [rsvp] = await db
    .update(rsvps)
    .set({
      status: "going",
      partySize: people,
      payMethod: "card",
      paymentStatus: "paid",
      amountCents: (row.event.priceCents ?? 0) * people,
      chargedCents: session.amount_total,
      stripePaymentIntentId:
        typeof session.payment_intent === "string"
          ? session.payment_intent
          : session.payment_intent?.id ?? null,
      paidAt: new Date(),
      editTokenHash: hashToken(token),
      linkSentAt: new Date(),
    })
    .where(
      and(
        eq(rsvps.id, rsvpId),
        or(isNull(rsvps.paymentStatus), ne(rsvps.paymentStatus, "paid"))
      )
    )
    .returning();
  if (!rsvp) return null; // already finalized

  await sendGuestConfirmation(row.event, rsvp, token);
  await sendHostRsvpNotice(row.event, rsvp);
  return rsvp;
}

/** An abandoned checkout: drop the placeholder RSVP it was holding, if any. */
export async function expireCheckout(session: Stripe.Checkout.Session): Promise<void> {
  const db = getDb();
  await db
    .delete(rsvps)
    .where(and(eq(rsvps.stripeSessionId, session.id), eq(rsvps.paymentStatus, "pending")));
}

/** Looks up a Checkout session from our success page, on the right account. */
export async function retrieveCheckout(
  sessionId: string
): Promise<{ session: Stripe.Checkout.Session; event: Event } | null> {
  const db = getDb();
  const [row] = await db
    .select({ event: events, account: stripeAccounts })
    .from(rsvps)
    .innerJoin(events, eq(rsvps.eventId, events.id))
    .innerJoin(
      stripeAccounts,
      eq(stripeAccounts.hostEmail, sql`lower(trim(${events.hostEmail}))`)
    )
    .where(eq(rsvps.stripeSessionId, sessionId));
  if (!row) return null;
  const session = await getStripe().checkout.sessions.retrieve(
    sessionId,
    {},
    { stripeAccount: row.account.accountId }
  );
  return { session, event: row.event };
}
