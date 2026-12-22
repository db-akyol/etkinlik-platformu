/**
 * generate.ts — renders an Instagram post into `social-out/` (or the
 * directory given as the first argument):
 *
 *   01.png …        the carousel, 1080x1350
 *   reel.mp4        the same as a short vertical video, 1080x1920
 *   reel-cover.png  the reel's cover image
 *   caption.txt     the caption, for either
 *
 *   npx tsx scripts/social/generate.ts [out-dir] [weekend|free|match]
 *
 *   weekend  this weekend's events, as the site's weekend page shows them
 *   free     the free events of the seven days from today
 *   match    Amedspor's next match with a confirmed hour
 *
 * Reads with the same env vars the scrapers use. Only draws: nothing is
 * posted from here. The reel needs ffmpeg on the PATH.
 */
import path from "node:path";

import { addCalendarDays, getUpcomingFloor, weekendRange } from "../../lib/event-filters";
import { istanbulTodayDateString } from "../../lib/istanbul-time";
import { getDiyarbakirCityId } from "../scrapers/lib/resolve-refs";
import { getSupabaseAdmin } from "../scrapers/lib/supabase-admin";
import { draw, drawMatch } from "./draw";
import { buildMatchPost, type MatchRow } from "./match-post";
import { buildWeekendPost, type PostEvent } from "./weekend-post";

const KINDS = ["weekend", "free", "match"] as const;

async function main() {
  const outDir = path.resolve(process.argv[2] ?? "social-out");
  const kind = (process.argv[3] ?? "weekend") as (typeof KINDS)[number];
  if (!KINDS.includes(kind)) throw new Error(`Unknown post "${kind}": expected one of ${KINDS.join(", ")}`);

  const today = istanbulTodayDateString();
  const supabase = getSupabaseAdmin();

  if (kind === "match") {
    const { data, error } = await supabase
      .from("matches")
      .select("home_team, away_team, is_home, start_at, stadium, city, competition")
      .eq("tentative", false)
      .gte("start_at", new Date().toISOString())
      .order("start_at", { ascending: true })
      .limit(1)
      .returns<MatchRow[]>();
    if (error) throw error;
    if (!data?.[0]) {
      console.log("No upcoming match with a confirmed hour; nothing to draw.");
      return;
    }
    await drawMatch(buildMatchPost(data[0], today), outDir);
    return;
  }

  const { from, to } = kind === "free" ? { from: today, to: addCalendarDays(today, 6) } : weekendRange(today);
  const cityId = await getDiyarbakirCityId(supabase);
  const { data, error } = await supabase
    .from("events")
    .select("image_url, source_url, title, start_at, price, venue_id, venue:venues(name)")
    .eq("status", "approved")
    .eq("city_id", cityId)
    .gte("start_at", getUpcomingFloor(from))
    .lt("start_at", getUpcomingFloor(addCalendarDays(to, 1)))
    .order("start_at", { ascending: true })
    .returns<PostEvent[]>();
  if (error) throw error;

  const post = buildWeekendPost(data ?? [], from, to, kind);
  if (post.total === 0) {
    console.log(`No ${kind === "free" ? "free " : ""}events for ${post.range}; nothing to draw.`);
    return;
  }

  await draw(post, outDir);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
