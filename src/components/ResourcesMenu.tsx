"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

const ITEM = "block whitespace-nowrap px-4 py-3 text-sm hover:bg-paper-2 hover:text-blue";

/** The top-right "Resources" dropdown: venues here, events on NYC Off Tech. */
export default function ResourcesMenu() {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  // Close on a click elsewhere, on Escape, or when focus tabs out.
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("focusin", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("focusin", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls="resources-menu"
        onClick={() => setOpen(!open)}
        className="cursor-pointer whitespace-nowrap text-sm text-ink-soft underline-offset-4 hover:text-ink hover:underline"
      >
        Resources <span aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      <ul id="resources-menu" hidden={!open} className="card absolute right-0 top-full z-20 mt-2">
        <li>
          <Link href="/find-a-venue" className={ITEM}>
            Find a venue
          </Link>
        </li>
        <li className="border-t border-line">
          <a href="https://nycofftech.com/" className={ITEM}>
            Find events
          </a>
        </li>
      </ul>
    </div>
  );
}
