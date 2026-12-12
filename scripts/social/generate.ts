/**
 * generate.ts — renders this weekend's Instagram post: a carousel of
 * 1080x1350 images (cover, the events day by day, a closing slide) and the
 * caption, into `social-out/` (or the directory given as the first
 * argument).
 *
 *   npx tsx scripts/social/generate.ts [out-dir]
 *
 * Reads the same rows the site's weekend page shows, with the same env vars
 * the scrapers use. Only draws: nothing is posted from here.
 *
 * Slides are HTML rendered in headless Chromium, as scripts/generate-icons.ts
 * does and for the same reason: real fonts, so Turkish and Kurdish letters
 * cannot come out as boxes.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

import { addCalendarDays, getUpcomingFloor, weekendRange } from "../../lib/event-filters";
import { istanbulTodayDateString } from "../../lib/istanbul-time";
import { getDiyarbakirCityId } from "../scrapers/lib/resolve-refs";
import { getSupabaseAdmin } from "../scrapers/lib/supabase-admin";
import {
  buildCaption,
  buildWeekendPost,
  paginate,
  SITE_HOST,
  type PostEvent,
  type SlideRow,
  type WeekendPost,
} from "./weekend-post";

const WIDTH = 1080;
const HEIGHT = 1350;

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
  html, body { width: ${WIDTH}px; height: ${HEIGHT}px; }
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
  .time { font-size: 30px; color: ${DICLE}; font-variant-numeric: tabular-nums; margin-bottom: 4px; }
  .text { min-width: 0; flex: 1; }
  .title { font-size: 36px; line-height: 1.12; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .venue { margin-top: 6px; font-size: 24px; color: ${MUTED}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .price { font-size: 28px; font-weight: 700; white-space: nowrap; }
  .price.free { color: ${FREE}; }

  .outro-title { margin-top: auto; font-size: 92px; line-height: 1.02; }
  .outro-text { margin-top: 30px; font-size: 38px; color: ${MUTED}; line-height: 1.35; }
  .outro-url { margin-top: 44px; font-size: 46px; color: ${DICLE}; }
`;

const BRAND = `<div class="brand display"><span class="leaf">21</span>Diyarbakır Etkinlik</div>`;

function page(body: string): string {
  return `<!doctype html><html lang="tr"><head><meta charset="utf-8"><link rel="stylesheet" href="${FONT_CSS}"><style>${STYLE}</style></head><body>${body}</body></html>`;
}

function coverSlide(post: WeekendPost): string {
  return page(`${BRAND}
    <h1 class="cover-title display">Bu hafta sonu <em>Diyarbakır'da</em> ne var?</h1>
    <p class="cover-range">${escapeHtml(post.range)}</p>
    <p class="cover-count">${post.total} etkinlik</p>
    <div class="footer"><span>${SITE_HOST}</span><span class="pill">Kaydır →</span></div>`);
}

function listSlide(rows: SlideRow[], index: number, count: number): string {
  const html = rows
    .map((row) => {
      if (row.kind === "day") {
        return `<h2 class="day display">${escapeHtml(row.label)}${row.continued ? "<small>devam</small>" : ""}</h2>`;
      }
      const { item } = row;
      const price = item.price ? `<span class="price${item.free ? " free" : ""}">${escapeHtml(item.price)}</span>` : "";
      return `<div class="item">
        <span class="thumb display">${escapeHtml(item.title.slice(0, 1))}${
          item.image ? `<img src="${escapeHtml(item.image)}" alt="" onerror="this.remove()">` : ""
        }</span>
        <div class="text">
          <p class="time display">${item.time}</p>
          <p class="title display">${escapeHtml(item.title)}</p>
          ${item.venue ? `<p class="venue">${escapeHtml(item.venue)}</p>` : ""}
        </div>
        ${price}
      </div>`;
    })
    .join("");
  return page(`${BRAND}<div class="rows">${html}</div>
    <div class="footer"><span>${SITE_HOST}</span><span>${index} / ${count}</span></div>`);
}

function outroSlide(left: number): string {
  const more = left > 0 ? `Bu hafta sonu ${left} etkinlik daha var. ` : "";
  return page(`${BRAND}
    <h1 class="outro-title display">Hepsi tek takvimde.</h1>
    <p class="outro-text">${more}Saatler, fiyatlar ve bilet bağlantıları sitede; liste her gün güncellenir.</p>
    <p class="outro-url display">${SITE_HOST}</p>
    <div class="footer"><span>Konser · Tiyatro · Stand-up · Maç</span><span class="pill">Link profilde</span></div>`);
}

async function main() {
  const outDir = path.resolve(process.argv[2] ?? "social-out");
  const { from, to } = weekendRange(istanbulTodayDateString());

  const supabase = getSupabaseAdmin();
  const cityId = await getDiyarbakirCityId(supabase);
  const { data, error } = await supabase
    .from("events")
    .select("image_url, title, start_at, price, venue_id, venue:venues(name)")
    .eq("status", "approved")
    .eq("city_id", cityId)
    .gte("start_at", getUpcomingFloor(from))
    .lt("start_at", getUpcomingFloor(addCalendarDays(to, 1)))
    .order("start_at", { ascending: true })
    .returns<PostEvent[]>();
  if (error) throw error;

  const post = buildWeekendPost(data ?? [], from, to);
  if (post.total === 0) {
    console.log(`No events for ${post.range}; nothing to draw.`);
    return;
  }

  const { lists, left } = paginate(post);
  const slides = [
    coverSlide(post),
    ...lists.map((rows, i) => listSlide(rows, i + 2, lists.length + 2)),
    outroSlide(left),
  ];

  await mkdir(outDir, { recursive: true });
  const browser = await chromium.launch();
  try {
    const tab = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT } });
    for (const [i, html] of slides.entries()) {
      await tab.setContent(html, { waitUntil: "networkidle" });
      await tab.evaluate(() => document.fonts.ready);
      const file = path.join(outDir, `${String(i + 1).padStart(2, "0")}.png`);
      await tab.screenshot({ path: file });
      console.log(`wrote ${file}`);
    }
  } finally {
    await browser.close();
  }

  await writeFile(path.join(outDir, "caption.txt"), buildCaption(post), "utf8");
  console.log(`${post.total} event(s) for ${post.range}: ${slides.length} slide(s) and caption.txt in ${outDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
