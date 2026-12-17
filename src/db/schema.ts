import {
  pgTable,
  text,
  integer,
  timestamp,
  doublePrecision,
  pgEnum,
  boolean,
} from "drizzle-orm/pg-core";

// RSVP is a commitment: you're in, or you're not. No "maybe".
export const rsvpStatus = pgEnum("rsvp_status", ["going", "cant"]);

// How a guest pays for a paid event: card (Stripe, confirmed before they count
// as in), Venmo (honor system: a pre-filled link to the host), or cash at the door.
export const payMethod = pgEnum("pay_method", ["card", "venmo", "cash"]);

// Stripe ticket state on an RSVP. "pending" means checkout started but not
// paid: the guest isn't counted, emailed or shown as coming until it's "paid".
export const paymentStatus = pgEnum("payment_status", ["pending", "paid"]);

export const events = pgTable("events", {
  id: text("id").primaryKey(), // public slug (short, unguessable-ish)
  // Optional host-chosen address at the site root, e.g. "super" for
  // unplugg.me/super. Lowercase; see src/lib/shortlink.ts.
  shortLink: text("short_link").unique(),
  // SHA-256 hex of the host's secret manage token; the token itself only lives
  // in the host's email. (The column keeps its old name from when it held the
  // plaintext token.)
  editTokenHash: text("edit_token").notNull(),
  title: text("title").notNull(),
  description: text("description"),
  eventDate: text("event_date").notNull(), // YYYY-MM-DD (local to `timezone`)
  startTime: text("start_time"), // HH:mm (local to `timezone`)
  timezone: text("timezone").notNull(), // IANA tz, e.g. America/Los_Angeles
  locationName: text("location_name"), // e.g. "Dolores Park"
  address: text("address"), // human-readable address
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  imageKey: text("image_key"), // cover image in blob storage (see src/lib/images.ts)
  hostName: text("host_name").notNull(),
  hostEmail: text("host_email").notNull(),
  // Host opt-ins, off by default: guests see neither the name nor the email unless asked.
  showHostName: boolean("show_host_name").notNull().default(false), // "Hosted by" on the invite
  allowContact: boolean("allow_contact").notNull().default(false), // guest emails link/reply to the host
  // Payments (optional). A null price means the event is free. A paid event
  // offers one or more ways to pay, all at the same per-person price (card
  // adds a processing fee on top).
  priceCents: integer("price_cents"),
  payCash: boolean("pay_cash").notNull().default(false),
  payVenmo: boolean("pay_venmo").notNull().default(false),
  payCard: boolean("pay_card").notNull().default(false),
  venmoHandle: text("venmo_handle"), // without the leading @
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  canceledAt: timestamp("canceled_at", { withTimezone: true }),
});

export const rsvps = pgTable("rsvps", {
  id: text("id").primaryKey(),
  eventId: text("event_id")
    .notNull()
    .references(() => events.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  email: text("email").notNull(),
  status: rsvpStatus("status").notNull(),
  partySize: integer("party_size").notNull().default(1), // includes the guest (+1s allowed)
  note: text("note"),
  // SHA-256 hex of the guest's private "change your reply" token (emailed to them).
  editTokenHash: text("edit_token_hash").unique(),
  linkSentAt: timestamp("link_sent_at", { withTimezone: true }), // throttles re-sending that link
  // Paid events only. payMethod is how the guest said they'd pay, and
  // amountCents what they owe the host (price × party). The rest is for card
  // payments (see src/lib/stripe.ts): chargedCents is what the guest paid,
  // fees included, and paymentStatus only ever reaches "paid" for card.
  payMethod: payMethod("pay_method"),
  paymentStatus: paymentStatus("payment_status"),
  amountCents: integer("amount_cents"),
  chargedCents: integer("charged_cents"),
  stripeSessionId: text("stripe_session_id").unique(),
  stripePaymentIntentId: text("stripe_payment_intent_id"),
  paidAt: timestamp("paid_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Per-client request counters for rate limiting. Keys hold a SHA-256 of the
// client IP (never the IP itself), and rows are deleted once their window ends.
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(), // "<action>:<sha256 of client IP>"
  count: integer("count").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

// A host's connected Stripe account, keyed by their (lowercased) email. There
// are no accounts on Unplugg Me: the host proves they own the email by using
// the manage link we emailed them, so every event they host with that email
// can sell tickets once they've connected Stripe once.
export const stripeAccounts = pgTable("stripe_accounts", {
  hostEmail: text("host_email").primaryKey(),
  accountId: text("account_id").notNull().unique(),
  chargesEnabled: boolean("charges_enabled").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Event = typeof events.$inferSelect;
export type NewEvent = typeof events.$inferInsert;
export type Rsvp = typeof rsvps.$inferSelect;
export type NewRsvp = typeof rsvps.$inferInsert;
export type StripeAccount = typeof stripeAccounts.$inferSelect;
