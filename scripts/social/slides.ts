/**
 * The slides of the Instagram posts as HTML pages: a carousel's images and a
 * reel's scenes. Rendered by scripts/social/draw.ts.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type { MatchPost } from "./match-post";
import { paginate, SITE_HOST, type PostItem, type SlideRow, type WeekendPost } from "./weekend-post";

/** Instagram's portrait sizes: 4:5 for the carousel, 9:16 for the reel. */
export const POST_SIZE = { width: 1080, height: 1350 };
export const REEL_SIZE = { width: 1080, height: 1920 };

// The site's dark theme (app/globals.css).
const BACKGROUND = "#0b1313";
const SURFACE = "#131e1e";
const FOREGROUND = "#e4eeed";
const MUTED = "#9aafae";
const DICLE = "#2dd4bf";
const ON_DICLE = "#062a28";
const FREE = "#6ee7b7";

const FONT_CSS =
  "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,700;12..96,800&family=Figtree:wght@400;500;600;700&display=block";

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const STYLE = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: ${POST_SIZE.width}px; height: ${POST_SIZE.height}px; }
  body {
    background: ${BACKGROUND}; color: ${FOREGROUND};
    font-family: 'Figtree', 'Segoe UI', Arial, sans-serif;
    display: flex; flex-direction: column; padding: 72px;
    background-image: radial-gradient(circle at 85% 0%, rgba(45, 212, 191, 0.16), transparent 55%);
  }
  .display { font-family: 'Bricolage Grotesque', 'Segoe UI', Arial, sans-serif; font-weight: 800; letter-spacing: -0.02em; }
  .brand { display: flex; align-items: center; gap: 20px; font-size: 34px; }
  .leaf {
    position: relative; width: 62px; height: 66px; border-radius: 14px; background: ${DICLE}; color: ${ON_DICLE};
    display: flex; align-items: flex-end; justify-content: center; padding-bottom: 9px; font-size: 28px; line-height: 1;
  }
  .leaf::before { content: ''; position: absolute; left: 13px; right: 13px; top: 9px; height: 4px; border-radius: 2px; background: currentColor; opacity: 0.5; }
  .footer { margin-top: auto; display: flex; justify-content: space-between; align-items: center; font-size: 28px; color: ${MUTED}; font-weight: 500; }
  .pill { background: ${DICLE}; color: ${ON_DICLE}; border-radius: 999px; padding: 14px 30px; font-weight: 700; font-size: 28px; }

  .cover-title { margin-top: auto; font-size: 124px; line-height: 0.98; }
  .cover-title em { font-style: normal; color: ${DICLE}; }
  .cover-range { margin-top: 36px; font-size: 52px; font-weight: 600; }
  .cover-count { margin-top: 14px; font-size: 34px; color: ${MUTED}; }

  .rows { margin-top: 44px; display: flex; flex-direction: column; gap: 18px; }
  .day { font-size: 44px; color: ${DICLE}; margin-top: 10px; }
  .day small { font-family: 'Figtree', sans-serif; font-size: 26px; font-weight: 500; color: ${MUTED}; letter-spacing: 0; margin-left: 12px; }
  .item { background: ${SURFACE}; border-radius: 28px; padding: 26px 30px; display: flex; gap: 28px; align-items: center; height: 200px; }
  .thumb {
    position: relative; flex: none; width: 134px; height: 134px; border-radius: 20px; overflow: hidden;
    background: ${DICLE}; color: ${ON_DICLE}; display: flex; align-items: center; justify-content: center; font-size: 56px;
  }
  .thumb img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; object-position: center 20%; }
  .thumb.match { background: repeating-linear-gradient(0deg, #0f4a2d 0 17px, #0c3b24 17px 34px); }
  .thumb.match img { inset: 10px; width: 114px; height: 114px; object-fit: contain; }
  .time { font-size: 30px; color: ${DICLE}; font-variant-numeric: tabular-nums; margin-bottom: 4px; }
  .text { min-width: 0; flex: 1; }
  .title { font-size: 36px; line-height: 1.12; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .venue { margin-top: 6px; font-size: 24px; color: ${MUTED}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .price { font-size: 28px; font-weight: 700; white-space: nowrap; }
  .price.free { color: ${FREE}; }

  .outro-title { margin-top: auto; font-size: 92px; line-height: 1.02; }
  .outro-text { margin-top: 30px; font-size: 38px; color: ${MUTED}; line-height: 1.35; }
  .outro-url { margin-top: 44px; font-size: 46px; color: ${DICLE}; }

  .match-crest { margin-top: auto; }
  .match-crest .thumb { width: 300px; height: 300px; border-radius: 44px; }
  .match-crest .thumb.match img { inset: 34px; width: 232px; height: 232px; }
  .match-label { margin-top: 48px; font-size: 44px; color: ${DICLE}; text-transform: uppercase; letter-spacing: 0.06em; }
  .match-teams { margin-top: 14px; font-size: 96px; line-height: 1.02; }
  .match-teams span { color: ${MUTED}; }
  .match-when { margin-top: 34px; font-size: 50px; font-weight: 600; }
  .match-place { margin-top: 12px; font-size: 34px; color: ${MUTED}; }
`;

/** Amedspor's crest, the same file the site's match poster uses. */
const CREST = `data:image/png;base64,${readFileSync(
  fileURLToPath(new URL("../../public/amedspor-logo.png", import.meta.url)),
).toString("base64")}`;

/** The picture beside an event: its poster, the crest for a match, or its first letter. */
function thumb(item: PostItem): string {
  if (item.match) return `<span class="thumb match"><img src="${CREST}" alt=""></span>`;
  const poster = item.image ? `<img src="${escapeHtml(item.image)}" alt="" onerror="this.remove()">` : "";
  return `<span class="thumb display">${escapeHtml(item.title.slice(0, 1))}${poster}</span>`;
}

const BRAND = `<div class="brand display"><span class="leaf">21</span>Diyarbakır Etkinlik</div>`;

function page(body: string, extraStyle = ""): string {
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><link rel="stylesheet" href="${FONT_CSS}"><style>${STYLE}${extraStyle}</style></head><body>${body}</body></html>`;
}

/**
 * The cover's question, its lines joined by `separator`. The closing line
 * ("ne var?") is kept whole: joined by a space the lines wrap where the
 * slide's width says, and that used to leave "var?" on a line of its own.
 */
function coverTitle(post: WeekendPost, separator: string): string {
  const { title } = post.texts;
  return title
    .map((line, i) => {
      const text = escapeHtml(line.text);
      const whole = i === title.length - 1 ? text.replace(/ /g, "&nbsp;") : text;
      return line.em ? `<em>${whole}</em>` : whole;
    })
    .join(separator);
}

/** "Bu hafta sonu 4 etkinlik daha var. ", or nothing when every event was shown. */
function moreText(post: WeekendPost, left: number): string {
  const { texts } = post;
  // An occasion's words are typed in by hand, so they are escaped like any other text.
  return left > 0 ? `${escapeHtml(texts.period)} ${left} ${escapeHtml(texts.unit)} daha var. ` : "";
}

function coverSlide(post: WeekendPost): string {
  return page(`${BRAND}
    <h1 class="cover-title display">${coverTitle(post, " ")}</h1>
    <p class="cover-range">${escapeHtml(post.range)}</p>
    <p class="cover-count">${post.total} ${escapeHtml(post.texts.unit)}</p>
    <div class="footer"><span>${SITE_HOST}</span><span class="pill">Kaydır →</span></div>`);
}

function rowsHtml(rows: SlideRow[]): string {
  return rows
    .map((row) => {
      if (row.kind === "day") {
        return `<h2 class="day display">${escapeHtml(row.label)}${row.continued ? "<small>devam</small>" : ""}</h2>`;
      }
      const { item } = row;
      const price = item.price ? `<span class="price${item.free ? " free" : ""}">${escapeHtml(item.price)}</span>` : "";
      return `<div class="item">
        ${thumb(item)}
        <div class="text">
          ${item.time ? `<p class="time display">${item.time}</p>` : ""}
          <p class="title display">${escapeHtml(item.title)}</p>
          ${item.venue ? `<p class="venue">${escapeHtml(item.venue)}</p>` : ""}
        </div>
        ${price}
      </div>`;
    })
    .join("");
}

function listSlide(rows: SlideRow[], index: number, count: number): string {
  return page(`${BRAND}<div class="rows">${rowsHtml(rows)}</div>
    <div class="footer"><span>${SITE_HOST}</span><span>${index} / ${count}</span></div>`);
}

function outroSlide(post: WeekendPost, left: number): string {
  const more = moreText(post, left);
  return page(`${BRAND}
    <h1 class="outro-title display">Hepsi tek takvimde.</h1>
    <p class="outro-text">${more}Saatler, fiyatlar ve bilet bağlantıları sitede; liste her gün güncellenir.</p>
    <p class="outro-url display">${SITE_HOST}</p>
    <div class="footer"><span>Konser · Tiyatro · Stand-up · Maç</span><span class="pill">Link profilde</span></div>`);
}

/** The carousel: cover, the events day by day, a closing slide. */
export function postSlides(post: WeekendPost): string[] {
  const { lists, left } = paginate(post);
  return [
    coverSlide(post),
    ...lists.map((rows, i) => listSlide(rows, i + 2, lists.length + 2)),
    outroSlide(post, left),
  ];
}

/** One scene of the reel: a page whose CSS animations run for `ms`. */
export interface Scene {
  html: string;
  ms: number;
  /** When everything has arrived; nothing moves from here until the exit. */
  settledAt: number;
}

/** The last stretch of a scene, in which its content fades out. */
export const SCENE_EXIT_MS = 250;
const ENTER_MS = 450;
const STAGGER_MS = 130;

/**
 * Instagram lays its own buttons and the caption over a reel's bottom and
 * right edge, and its header over the top, so the content keeps clear of them.
 */
const REEL_STYLE = `
  html, body { width: ${REEL_SIZE.width}px; height: ${REEL_SIZE.height}px; }
  body { padding: 230px 72px 430px; overflow: hidden; }
  .brand { font-size: 40px; }
  .scene { flex: 1; display: flex; flex-direction: column; animation: leave ${SCENE_EXIT_MS}ms ease-in both; }
  .enter { animation: enter ${ENTER_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1) both; }
  .pop { animation: pop ${ENTER_MS}ms cubic-bezier(0.2, 1.3, 0.4, 1) both; }
  @keyframes enter { from { opacity: 0; transform: translateY(60px); } }
  @keyframes pop { from { opacity: 0; transform: scale(0.6); } }
  @keyframes leave { to { opacity: 0; } }
  .cover-title { margin-top: 110px; font-size: 136px; }
  .cover-range { font-size: 60px; }
  .cover-count { font-size: 42px; }
  .strip { margin-top: auto; display: flex; gap: 24px; }
  .strip .thumb { width: 216px; height: 270px; border-radius: 28px; font-size: 96px; }
  .strip .thumb.match img { inset: 28px; width: 160px; height: 214px; }
  .rows { margin-top: 56px; gap: 22px; }
  .day { font-size: 56px; }
  .item { height: 212px; }
  .title { font-size: 40px; }
  .venue { font-size: 27px; }
  .time { font-size: 34px; }
  .outro-title { margin-top: 300px; font-size: 112px; }
  .outro-text { font-size: 44px; }
  .outro-url { font-size: 54px; }
`;

/** `still`: how many of the parts do not move. */
function scene(parts: string[], ms: number, still = 0): Scene {
  const moving = parts.length - still;
  return {
    html: page(
      `${BRAND}<div class="scene" style="animation-delay:${ms - SCENE_EXIT_MS}ms">${parts.join("")}</div>`,
      REEL_STYLE,
    ),
    ms,
    settledAt: moving > 0 ? ENTER_MS + (moving - 1) * STAGGER_MS : 0,
  };
}

const delayed = (kind: "enter" | "pop", order: number, html: string) =>
  `<div class="${kind}" style="animation-delay:${order * STAGGER_MS}ms">${html}</div>`;

/** The reel: the same events as the carousel, one scene per slide. */
export function reelScenes(post: WeekendPost): Scene[] {
  const { lists, left } = paginate(post);
  // Posters make the opening worth stopping at; the words are there from the first frame.
  const posters = post.days
    .flatMap((day) => day.items)
    .filter((item) => item.image || item.match)
    // A play on two evenings, or a theatre's stand-in picture, shows once.
    .filter((item, i, all) => all.findIndex((other) => other.image === item.image) === i)
    .slice(0, 4);

  const cover = scene(
    [
      `<h1 class="cover-title display">${coverTitle(post, "<br>")}</h1>
       <p class="cover-range">${escapeHtml(post.range)}</p>
       <p class="cover-count">${post.total} ${escapeHtml(post.texts.unit)}</p>
       <div class="strip">`,
      ...posters.map((item, i) => delayed("pop", i, thumb(item))),
      `</div>`,
    ],
    2600,
    // The words and the strip's two tags do not move.
    2,
  );

  const listScenes = lists.map((rows) => {
    const parts = rows.map((row, i) => delayed("enter", i, rowsHtml([row])));
    // Time to read: a base plus a little for each event.
    const items = rows.filter((row) => row.kind === "item").length;
    return scene([`<div class="rows">`, ...parts, `</div>`], 1400 + items * 600, 2);
  });

  const more = moreText(post, left);
  const outro = scene(
    [
      delayed("enter", 0, `<h1 class="outro-title display">Hepsi tek takvimde.</h1>`),
      delayed("enter", 1, `<p class="outro-text">${more}Saatler, fiyatlar ve bilet bağlantıları sitede.</p>`),
      delayed("enter", 2, `<p class="outro-url display">${SITE_HOST}</p>`),
    ],
    3000,
  );
  return [cover, ...listScenes, outro];
}

const MATCH_CREST = `<div class="match-crest"><span class="thumb match"><img src="${CREST}" alt=""></span></div>`;

function matchParts(post: MatchPost): string[] {
  return [
    `<p class="match-label display">${escapeHtml(post.headline)}</p>`,
    `<h1 class="match-teams display">${escapeHtml(post.home)} <span>–</span> ${escapeHtml(post.away)}</h1>`,
    `<p class="match-when">${escapeHtml(post.date)} · ${post.time}</p>`,
    `<p class="match-place">${escapeHtml([post.place, post.competition].filter(Boolean).join(" · "))}</p>`,
  ];
}

/** The match-day post's one image. */
export function matchSlides(post: MatchPost): string[] {
  return [
    page(`${BRAND}${MATCH_CREST}${matchParts(post).join("")}
      <div class="footer"><span>${SITE_HOST}</span><span class="pill">Maç takvimi sitede</span></div>`),
  ];
}

const MATCH_REEL_STYLE = `
  .match-crest { margin-top: 150px; }
  .match-crest .thumb { width: 380px; height: 380px; }
  .match-crest .thumb.match img { inset: 44px; width: 292px; height: 292px; }
  .match-label { font-size: 52px; margin-top: 64px; }
  .match-teams { font-size: 112px; }
  .match-when { font-size: 58px; }
  .match-place { font-size: 38px; }
`;

/** The match-day reel: the match, then where the rest of the calendar is. */
export function matchScenes(post: MatchPost): Scene[] {
  const withStyle = (made: Scene): Scene => ({ ...made, html: made.html.replace("</style>", `${MATCH_REEL_STYLE}</style>`) });
  const match = scene(
    [delayed("pop", 0, MATCH_CREST), ...matchParts(post).map((part, i) => delayed("enter", i + 1, part))],
    4600,
  );
  const outro = scene(
    [
      delayed("enter", 0, `<h1 class="outro-title display">Hepsi tek takvimde.</h1>`),
      delayed("enter", 1, `<p class="outro-text">Maçlar, konserler, tiyatro: Diyarbakır'da ne varsa sitede.</p>`),
      delayed("enter", 2, `<p class="outro-url display">${SITE_HOST}</p>`),
    ],
    2800,
  );
  return [withStyle(match), outro];
}
