// Ticket pricing, shared by server and browser so the total a guest sees is
// the total they're charged.
//
// Model: the guest covers the card fee plus 1% for Unplugg Me, so the host
// receives exactly the ticket price. Stripe takes its 2.9% + 30¢ from the whole
// charge (fee included), so we gross up:
//
//   charge = (ticket + 1% + 30¢) ÷ (1 − 2.9%), rounded up to the cent
//
// Assumes US cards at Stripe's standard rate. International cards cost the
// host a little more (Stripe charges them extra).

export const STRIPE_PERCENT = 0.029;
export const STRIPE_FIXED_CENTS = 30;
export const PLATFORM_PERCENT = 0.01;

export const MIN_PRICE_CENTS = 100; // $1 (Stripe's floor is 50¢)
export const MAX_PRICE_CENTS = 100_000; // $1,000 per person

export type TicketTotals = {
  /** What the host receives: price × people. */
  baseCents: number;
  /** Unplugg Me's 1%. */
  platformCents: number;
  /** Everything added on top of the base (card processing + 1%). */
  feeCents: number;
  /** What the guest pays. */
  chargeCents: number;
};

export function ticketTotals(priceCents: number, people: number): TicketTotals {
  const baseCents = priceCents * people;
  const platformCents = Math.round(baseCents * PLATFORM_PERCENT);
  const chargeCents = Math.ceil(
    (baseCents + platformCents + STRIPE_FIXED_CENTS) / (1 - STRIPE_PERCENT)
  );
  return { baseCents, platformCents, feeCents: chargeCents - baseCents, chargeCents };
}

/** "$10" for whole dollars, "$10.72" otherwise. */
export function formatUsd(cents: number): string {
  const dollars = cents / 100;
  return Number.isInteger(dollars) ? `$${dollars}` : `$${dollars.toFixed(2)}`;
}

/** Parses "10", "$10.50" or "10.5" into cents; null if it isn't a money amount. */
export function parseDollars(input: string): number | null {
  const cleaned = input.trim().replace(/^\$/, "").replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  return Math.round(Number(cleaned) * 100);
}

// Venmo usernames: 5–30 letters, numbers, hyphens or underscores.
const VENMO_RE = /^[A-Za-z0-9_-]{5,30}$/;

/** "@Sam-Lee" or a venmo.com profile link → "Sam-Lee"; null if invalid. */
export function parseVenmoHandle(input: string): string | null {
  const handle = input
    .trim()
    .replace(/^https?:\/\/(account\.)?venmo\.com\/(u\/)?/i, "")
    .replace(/^@/, "")
    .replace(/[/?#].*$/, "");
  return VENMO_RE.test(handle) ? handle : null;
}

function venmoParams(handle: string, amountCents: number | null, note: string): string {
  const params = new URLSearchParams({ txn: "pay", recipients: handle, note });
  if (amountCents) params.set("amount", (amountCents / 100).toFixed(2));
  // Venmo's app reads spaces as %20, not "+".
  return params.toString().replace(/\+/g, "%20");
}

/** Venmo's pay screen on the web, with the host, amount and note filled in. */
export function venmoPayUrl(handle: string, amountCents: number | null, note: string): string {
  return `https://account.venmo.com/pay?${venmoParams(handle, amountCents, note)}`;
}

/** The same pay screen in the Venmo app (phones with Venmo installed). */
export function venmoAppUrl(handle: string, amountCents: number | null, note: string): string {
  return `venmo://paycharge?${venmoParams(handle, amountCents, note)}`;
}

// ---- Ways to pay ------------------------------------------------------------

export type PayMethod = "card" | "venmo" | "cash";

export const PAY_METHODS: PayMethod[] = ["card", "venmo", "cash"];

export const PAY_METHOD_LABEL: Record<PayMethod, string> = {
  card: "Card",
  venmo: "Venmo",
  cash: "Cash at the door",
};

/** "card, Venmo or cash at the door" */
export function listMethods(methods: PayMethod[]): string {
  const words = methods.map((m) => (m === "venmo" ? "Venmo" : PAY_METHOD_LABEL[m].toLowerCase()));
  return words.length <= 1
    ? (words[0] ?? "")
    : `${words.slice(0, -1).join(", ")} or ${words[words.length - 1]}`;
}
