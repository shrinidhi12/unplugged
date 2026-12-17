"use client";

import { useActionState } from "react";
import { updatePayments, type FormState } from "@/app/actions";
import type { Event } from "@/db/schema";
import PaymentFields from "./PaymentFields";

/** The host's payment settings on the manage page. */
export default function PaymentSettings({
  event,
  token,
  stripeAvailable,
}: {
  event: Event;
  token: string;
  stripeAvailable: boolean;
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    updatePayments,
    {}
  );

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="slug" value={event.id} />
      <input type="hidden" name="token" value={token} />
      <PaymentFields
        idPrefix="m"
        stripeAvailable={stripeAvailable}
        initial={{
          priceCents: event.priceCents,
          payCash: event.payCash,
          payVenmo: event.payVenmo,
          payCard: event.payCard,
          venmoHandle: event.venmoHandle,
        }}
      />
      {state.error && (
        <p className="border-2 border-pink bg-pink/10 px-3 py-2 text-sm font-medium">
          {state.error}
        </p>
      )}
      {state.ok && (
        <p className="border-2 border-blue bg-blue/10 px-3 py-2 text-sm font-medium">
          Saved.
        </p>
      )}
      <button type="submit" disabled={pending} className="btn">
        {pending ? "Saving…" : "Save payment settings"}
      </button>
    </form>
  );
}
