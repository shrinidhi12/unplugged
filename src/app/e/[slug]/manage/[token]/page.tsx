import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getEvent, getRsvps, headcount } from "@/lib/queries";
import { formatEventDate, formatEventTime } from "@/lib/datetime";
import { shareUrl } from "@/lib/urls";
import { imageUrl } from "@/lib/images";
import { tokenMatches } from "@/lib/tokens";
import { removeRsvp, cancelEvent } from "@/app/actions";
import ShareLink from "@/components/ShareLink";
import CopyEmails from "@/components/CopyEmails";
import EditEventForm from "@/components/EditEventForm";
import SuggestionBoxButton from "@/components/SuggestionBoxButton";
import PaymentSettings from "@/components/PaymentSettings";
import { formatUsd } from "@/lib/pricing";
import { refreshHostAccount, stripeEnabled } from "@/lib/stripe";
import type { StripeAccount } from "@/db/schema";
import type { Rsvp } from "@/db/schema";

export const metadata: Metadata = {
  title: "Manage your event · Unplugg Me",
  robots: { index: false, follow: false },
};

type Props = {
  params: Promise<{ slug: string; token: string }>;
  searchParams: Promise<{ created?: string; stripe?: string }>;
};

export default async function ManagePage({ params, searchParams }: Props) {
  const { slug, token } = await params;
  const { created, stripe } = await searchParams;

  const event = await getEvent(slug).catch(() => null);
  if (!event || !tokenMatches(token, event.editTokenHash)) notFound();

  // Checkouts that were started but never paid aren't replies yet.
  const rsvps = (await getRsvps(slug)).filter((r) => r.paymentStatus !== "pending");
  const going = rsvps.filter((r) => r.status === "going");
  const cant = rsvps.filter((r) => r.status === "cant");
  const counts = headcount(rsvps);

  const date = formatEventDate(event);
  const time = formatEventTime(event);
  const share = shareUrl(event);
  const canceled = Boolean(event.canceledAt);

  const stripeAvailable = stripeEnabled();
  const selling = Boolean(event.priceCents) && event.payCard && stripeAvailable;
  const account = selling
    ? await refreshHostAccount(event.hostEmail).catch(() => null)
    : null;
  const paid = rsvps.filter((r) => r.paymentStatus === "paid");
  // Money by how guests said they'd pay. Card is confirmed by Stripe; Venmo
  // and cash are only what guests promised.
  const sum = (list: Rsvp[]) => list.reduce((n, r) => n + (r.amountCents ?? 0), 0);
  const cardTotal = sum(paid.filter((r) => r.status === "going"));
  const venmoTotal = sum(going.filter((r) => r.payMethod === "venmo"));
  const cashTotal = sum(going.filter((r) => r.payMethod === "cash"));
  const totals = [
    cardTotal > 0 && `${formatUsd(cardTotal)} paid by card`,
    venmoTotal > 0 && `${formatUsd(venmoTotal)} coming on Venmo`,
    cashTotal > 0 && `${formatUsd(cashTotal)} in cash at the door`,
  ].filter(Boolean);

  return (
    <main className="mx-auto w-full max-w-2xl flex-1 px-6 py-10">
      <div className="mb-8 flex items-center justify-between">
        <Link href="/" className="font-display text-lg text-blue">
          Unplugg Me
        </Link>
        <div className="flex flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-4">
          <span className="eyebrow">Host view</span>
          <SuggestionBoxButton />
        </div>
      </div>

      {created && (
        <div className="mb-6 border-2 border-blue bg-blue/10 px-4 py-3 text-sm">
          Your event is live. We&apos;ve emailed you this link too. Bookmark it!
          It&apos;s the only way back in.
        </div>
      )}

      <header className="mb-6">
        <h1 className="u-hl text-3xl leading-tight">{event.title}</h1>
        {event.imageKey && (
          // eslint-disable-next-line @next/next/no-img-element -- served from our own blob route
          <img
            src={imageUrl(slug, event.imageKey)}
            alt=""
            className="mt-4 max-h-60 w-full border-2 border-ink object-cover"
          />
        )}
        <p className="mt-3 text-ink-soft">
          {date}
          {time && ` · ${time}`}
          {canceled && " · Canceled"}
        </p>
      </header>

      <section className="card mb-8 p-5">
        <h2 className="text-sm font-semibold">Share this link to invite people</h2>
        <p className="mb-3 mt-1 text-sm text-ink-soft">
          Guests see the plan and RSVP. They never see the guest list.
        </p>
        <ShareLink url={share} />
      </section>

      {!canceled && (
        <section className="card mb-8 p-5">
          <h2 className="text-sm font-semibold">Host tips</h2>
          <p className="mt-1 text-sm text-ink-soft">
            This platform doesn&apos;t send any reminders automatically. As guests
            RSVP, we recommend sending at least one reminder email the day before
            your event with detailed logistics. If hosting a public event, BCC to
            protect guest privacy.
          </p>
        </section>
      )}

      <section className="mb-8">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
          <h2 className="font-display text-xl">
            {counts.heads} coming
            {counts.heads !== counts.going && (
              <span className="text-ink-soft"> ({counts.going} RSVPs + plus-ones)</span>
            )}
          </h2>
          <div className="flex items-center gap-3">
            {counts.cant > 0 && (
              <span className="text-sm text-ink-soft">{counts.cant} can&apos;t</span>
            )}
            <CopyEmails emails={going.map((r) => r.email)} />
          </div>
        </div>

        {going.length === 0 && cant.length === 0 ? (
          <p className="border-2 border-dashed border-line px-4 py-8 text-center text-ink-soft">
            No replies yet. Share the link above to get the first yes.
          </p>
        ) : (
          <ul className="card divide-y divide-line">
            {going.map((r) => (
              <GuestRow key={r.id} r={r} slug={slug} token={token} />
            ))}
            {cant.map((r) => (
              <GuestRow key={r.id} r={r} slug={slug} token={token} muted />
            ))}
          </ul>
        )}
      </section>

      {!canceled && (
        <section className="card mb-8 space-y-4 p-5">
          <h2 className="font-display text-xl">Payments</h2>
          {selling && (
            <StripeStatus
              account={account}
              connectHref={`/e/${slug}/manage/${token}/stripe`}
              justReturned={stripe === "done"}
            />
          )}
          {totals.length > 0 && (
            <p className="text-sm">
              <span className="font-semibold">{totals.join(" · ")}</span>
              <span className="block text-ink-soft">
                {cardTotal > 0 &&
                  "Stripe pays card money out to your bank, and refunds are up to you, from your Stripe dashboard. "}
                {venmoTotal > 0 &&
                  "Venmo is on the honor system: check your Venmo to see who's actually paid."}
              </span>
            </p>
          )}
          <PaymentSettings event={event} token={token} stripeAvailable={stripeAvailable} />
        </section>
      )}

      {!canceled && (
        <section className="card mb-8 p-5">
          <EditEventForm event={event} token={token} />
        </section>
      )}

      {!canceled && (
        <section className="border-2 border-pink bg-pink/10 p-5">
          <details>
            <summary className="cursor-pointer text-sm font-semibold text-pink">
              Cancel this event
            </summary>
            <p className="mt-2 text-sm text-ink-soft">
              This calls the event off and emails everyone who said they&apos;re
              coming. It can&apos;t be undone.
              {paid.length > 0 &&
                " Guests who paid aren't refunded automatically: refund them from your Stripe dashboard."}
            </p>
            <form action={cancelEvent} className="mt-3">
              <input type="hidden" name="slug" value={slug} />
              <input type="hidden" name="token" value={token} />
              <button
                type="submit"
                className="border-2 border-pink px-4 py-2 text-sm font-bold text-pink hover:bg-pink hover:text-card"
              >
                Yes, cancel the event
              </button>
            </form>
          </details>
        </section>
      )}
    </main>
  );
}

