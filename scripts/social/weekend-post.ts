/**
 * The weekly "this weekend in Diyarbakır" Instagram post, as data: which
 * events go on which slide, and the caption. Pure — rendering the slides to
 * images and video is scripts/social/slides.ts and generate.ts.
 */
import { TFF_MATCH_URL_PREFIX } from "../../lib/amedspor";
import { addCalendarDays, isFreePrice } from "../../lib/event-filters";
import { groupSessions } from "../../lib/event-groups";
import {
  formatDayLong,
  formatDayRange,
  formatEventPrice,
  formatEventTime,
  istanbulDayKey,
  splitEventTitle,
} from "../../lib/format-event";
import { venueDisplayName, venueSlug } from "../../lib/venue-pages";

export const SITE_HOST = "diyarbakiretkinlik.vercel.app";

/** Rows of text a list slide holds; a day heading takes one. */
export const ROWS_PER_SLIDE = 5;
/** Instagram's carousel limit is higher; past ten nobody swipes. */
export const MAX_SLIDES = 10;
const CAPTION_LIMIT = 2200;

/**
 * Instagram accounts of the venues, by a part of the venue's slug. Mentioned
 * under the caption so the venue sees the post. Each was looked up on
 * Instagram by hand: a venue without a certain account stays out.
 */
const VENUE_ACCOUNTS: { key: string; account: string }[] = [
  // The municipality's halls have no account of their own.
  { key: "sezai-karakoc", account: "diyarbakirbld" },
  { key: "sehir-tiyatrosu", account: "dbstsehirtiyatrosu" },
  { key: "devlet-tiyatrosu", account: "diyarbakirdt" },
  // The state theatre's stage.
  { key: "cahit-sitki", account: "diyarbakirdt" },
  { key: "holly-stone", account: "hollystone.diyarbakir" },
  { key: "mordem", account: "mordemsanat" },
];

/** Amedspor's own account, mentioned when the post has one of its matches. */
const AMEDSPOR_ACCOUNT = "amedskofficial";

/**
 * The accounts to mention under the post, each once, in order of appearance:
 * the venues', and the club's for a match.
 */
export function venueAccounts(post: WeekendPost): string[] {
  const accounts: string[] = [];
  for (const day of post.days) {
    for (const item of day.items) {
      const slug = item.venue ? venueSlug(item.venue) : null;
      const account = item.match
        ? AMEDSPOR_ACCOUNT
        : slug && VENUE_ACCOUNTS.find((venue) => slug.includes(venue.key))?.account;
      if (account && !accounts.includes(account)) accounts.push(account);
    }
  }
  return accounts;
}

export interface PostEvent {
  image_url: string | null;
  source_url: string | null;
  title: string;
  start_at: string;
  price: string | null;
  venue_id: string | null;
  venue: { name: string } | null;
}

export interface PostItem {
  /** The event's poster, shown small beside the line. */
  image: string | null;
  /** An Amedspor match, which has no poster: shown with the club's crest. */
  match: boolean;
  time: string;
  title: string;
  venue: string | null;
  price: string | null;
  free: boolean;
}

export interface PostDay {
  key: string;
  /** "12 Aralık Cumartesi" */
  label: string;
  items: PostItem[];
}

export interface WeekendPost {
  /** "12 – 13 Aralık" */
  range: string;
  days: PostDay[];
  total: number;
}

/**
 * One line per show per day, soonest first — the same grouping as the
 * site's weekend page, so a play with a matinee and an evening show is one
 * line (at its first hour) rather than two.
 */
export function buildWeekendPost(events: PostEvent[], from: string, to: string): WeekendPost {
  const groups = groupSessions(events);
  const days: PostDay[] = [];
  for (let key = from; key <= to; key = addCalendarDays(key, 1)) {
    const sessions = groups
      .flatMap((group) => {
        const session = group.sessions.find((s) => istanbulDayKey(s.start_at) === key);
        return session ? [session] : [];
      })
      .sort((a, b) => a.start_at.localeCompare(b.start_at));
    if (sessions.length === 0) continue;
    days.push({
      key,
      label: formatDayLong(key),
      items: sessions.map((session) => ({
        image: session.image_url,
        match: !session.image_url && (session.source_url?.startsWith(TFF_MATCH_URL_PREFIX) ?? false),
        time: formatEventTime(session.start_at),
        title: splitEventTitle(session.title).title,
        venue: session.venue ? venueDisplayName(session.venue.name) : null,
        price: formatEventPrice(session.price),
        free: isFreePrice(session.price),
      })),
    });
  }
  return { range: formatDayRange(from, to), days, total: days.reduce((sum, day) => sum + day.items.length, 0) };
}

export type SlideRow = { kind: "day"; label: string; continued: boolean } | { kind: "item"; item: PostItem };

export interface Slides {
  /** The list slides, between the cover and the closing slide. */
  lists: SlideRow[][];
  /** Events that did not fit; the closing slide sends people to the site for them. */
  left: number;
}

/**
 * Lays the days out over list slides of ROWS_PER_SLIDE rows. A day running
 * over a slide repeats its heading ("devam"), and a heading is never the
 * last row of a slide.
 */
export function paginate(post: WeekendPost, maxLists: number = MAX_SLIDES - 2): Slides {
  const lists: SlideRow[][] = [];
  let current: SlideRow[] = [];
  let shown = 0;

  const flush = () => {
    if (current.length > 0) lists.push(current);
    current = [];
  };

  outer: for (const day of post.days) {
    let continued = false;
    for (const item of day.items) {
      const needsHeading = current.length === 0 || !continued;
      const rowsNeeded = needsHeading ? 2 : 1;
      if (current.length + rowsNeeded > ROWS_PER_SLIDE) {
        flush();
        if (lists.length === maxLists) break outer;
      }
      if (current.length === 0 || !continued) {
        current.push({ kind: "day", label: day.label, continued });
      }
      current.push({ kind: "item", item });
      continued = true;
      shown++;
    }
  }
  if (lists.length < maxLists) flush();

  return { lists, left: post.total - shown };
}

const HASHTAGS =
  "#diyarbakır #diyarbakıretkinlik #amed #diyarbakırkonser #diyarbakırtiyatro #haftasonu #etkinlik #konser #tiyatro";

/** The caption: the same list as text, then where the rest is. Kept under Instagram's limit. */
export function buildCaption(post: WeekendPost): string {
  const head = `Bu hafta sonu Diyarbakır'da ne var? (${post.range})`;
  const accounts = venueAccounts(post);
  const mentions = accounts.length > 0 ? `\n\nEtiketler: ${accounts.map((account) => `@${account}`).join(" ")}` : "";
  const tail = `Saatler, fiyatlar ve bilet bağlantıları: ${SITE_HOST} (link profilde)${mentions}\n\n${HASHTAGS}`;

  const lines: string[] = [];
  let listed = 0;
  let budget = CAPTION_LIMIT - head.length - tail.length - 80;
  outer: for (const day of post.days) {
    const heading = `\n${day.label}`;
    if (budget < heading.length + 40) break;
    lines.push(heading);
    budget -= heading.length + 1;
    for (const item of day.items) {
      const line = `• ${item.time} ${item.title}${item.venue ? ` — ${item.venue}` : ""}`;
      if (budget < line.length + 1) break outer;
      lines.push(line);
      budget -= line.length + 1;
      listed++;
    }
  }
  const more = post.total > listed ? `\n… ve ${post.total - listed} etkinlik daha.` : "";
  return `${head}\n${lines.join("\n")}${more}\n\n${tail}`;
}
