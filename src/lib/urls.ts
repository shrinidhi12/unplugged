export function baseUrl(): string {
  return (process.env.NEXT_PUBLIC_BASE_URL ?? "http://localhost:3000").replace(
    /\/$/,
    ""
  );
}

export function splashUrl(slug: string): string {
  return `${baseUrl()}/e/${slug}`;
}

/** The link hosts share: their custom short link if they picked one. */
export function shareUrl(event: { id: string; shortLink: string | null }): string {
  return event.shortLink ? `${baseUrl()}/${event.shortLink}` : splashUrl(event.id);
}

export function manageUrl(slug: string, token: string): string {
  return `${baseUrl()}/e/${slug}/manage/${token}`;
}

export function replyUrl(slug: string, token: string): string {
  return `${baseUrl()}/e/${slug}/reply/${token}`;
}
