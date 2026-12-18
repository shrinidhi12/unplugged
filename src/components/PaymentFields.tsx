"use client";

import { useState } from "react";
import { formatUsd, parseDollars, ticketTotals } from "@/lib/pricing";

const label = "block text-sm font-semibold mb-1";

export type PaymentInitial = {
  priceCents: number | null;
  payCash: boolean;
  payVenmo: boolean;
  payCard: boolean;
  venmoHandle: string | null;
};

/**
 * Free or paid; if paid, the price per person and how guests can pay: cash at
 * the door, Venmo (honor system) and/or card (Stripe). Used on the create form
 * and the host's manage page.
 */
export default function PaymentFields({
  stripeAvailable,
  initial,
  idPrefix = "p",
}: {
  stripeAvailable: boolean;
  initial?: PaymentInitial;
  idPrefix?: string;
}) {
  const [paid, setPaid] = useState(Boolean(initial?.priceCents));
  const [price, setPrice] = useState(
    initial?.priceCents ? (initial.priceCents / 100).toFixed(2) : ""
  );
  const [cash, setCash] = useState(initial?.payCash ?? false);
  const [venmo, setVenmo] = useState(initial?.payVenmo ?? false);
  const [card, setCard] = useState(stripeAvailable && (initial?.payCard ?? false));

  const cents = parseDollars(price);
  const preview = cents && cents >= 100 ? ticketTotals(cents, 1) : null;

  const id = (s: string) => `${idPrefix}-${s}`;

  return (
    <fieldset className="space-y-3">
      <legend className={label}>Does it cost anything?</legend>
      <input type="hidden" name="cost" value={paid ? "paid" : "free"} />
      <div className="flex gap-6 text-sm">
        {[
          { value: false, title: "Free" },
          { value: true, title: "Paid" },
        ].map((o) => (
          <label key={o.title} className="flex items-center gap-2 font-semibold">
            <input
              type="radio"
              name={id("cost")}
              checked={paid === o.value}
              onChange={() => setPaid(o.value)}
              className="h-4 w-4 accent-blue"
            />
            {o.title}
          </label>
        ))}
      </div>

      {paid && (
        <div className="space-y-4 border-l-2 border-ink pl-4">
          <div className="max-w-[12rem]">
            <label className={label} htmlFor={id("price")}>
              Price per person
            </label>
            <input
              id={id("price")}
              name="price"
              required
              inputMode="decimal"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="$10"
              className="field"
            />
          </div>

          <div className="space-y-3">
            <p className="text-sm font-semibold">How can guests pay?</p>

            <Option
              name="payCash"
              checked={cash}
              onChange={setCash}
              title="Cash at the door"
              hint="Guests pay you in person when they arrive."
            />

            <Option
              name="payVenmo"
              checked={venmo}
              onChange={setVenmo}
              title="Venmo"
              hint="Guests get a link that opens Venmo with your name and the amount filled in. It's on the honor system: we can't see who paid."
            />
            {venmo && (
              <div className="ml-7 max-w-xs">
                <label className={label} htmlFor={id("venmo")}>
                  Your Venmo username
                </label>
                <input
                  id={id("venmo")}
                  name="venmoHandle"
                  required
                  defaultValue={initial?.venmoHandle ?? ""}
                  placeholder="@your-name"
                  autoComplete="off"
                  className="field"
                />
              </div>
            )}

            {!stripeAvailable && (
              <Option
                name="payCard"
                checked={false}
                onChange={() => {}}
                disabled
                badge="Inactive"
                title="Card"
                hint="Card payments through Stripe aren't switched on for Unplugg Me yet. Use cash or Venmo for now."
              />
            )}

            {stripeAvailable && (
              <>
                <Option
                  name="payCard"
                  checked={card}
                  onChange={setCard}
                  title="Card"
                  hint="Guests pay when they RSVP, through Stripe. Money goes straight to your own Stripe account."
                />
                {card && (
                  <p className="ml-7 text-xs text-ink-soft">
                    {preview
                      ? `You get ${formatUsd(preview.baseCents)} per person. Card payers pay ${formatUsd(
                          preview.chargeCents
                        )}: the ${formatUsd(preview.feeCents)} on top covers card processing plus 1% to keep Unplugg Me free. `
                      : "You get the full price. Card payers pay a small fee on top for card processing plus 1% to keep Unplugg Me free. "}
                    {!initial &&
                      "After you create the event, you'll connect a free Stripe account to get paid. "}
                    Refunds are up to you, from your Stripe dashboard.
                  </p>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </fieldset>
  );
}

function Option({
  name,
  checked,
  onChange,
  title,
  hint,
  disabled = false,
  badge,
}: {
  name: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  title: string;
  hint: string;
  disabled?: boolean;
  badge?: string;
}) {
  return (
    <label
      className={`flex items-start gap-3 text-sm ${disabled ? "cursor-not-allowed opacity-60" : ""}`}
    >
      <input
        type="checkbox"
        name={name}
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-blue"
      />
      <span>
        <span className="font-semibold">{title}</span>
        {badge && (
          <span className="ml-2 border border-ink px-1.5 py-0.5 text-[0.7rem] font-semibold uppercase tracking-wide">
            {badge}
          </span>
        )}
        <span className="block text-ink-soft">{hint}</span>
      </span>
    </label>
  );
}
