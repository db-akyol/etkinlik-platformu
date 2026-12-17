/**
 * generate.ts — renders this weekend's Instagram post into `social-out/`
 * (or the directory given as the first argument):
 *
 *   01.png …        the carousel, 1080x1350
 *   reel.mp4        the same events as a short vertical video, 1080x1920
 *   reel-cover.png  the reel's cover image
 *   caption.txt     the caption, for either
 *
 *   npx tsx scripts/social/generate.ts [out-dir]
 *
 * Reads the same rows the site's weekend page shows, with the same env vars
 * the scrapers use. Only draws: nothing is posted from here. The reel needs
 * ffmpeg on the PATH.
 */
import path from "node:path";

import { addCalendarDays, getUpcomingFloor, weekendRange } from "../../lib/event-filters";
import { istanbulTodayDateString } from "../../lib/istanbul-time";
import { getDiyarbakirCityId } from "../scrapers/lib/resolve-refs";
import { getSupabaseAdmin } from "../scrapers/lib/supabase-admin";
import { draw } from "./draw";
import { buildWeekendPost, type PostEvent } from "./weekend-post";

async function main() {
  const outDir = path.resolve(process.argv[2] ?? "social-out");
  const { from, to } = weekendRange(istanbulTodayDateString());

  const supabase = getSupabaseAdmin();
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

  const post = buildWeekendPost(data ?? [], from, to);
  if (post.total === 0) {
    console.log(`No events for ${post.range}; nothing to draw.`);
    return;
  }

  await draw(post, outDir);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