function GuestRow({
  r,
  slug,
  token,
  muted,
}: {
  r: Rsvp;
  slug: string;
  token: string;
  muted?: boolean;
}) {
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <div className={`flex-1 ${muted ? "text-ink-soft" : ""}`}>
        <div className="font-medium">
          {r.name}
          {r.status === "going" && r.partySize > 1 && (
            <span className="text-pink"> +{r.partySize - 1}</span>
          )}
          {r.status === "cant" && (
            <span className="text-xs text-ink-soft"> · can&apos;t make it</span>
          )}
          {r.amountCents && (r.paymentStatus === "paid" || r.status === "going") && (
            <span
              className={`ml-2 border px-1.5 py-0.5 text-xs font-semibold ${
                r.paymentStatus === "paid" ? "border-blue text-blue" : "border-ink-soft text-ink-soft"
              }`}
            >
              {r.paymentStatus === "paid"
                ? `Paid ${formatUsd(r.amountCents)} by card`
                : r.payMethod === "venmo"
                  ? `${formatUsd(r.amountCents)} on Venmo`
                  : `${formatUsd(r.amountCents)} cash at the door`}
            </span>
          )}
        </div>
        <a
          href={`mailto:${r.email}`}
          className="text-sm text-ink-soft hover:text-blue"
        >
          {r.email}
        </a>
        {r.note && (
          <p className="mt-0.5 text-sm text-ink-soft">&ldquo;{r.note}&rdquo;</p>
        )}
      </div>
      <form action={removeRsvp}>
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="token" value={token} />
        <input type="hidden" name="rsvpId" value={r.id} />
        <button
          type="submit"
          className="text-xs text-ink-soft hover:text-pink"
          aria-label={`Remove ${r.name}`}
        >
          Remove
        </button>
      </form>
    </li>
  );
}

/** Where the host stands with Stripe: not connected, part-way, or ready. */
function StripeStatus({
  account,
  connectHref,
  justReturned,
}: {
  account: StripeAccount | null;
  connectHref: string;
  justReturned: boolean;
}) {
  if (account?.chargesEnabled) {
    return (
      <p className="border-2 border-blue bg-blue/10 px-4 py-3 text-sm">
        <span className="font-semibold">Stripe is connected. Tickets are on sale.</span>{" "}
        <a
          href="https://dashboard.stripe.com"
          target="_blank"
          rel="noopener noreferrer"
          className="font-medium text-blue hover:text-blue-dark"
        >
          Open your Stripe dashboard →
        </a>
      </p>
    );
  }
  return (
    <div className="border-2 border-pink bg-pink/10 px-4 py-3 text-sm">
      <p className="font-semibold">
        {account
          ? justReturned
            ? "Stripe is still checking your details."
            : "Finish setting up Stripe to start selling tickets."
          : "Connect Stripe to start selling tickets."}
      </p>
      <p className="mt-1 text-ink-soft">
        {account
          ? "Guests can't buy tickets until Stripe approves your account. If Stripe asked for anything else, pick up where you left off."
          : "It's free. Stripe asks for a few details and your bank account, then pays ticket money straight to you. Unplugg Me never holds your money."}
      </p>
      <a href={connectHref} className="btn mt-3 inline-block text-sm">
        {account ? "Continue Stripe setup →" : "Connect Stripe →"}
      </a>
    </div>
  );
}
