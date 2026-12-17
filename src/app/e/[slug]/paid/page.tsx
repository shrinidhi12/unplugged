import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { finalizeCheckout, retrieveCheckout, stripeEnabled } from "@/lib/stripe";

export const metadata: Metadata = {
  title: "Thanks for paying · Unplugg Me",
  robots: { index: false, follow: false },
};

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ session_id?: string }>;
};

/**
 * Where Stripe Checkout sends a guest after paying. We confirm the payment
 * here as well as in the webhook, so the guest is "in" straight away even if
 * the webhook is slow.
 */
export default async function PaidPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const { session_id } = await searchParams;
  if (!session_id || !stripeEnabled()) notFound();

  const found = await retrieveCheckout(session_id).catch(() => null);
  if (!found || found.event.id !== slug) notFound();
  const { session, event } = found;
  const paid = session.payment_status === "paid";
  if (paid) await finalizeCheckout(session);

  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-6 py-10">
      <Link href="/" className="font-display text-lg font-semibold">
        Unplugg Me
      </Link>
      <div className="card mt-8 p-6 text-center">
        {paid ? (
          <>
            <div className="u-hl text-3xl">You&apos;re in.</div>
            <p className="mt-3 text-ink-soft">
              You&apos;ve paid for <strong className="text-ink">{event.title}</strong>.
              Check your inbox for the details, a calendar invite and a private
              link in case your plans change. Stripe emails your receipt
              separately.
            </p>
          </>
        ) : (
          <>
            <div className="font-display text-2xl">Almost there.</div>
            <p className="mt-3 text-ink-soft">
              Your payment is still processing. We&apos;ll email you as soon as
              it goes through.
            </p>
          </>
        )}
        <Link
          href={`/e/${slug}`}
          className="mt-5 inline-block text-sm font-medium text-clay hover:text-clay-dark"
        >
          Back to the event →
        </Link>
      </div>
    </main>
  );
}
