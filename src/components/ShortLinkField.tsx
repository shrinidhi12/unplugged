import { SHORT_LINK_MAX, shortLinkHost } from "@/lib/shortlink";

/** Optional custom link input, shown as "unplugg.me/ [ super ]". */
export default function ShortLinkField({
  id,
  defaultValue,
  hint,
}: {
  id: string;
  defaultValue?: string | null;
  hint?: string;
}) {
  return (
    <div>
      <label className="mb-1 block text-sm font-semibold" htmlFor={id}>
        Custom link <span className="font-normal text-ink-soft">(optional)</span>
      </label>
      <div className="flex items-center gap-1">
        <span className="whitespace-nowrap text-sm text-ink-soft">{shortLinkHost()}/</span>
        <input
          id={id}
          name="shortLink"
          defaultValue={defaultValue ?? ""}
          maxLength={SHORT_LINK_MAX + 10}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="super"
          className="field"
        />
      </div>
      <p className="mt-1 text-xs text-ink-soft">
        {hint ??
          "Letters, numbers and hyphens. Leave it blank and your event still gets its own link."}
      </p>
    </div>
  );
}
