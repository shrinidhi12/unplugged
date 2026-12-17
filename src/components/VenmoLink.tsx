"use client";

import type { ReactNode } from "react";
import { venmoAppUrl, venmoPayUrl } from "@/lib/pricing";

const PHONE_RE = /iPhone|iPad|iPod|Android/i;

/**
 * A link to pay the host on Venmo with the amount and note filled in. On a
 * phone it opens the Venmo app's pay screen; if the app doesn't open (not
 * installed), it falls back to Venmo's website. On a computer it goes straight
 * to the website.
 */
export default function VenmoLink({
  handle,
  amountCents,
  note,
  className,
  children,
}: {
  handle: string;
  amountCents: number | null;
  note: string;
  className?: string;
  children: ReactNode;
}) {
  const web = venmoPayUrl(handle, amountCents, note);

  function openApp(e: React.MouseEvent<HTMLAnchorElement>) {
    if (!PHONE_RE.test(navigator.userAgent)) return; // computers: plain web link
    e.preventDefault();
    // If the app opens, this page goes to the background and we stay put.
    // If it's still in front after a moment, there's no app: use the website.
    const fallback = window.setTimeout(() => {
      if (document.visibilityState === "visible") window.location.href = web;
    }, 1500);
    const cancel = () => {
      if (document.visibilityState === "hidden") window.clearTimeout(fallback);
    };
    document.addEventListener("visibilitychange", cancel, { once: true });
    window.location.href = venmoAppUrl(handle, amountCents, note);
  }

  return (
    <a
      href={web}
      onClick={openApp}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
    >
      {children}
    </a>
  );
}
