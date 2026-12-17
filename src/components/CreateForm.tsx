"use client";

import { useActionState, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { createEvent, type FormState } from "@/app/actions";
import ImagePicker from "./ImagePicker";
import PaymentFields from "./PaymentFields";
import ShortLinkField from "./ShortLinkField";

const MapPicker = dynamic(() => import("./MapPicker"), {
  ssr: false,
  loading: () => (
    <div className="h-[300px] animate-pulse border-2 border-ink bg-paper-2" />
  ),
});

const label = "block text-sm font-semibold mb-1";

export default function CreateForm({ stripeAvailable }: { stripeAvailable: boolean }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    createEvent,
    {}
  );
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [address, setAddress] = useState("");
  const [tz, setTz] = useState("America/Los_Angeles");

  useEffect(() => {
    try {
      setTz(Intl.DateTimeFormat().resolvedOptions().timeZone);
    } catch {
      /* keep default */
    }
  }, []);

  return (
    <form action={formAction} className="space-y-6">
      {/* Honeypot: hidden from humans, catches bots that fill every field. */}
      <input
        type="text"
        name="company"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        className="absolute -left-[9999px] h-0 w-0 opacity-0"
      />
      <input type="hidden" name="timezone" value={tz} />
      <input type="hidden" name="lat" value={pin?.lat ?? ""} />
      <input type="hidden" name="lng" value={pin?.lng ?? ""} />

      <div>
        <label className={label} htmlFor="title">
          What&apos;s the plan?
        </label>
        <input
          id="title"
          name="title"
          required
          placeholder="Something silly"
          className="field"
        />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div>
          <label className={label} htmlFor="eventDate">
            Date
          </label>
          <input id="eventDate" name="eventDate" type="date" required className="field" />
        </div>
        <div>
          <label className={label} htmlFor="startTime">
            Time
          </label>
          <input id="startTime" name="startTime" type="time" className="field" />
        </div>
      </div>
      <p className="-mt-3 text-xs text-ink-soft">Times shown in {tz}.</p>

      <div>
        <label className={label} htmlFor="image">
          Cover image <span className="font-normal text-ink-soft">(optional)</span>
        </label>
        <ImagePicker />
      </div>

      <div>
        <label className={label} htmlFor="description">
          Describe the event
        </label>
        <textarea
          id="description"
          name="description"
          rows={3}
          placeholder="Put important details your guests need to know here"
          className="field"
        />
      </div>

      <div>
        <label className={label} htmlFor="locationName">
          Place
        </label>
        <input
          id="locationName"
          name="locationName"
          required
          placeholder="e.g. Tompkins Square Park??"
          className="field"
        />
      </div>

      <div>
        <label className={label}>Pin it on the map</label>
        <MapPicker value={pin} onChange={setPin} onAddress={setAddress} />
        <input
          type="text"
          name="address"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder="Address (guests get an 'Open in Google Maps' link)"
          className="field mt-2"
        />
      </div>

      <ShortLinkField id="shortLink" />

      <PaymentFields stripeAvailable={stripeAvailable} />

      <hr className="border-t-2 border-ink" />

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={label} htmlFor="hostName">
            Your name
          </label>
          <input id="hostName" name="hostName" required className="field" />
        </div>
        <div>
          <label className={label} htmlFor="hostEmail">
            Your email
          </label>
          <input
            id="hostEmail"
            name="hostEmail"
            type="email"
            required
            className="field"
          />
        </div>
      </div>
      <p className="-mt-3 text-xs text-ink-soft">
        We&apos;ll email you a private link to manage the event. No account, no
        password.
      </p>

      <div className="space-y-3">
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            name="showHostName"
            className="mt-0.5 h-4 w-4 shrink-0 accent-blue"
          />
          <span>
            <span className="font-semibold">Show my name on the invite</span>
            <span className="block text-ink-soft">
              Adds &ldquo;Hosted by&rdquo; with your name to the event page.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            name="allowContact"
            className="mt-0.5 h-4 w-4 shrink-0 accent-blue"
          />
          <span>
            <span className="font-semibold">Let guests contact me</span>
            <span className="block text-ink-soft">
              Adds a &ldquo;Contact the organizer&rdquo; link to guest emails, and
              replies come to you. Guests will see your email address.
            </span>
          </span>
        </label>
      </div>

      {state.error && (
        <p className="border-2 border-pink bg-pink/10 px-3 py-2 text-sm font-medium">
          {state.error}
        </p>
      )}

      <div className="flex items-center gap-4">
        <button type="submit" disabled={pending} className="btn text-lg">
          {pending ? "Creating…" : "Create event"}
        </button>
        <Link href="/" className="text-sm text-ink-soft hover:text-ink">
          Cancel
        </Link>
      </div>
    </form>
  );
}
