import { redirect } from "next/navigation";
import { getEvent } from "@/lib/queries";
import { tokenMatches } from "@/lib/tokens";
import { onboardingUrl, stripeEnabled } from "@/lib/stripe";

/**
 * Sends the host to Stripe to connect (or finish connecting) their account.
 * Also Stripe's refresh_url: an expired onboarding link lands here and gets a
 * fresh one.
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ slug: string; token: string }> }
) {
  const { slug, token } = await params;
  const event = await getEvent(slug).catch(() => null);
  if (!event || !tokenMatches(token, event.editTokenHash) || !stripeEnabled()) {
    return new Response("Not found", { status: 404 });
  }
  redirect(await onboardingUrl(event, token));
}
