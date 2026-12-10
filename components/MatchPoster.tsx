/**
 * The poster for a football match, which has no artwork of its own:
 * Amedspor's crest (public/amedspor-logo.png) over a pitch, with the two
 * sides' names.
 *
 * Sizes follow the tile (container query units), so the same component
 * fills a listing card and the event page's larger poster.
 */

/** "Amedspor – Göztepe" → ["Amedspor", "Göztepe"]; null for any other title. */
export function matchSides(title: string): [string, string] | null {
  const sides = title.split(/\s+[–-]\s+/u);
  return sides.length === 2 && sides[0] && sides[1] ? [sides[0], sides[1]] : null;
}

export default function MatchPoster({ home, away }: { home: string; away: string }) {
  return (
    <div className="relative flex h-full w-full flex-col items-center justify-center overflow-hidden bg-[#0c3b24] text-white [container-type:inline-size]">
      {/* The pitch: mown stripes, halfway line and centre circle. */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-[repeating-linear-gradient(0deg,#0f4a2d_0,#0f4a2d_12.5%,#0c3b24_12.5%,#0c3b24_25%)]"
      />
      <svg
        aria-hidden="true"
        viewBox="0 0 100 125"
        preserveAspectRatio="none"
        className="absolute inset-0 h-full w-full text-white/15"
        fill="none"
        stroke="currentColor"
        strokeWidth="0.6"
      >
        <rect x="6" y="6" width="88" height="113" />
        <line x1="6" y1="62.5" x2="94" y2="62.5" />
        <rect x="30" y="6" width="40" height="14" />
        <rect x="30" y="105" width="40" height="14" />
      </svg>
      <div aria-hidden="true" className="absolute inset-0 bg-linear-to-b from-black/10 via-transparent to-black/45" />

      {/* eslint-disable-next-line @next/next/no-img-element -- a small static file; the image optimizer adds nothing */}
      <img
        src="/amedspor-logo.png"
        alt=""
        width={277}
        height={381}
        decoding="async"
        className="relative h-auto w-[36cqw] drop-shadow-lg"
      />

      <p className="font-display relative mt-[5cqw] flex w-full flex-col items-center px-[6cqw] text-center leading-[1.05] font-extrabold tracking-tight">
        <span className="max-w-full truncate text-[11cqw]">{home}</span>
        <span className="my-[1.5cqw] text-[5.5cqw] font-semibold tracking-widest text-white/70 uppercase">
          –
        </span>
        <span className="max-w-full truncate text-[11cqw]">{away}</span>
      </p>
    </div>
  );
}
