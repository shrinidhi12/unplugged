import { notFound, redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { events } from "@/db/schema";
import { normalizeShortLink, shortLinkProblem } from "@/lib/shortlink";

type Props = { params: Promise<{ shortLink: string }> };

/**
 * A host's custom link, e.g. unplugg.me/super. Real pages (/create, /e, ...)
 * are static routes and always win over this one; anything else is looked up
 * as a short link and sent on to the event's invite page.
 */
export default async function ShortLinkPage({ params }: Props) {
  const link = normalizeShortLink(decodeURIComponent((await params).shortLink));
  if (shortLinkProblem(link)) notFound();

  const [event] = await getDb()
    .select({ id: events.id })
    .from(events)
    .where(eq(events.shortLink, link))
    .catch(() => []);
  if (!event) notFound();

  redirect(`/e/${event.id}`);
}
