"use client";

import { useActionState, useState } from "react";
import { submitRsvp, updateRsvp, type FormState } from "@/app/actions";
import {
  formatUsd,
  PAY_METHOD_LABEL,
  ticketTotals,
  type PayMethod,
} from "@/lib/pricing";

/** A guest's saved reply; present only on their private change-your-reply page. */
export type ExistingReply = {
  token: string;
  name: string;
  email: string;
  status: "going" | "cant";
  partySize: number;
  note: string | null;
  /** How they said they'd pay, on a paid event. */
  payMethod?: PayMethod | null;
  /** They've paid by card, so their party size is fixed. */
  paid?: boolean;
};

/** A paid event: the price per person and the ways guests can pay right now. */
export type Pay = { priceCents: number; methods: PayMethod[] };

export default function RsvpForm({
  slug,
  existing,
  pay,
}: {
  slug: string;
  existing?: ExistingReply;
  pay?: Pay;
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    existing ? updateRsvp : submitRsvp,
    {}
  );
  const [party, setParty] = useState(existing?.partySize ?? 1);
  // On a paid event, saying "I'm in" means picking how to pay (unless they've
  // already paid by card).
  const choosing = Boolean(pay) && !existing?.paid;
  const methods = pay?.methods ?? [];
  const [method, setMethod] = useState<PayMethod | null>(
    existing?.payMethod && methods.includes(existing.payMethod)
      ? existing.payMethod
      : methods.length === 1
        ? methods[0]
        : null
  );
  const base = pay ? pay.priceCents * party : 0;
  const card = choosing && method === "card" ? ticketTotals(pay!.priceCents, party) : null;
  const partyLocked = Boolean(existing?.paid);
  const closed = choosing && methods.length === 0;

  if (state.ok) {
    return (
      <div className="card p-6 text-center">
        {state.status === "going" ? (
          <>
            <div className="u-hl text-3xl">You&apos;re in.</div>
            <p className="mt-3 text-ink-soft">
              {existing
                ? "Your reply is updated. See you there!"
                : "Check your inbox. We've emailed you the details and a private link in case your plans change. See you there!"}
            </p>
          </>
        ) : (
          <>
            <div className="font-display text-2xl">Maybe next time.</div>
            <p className="mt-3 text-ink-soft">
              {existing
                ? "Your reply is updated. Thanks for letting the host know."
                : "Thanks for letting the host know. We've emailed you a private link in case you change your mind."}
            </p>
          </>
        )}
      </div>
    );
  }

  return (
    <form action={formAction} className="card p-6">
      <input type="hidden" name="slug" value={slug} />
      {existing && <input type="hidden" name="token" value={existing.token} />}
      {/* Honeypot: hidden from humans, catches bots that fill every field. */}
      <input
        type="text"
        name="company"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        className="absolute -left-[9999px] h-0 w-0 opacity-0"
      />
      <h2 className="font-display text-xl">
        {existing ? "Change your reply" : "Let us know if you're coming!"}
      </h2>
      <p className="mt-1 text-sm text-ink-soft">
        {existing
          ? `Replying as ${existing.email}. You're currently ${
              existing.status === "going" ? "coming" : "not coming"
            }.`
          : "Just add your name and email. Only the host sees your reply."}
      </p>
      {existing?.paid && (
        <p className="mt-1 text-sm text-ink-soft">
          You&apos;ve paid by card for {existing.partySize === 1 ? "1 person" : `${existing.partySize} people`}.
          If you can&apos;t make it, let the host know here. Refunds are up to them.
        </p>
      )}

      <div className={`mt-4 grid gap-3 ${existing ? "" : "sm:grid-cols-2"}`}>
        <input
          name="name"
          required
          placeholder="Your name"
          defaultValue={existing?.name}
          className="field"
        />
        {!existing && (
          <input
            name="email"
            type="email"
            required
            placeholder="you@email.com"
            className="field"
          />
        )}
      </div>

      <div className={`mt-3 flex items-center gap-3 ${partyLocked ? "hidden" : ""}`}>
        <span className="text-sm text-ink-soft">Bringing anyone?</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setParty((p) => Math.max(1, p - 1))}
            className="h-8 w-8 border-2 border-ink text-lg leading-none hover:bg-paper-2"
            aria-label="Fewer"
          >
            −
          </button>
          <span className="w-14 text-center text-sm">
            {party === 1 ? "Just me" : `+${party - 1}`}
          </span>
          <button
            type="button"
            onClick={() => setParty((p) => Math.min(20, p + 1))}
            className="h-8 w-8 border-2 border-ink text-lg leading-none hover:bg-paper-2"
            aria-label="More"
          >
            +
          </button>
        </div>
        <input type="hidden" name="partySize" value={party} />
      </div>

      <textarea
        name="note"
        rows={2}
        placeholder="A note for the host (optional)"
        defaultValue={existing?.note ?? ""}
        className="field mt-3"
      />

      {choosing && methods.length > 0 && (
        <div className="mt-4 border-t-2 border-ink pt-3">
          <input type="hidden" name="payMethod" value={method ?? ""} />
          <p className="text-sm">
            <span className="font-semibold">
              {formatUsd(base)}
              {party > 1 && ` (${party} × ${formatUsd(pay!.priceCents)})`}
            </span>
            {methods.length > 1 && <span className="text-ink-soft"> · How will you pay?</span>}
          </p>
          {methods.length > 1 && (
            <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2 text-sm">
              {methods.map((m) => (
                <label key={m} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="payMethodChoice"
                    checked={method === m}
                    onChange={() => setMethod(m)}
                    className="h-4 w-4 accent-blue"
                  />
                  {PAY_METHOD_LABEL[m]}
                </label>
              ))}
            </div>
          )}
          <p className="mt-2 text-xs text-ink-soft">
            {method === "card" && card
              ? `By card through Stripe: ${formatUsd(base)} + ${formatUsd(card.feeCents)} fee = ${formatUsd(
                  card.chargeCents
                )}. The fee covers card processing, plus 1% to keep Unplugg Me free. The host gets the full price.`
              : method === "venmo"
                ? "After you RSVP, you'll get a link that opens Venmo with the host and amount filled in."
                : method === "cash"
                  ? "Bring cash and pay the host at the door."
                  : "Pick one to RSVP."}
          </p>
        </div>
      )}
      {closed && (
        <p className="mt-3 border-2 border-line px-3 py-2 text-sm text-ink-soft">
          This event isn&apos;t taking payments yet. The host is still setting things up, so
          check back soon.
        </p>
      )}

      {state.error && (
        <p className="mt-3 border-2 border-pink bg-pink/10 px-3 py-2 text-sm font-medium">
          {state.error}
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-4">
        <button
          type="submit"
          name="status"
          value="going"
          disabled={pending || closed || (choosing && !method)}
          className="btn text-lg disabled:opacity-50"
        >
          {pending ? "…" : card ? `Pay ${formatUsd(card.chargeCents)} →` : "I'm in →"}
        </button>
        <button
          type="submit"
          name="status"
          value="cant"
          disabled={pending}
          className="text-sm text-ink-soft underline-offset-4 hover:text-ink hover:underline disabled:opacity-50"
        >
          Can&apos;t make it
        </button>
      </div>
    </form>
  );
}
