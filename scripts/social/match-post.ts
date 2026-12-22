/**
 * The match-day Instagram post, as data: Amedspor's next match from the
 * `matches` table (scripts/scrapers/amedspor-tff.ts) and its caption. Pure —
 * drawn by scripts/social/slides.ts and draw.ts.
 */
import { formatDayLong, formatEventTime, istanbulDayKey } from "../../lib/format-event";
import { AMEDSPOR_ACCOUNT, SITE_HOST } from "./weekend-post";

export interface MatchRow {
  home_team: string;
  away_team: string;
  is_home: boolean;
  start_at: string;
  stadium: string | null;
  city: string | null;
  competition: string | null;
}

export interface MatchPost {
  /** "Maç günü" on the day, "Sıradaki maç" before it. */
  headline: string;
  home: string;
  away: string;
  /** "27 Aralık Pazar" */
  date: string;
  time: string;
  /** The stadium, with its city for an away match. */
  place: string | null;
  competition: string | null;
}

export function buildMatchPost(match: MatchRow, todayKey: string): MatchPost {
  const day = istanbulDayKey(match.start_at);
  const place = match.is_home ? match.stadium : [match.stadium, match.city].filter(Boolean).join(", ");
  return {
    headline: day === todayKey ? "Maç günü" : "Sıradaki maç",
    home: match.home_team,
    away: match.away_team,
    date: formatDayLong(day),
    time: formatEventTime(match.start_at),
    place: place || null,
    competition: match.competition,
  };
}

const HASHTAGS = "#amedspor #amed #diyarbakır #maçgünü #futbol #diyarbakıretkinlik";

export function buildMatchCaption(post: MatchPost): string {
  const facts = [`${post.date}, ${post.time}`, post.place, post.competition].filter(Boolean).join("\n");
  return `${post.headline}: ${post.home} – ${post.away}\n\n${facts}\n\nMaç takvimi ve Diyarbakır'daki diğer etkinlikler: ${SITE_HOST} (link profilde)\n\nEtiketler: @${AMEDSPOR_ACCOUNT}\n\n${HASHTAGS}`;
}
