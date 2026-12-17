import type Stripe from "stripe";
import { expireCheckout, finalizeCheckout, getStripe } from "@/lib/stripe";

/**
 * Stripe → Unplugg Me. Register this URL in Stripe as a webhook for events on
 * *connected accounts* (tickets are charged on the host's account), listening
 * for checkout.session.completed and checkout.session.expired, and put its
 * signing secret in STRIPE_WEBHOOK_SECRET.
 */
export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const signature = req.headers.get("stripe-signature");
  if (!secret || !signature) return new Response("Not configured", { status: 400 });

  let event: Stripe.Event;
  try {
    event = await getStripe().webhooks.constructEventAsync(
      await req.text(),
      signature,
      secret
    );
  } catch {
    return new Response("Bad signature", { status: 400 });
  }

  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      await finalizeCheckout(event.data.object);
      break;
    case "checkout.session.expired":
      await expireCheckout(event.data.object);
      break;
  }
  return Response.json({ received: true });
}
