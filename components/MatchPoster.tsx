/**
 * The poster for a football match, which has no artwork of its own: a
 * shield in Amedspor's green, red and white over a pitch, with the two
 * sides' names. Drawn here rather than using the club's crest, which is
 * the club's to license.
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

      <svg aria-hidden="true" viewBox="0 0 64 72" className="relative w-[34cqw] drop-shadow-lg">
        <defs>
          <clipPath id="match-poster-shield">
            <path d="M32 2 60 10v26c0 17-11.5 27.5-28 34C15.5 63.5 4 53 4 36V10z" />
          </clipPath>
        </defs>
        <g clipPath="url(#match-poster-shield)">
          <rect width="32" height="72" fill="#12824a" />
          <rect x="32" width="32" height="72" fill="#c8202f" />
          <rect y="24" width="64" height="22" fill="#fff" />
        </g>
        <path
          d="M32 2 60 10v26c0 17-11.5 27.5-28 34C15.5 63.5 4 53 4 36V10z"
          fill="none"
          stroke="#fff"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        {/* A ball on the white band. */}
        <circle cx="32" cy="35" r="8.5" fill="#fff" stroke="#14202b" strokeWidth="1.5" />
        <path d="m32 30.5 4.3 3.1-1.65 5.05h-5.3L27.7 33.6z" fill="#14202b" />
        <path
          d="M32 30.5v-4M36.3 33.6l3.8-1.3M34.65 38.65l2.4 3.3M29.35 38.65l-2.4 3.3M27.7 33.6l-3.8-1.3"
          stroke="#14202b"
          strokeWidth="1.3"
          strokeLinecap="round"
        />
      </svg>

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
