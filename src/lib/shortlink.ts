// Custom short links: a host can give their event a memorable address like
// unplugg.me/super, alongside the random /e/<slug> one. Short links live at the
// root of the site, so they must never shadow a real page.

export const SHORT_LINK_MIN = 3;
export const SHORT_LINK_MAX = 40;

// Top-level paths the app uses now or might want later. Static routes win over
// the [shortLink] route anyway; this keeps hosts from claiming a name that
// would look official or break if we add that page.
const RESERVED = new Set([
  "e",
  "create",
  "suggest",
  "find-a-venue",
  "api",
  "admin",
  "about",
  "help",
  "faq",
  "terms",
  "privacy",
  "legal",
  "login",
  "logout",
  "signin",
  "signup",
  "account",
  "settings",
  "manage",
  "host",
  "events",
  "event",
  "venues",
  "venue",
  "blog",
  "news",
  "support",
  "contact",
  "donate",
  "static",
  "assets",
  "images",
  "img",
  "new",
  "www",
  "mail",
  "unplugg",
  "unplugged",
  "unplugg-me",
]);

const SHAPE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

/** Lowercases and tidies what the host typed: spaces become hyphens. */
export function normalizeShortLink(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^\/+|\/+$/g, "")
    .replace(/[\s_]+/g, "-")
    .replace(/-{2,}/g, "-");
}

/** An error message for a bad short link, or null if it's fine to use. */
export function shortLinkProblem(link: string): string | null {
  if (link.length < SHORT_LINK_MIN || link.length > SHORT_LINK_MAX)
    return `Custom links are ${SHORT_LINK_MIN}–${SHORT_LINK_MAX} characters.`;
  if (!SHAPE.test(link))
    return "Custom links can use letters, numbers and hyphens, and can't start or end with a hyphen.";
  if (RESERVED.has(link)) return "That link is reserved. Try another.";
  return null;
}

/** The site's bare host for display, e.g. "unplugg.me". */
export function shortLinkHost(): string {
  const base = process.env.NEXT_PUBLIC_BASE_URL ?? "http://localhost:3000";
  return base.replace(/^https?:\/\//, "").replace(/\/$/, "");
}
