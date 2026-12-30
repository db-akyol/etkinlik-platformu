/**
 * The list posts for Instagram, as data: the weekly "this weekend in
 * Diyarbakır" and "free this week", and one for an occasion asked for by
 * hand — which events go on which slide, and the caption. Pure — rendering
 * the slides to images and video is scripts/social/slides.ts and generate.ts.
 */
import { TFF_MATCH_URL_PREFIX } from "../../lib/amedspor";
import { isOnDay } from "../../lib/day-events";
import { addCalendarDays, isFreePrice, parseDayParam } from "../../lib/event-filters";
import { groupSessions } from "../../lib/event-groups";
import {
  formatDayLong,
  formatDayRange,
  formatEventHour,
  formatEventPrice,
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
  // The state theatre's three stages all carry its name (see KNOWN_VENUES in
  // lib/venue-pages.ts). The Cahit Sıtkı Tarancı centre itself does not
  // bring the theatre in: its other hall takes touring plays.
  { key: "devlet-tiyatrosu", account: "diyarbakirdt" },
  { key: "holly-stone", account: "hollystone.diyarbakir" },
  { key: "mordem", account: "mordemsanat" },
];

/** Amedspor's own account, mentioned when the post has one of its matches. */
export const AMEDSPOR_ACCOUNT = "amedskofficial";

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
  /** With the start, what tells an event without an hour: lib/day-events.ts. */
  end_at?: string | null;
  price: string | null;
  venue_id: string | null;
  venue: { name: string } | null;
}

export interface PostItem {
  /** The event's poster, shown small beside the line: its address, or the picture itself once fetched. */
  image: string | null;
  /** An Amedspor match, which has no poster: shown with the club's crest. */
  match: boolean;
  /** "20:00", or every hour of the day's sessions: "15:00 · 20:00". Empty for an event without an hour. */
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

/** Which events a post lists: all of its days', or only the free ones. */
export type PostKind = "weekend" | "free";

/** The words a post is written in. */
export interface PostTexts {
  /** The question on the cover, a line each on the reel; `em` is the coloured line. */
  title: { text: string; em?: true }[];
  /** "Bu hafta sonu 4 etkinlik daha var." */
  period: string;
  unit: string;
  hashtags: string;
}

export const POST_TEXTS: Record<PostKind, PostTexts> = {
  weekend: {
    title: [{ text: "Bu hafta sonu" }, { text: "Diyarbakır'da", em: true }, { text: "ne var?" }],
    period: "Bu hafta sonu",
    unit: "etkinlik",
    hashtags:
      "#diyarbakır #diyarbakıretkinlik #amed #diyarbakırkonser #diyarbakırtiyatro #haftasonu #etkinlik #konser #tiyatro",
  },
  free: {
    title: [{ text: "Bu hafta" }, { text: "Diyarbakır'da" }, { text: "ücretsiz", em: true }, { text: "ne var?" }],
    period: "Bu hafta",
    unit: "ücretsiz etkinlik",
    hashtags: "#diyarbakır #diyarbakıretkinlik #amed #ücretsiz #ücretsizetkinlik #etkinlik #konser #tiyatro #söyleşi",
  },
};

/** An occasion's post covers at most this many days: a longer stretch is a mistyped date. */
const OCCASION_MAX_DAYS = 14;
/** What still reads as a question on the cover. */
const HEADLINE_MAX = 30;
const OCCASION_HASHTAGS_MAX = 5;

export interface Occasion {
  from: string;
  to: string;
  texts: PostTexts;
}

/**
 * A post for a named stretch of days — a holiday week, a festival — asked
 * for by hand: its first and last day, and the words its question opens
 * with ("Yılbaşı haftasında", for "Yılbaşı haftasında Diyarbakır'da ne
 * var?"). Its own hashtags, if any, take the place of the weekend's.
 *
 * Days already past are left out, as the weekend post leaves them out.
 * Throws, saying what to change, when the request cannot be drawn.
 */
export function parseOccasion(
  asked: { from?: string; to?: string; headline?: string; hashtags?: string },
  today: string,
): Occasion {
  const from = parseDayParam(asked.from?.trim());
  const to = parseDayParam(asked.to?.trim());
  if (!from || !to) {
    throw new Error(
      `An occasion needs its first and last day as YYYY-MM-DD: got "${asked.from ?? ""}" and "${asked.to ?? ""}"`,
    );
  }
  if (to < from) throw new Error(`The last day (${to}) is before the first (${from})`);
  if (to < today) throw new Error(`${formatDayRange(from, to)} is over`);
  if (addCalendarDays(from, OCCASION_MAX_DAYS - 1) < to) {
    throw new Error(`An occasion covers at most ${OCCASION_MAX_DAYS} days: ${from} to ${to} is more`);
  }

  const headline = (asked.headline ?? "").trim().replace(/\s+/g, " ");
  if (!headline || headline.length > HEADLINE_MAX) {
    throw new Error(
      `An occasion needs a headline of at most ${HEADLINE_MAX} characters, the words its question opens with: got "${headline}"`,
    );
  }

  const hashtags = [
    ...new Set(
      (asked.hashtags ?? "")
        .split(/[\s,]+/)
        .filter(Boolean)
        .map((tag) => tag.replace(/^#/, "").toLocaleLowerCase("tr-TR")),
    ),
  ];
  const odd = hashtags.find((tag) => !/^[\p{L}\p{N}_]+$/u.test(tag));
  if (odd !== undefined) throw new Error(`"#${odd}" is not a hashtag: one word of letters and digits`);
  if (hashtags.length > OCCASION_HASHTAGS_MAX) {
    throw new Error(`An occasion takes at most ${OCCASION_HASHTAGS_MAX} hashtags of its own: got ${hashtags.length}`);
  }

  return {
    from: from < today ? today : from,
    to,
    texts: {
      title: [{ text: headline }, { text: "Diyarbakır'da", em: true }, { text: "ne var?" }],
      period: headline,
      unit: "etkinlik",
      hashtags: [
        "#diyarbakır #diyarbakıretkinlik #amed #diyarbakırkonser #diyarbakırtiyatro",
        ...hashtags.map((tag) => `#${tag}`),
        "#etkinlik #konser #tiyatro",
      ].join(" "),
    },
  };
}

export interface WeekendPost {
  kind: PostKind;
  /** Its kind's words (POST_TEXTS), or an occasion's own. */
  texts: PostTexts;
  /** "12 – 13 Aralık" */
  range: string;
  days: PostDay[];
  total: number;
}

/**
 * One line per show per day, soonest first — the same grouping as the
 * site's weekend page, so a play with a matinee and an evening show is one
 * line (giving both hours) rather than two. A "free" post keeps only the
 * events whose price says so; an unknown price is not free.
 */
const timed = (event: PostEvent) => ({ start_at: event.start_at, end_at: event.end_at ?? null });

export function buildWeekendPost(
  events: PostEvent[],
  from: string,
  to: string,
  kind: PostKind = "weekend",
  texts: PostTexts = POST_TEXTS[kind],
): WeekendPost {
  const groups = groupSessions(kind === "free" ? events.filter((event) => isFreePrice(event.price)) : events);
  const days: PostDay[] = [];
  for (let key = from; key <= to; key = addCalendarDays(key, 1)) {
    const lines = groups
      .flatMap((group) => {
        // An event without an hour is on each of its days and has no hour
        // to print: its line gives the title alone.
        const onDay = group.sessions
          .filter((s) => isOnDay(timed(s), key))
          .sort((a, b) => a.start_at.localeCompare(b.start_at));
        if (onDay.length === 0) return [];
        const hours = onDay.flatMap((s) => formatEventHour(timed(s)) ?? []);
        return [{ session: onDay[0], hours: [...new Set(hours)] }];
      })
      .sort((a, b) => a.session.start_at.localeCompare(b.session.start_at));
    if (lines.length === 0) continue;
    days.push({
      key,
      label: formatDayLong(key),
      items: lines.map(({ session, hours }) => ({
        image: session.image_url,
        match: !session.image_url && (session.source_url?.startsWith(TFF_MATCH_URL_PREFIX) ?? false),
        time: hours.join(" · "),
        title: splitEventTitle(session.title).title,
        venue: session.venue ? venueDisplayName(session.venue.name) : null,
        price: formatEventPrice(session.price),
        free: isFreePrice(session.price),
      })),
    });
  }
  return {
    kind,
    texts,
    range: formatDayRange(from, to),
    days,
    total: days.reduce((sum, day) => sum + day.items.length, 0),
  };
}

/** Every poster the post shows, once each, in the order the events are shown. */
export function posterUrls(post: WeekendPost): string[] {
  return [...new Set(post.days.flatMap((day) => day.items.flatMap((item) => (item.image ? [item.image] : []))))];
}

/**
 * The post with each poster's address replaced by the picture fetched from
 * it (scripts/social/posters.ts). An event whose poster did not come is
 * drawn as one that never had a poster; nothing else about it changes.
 */
export function withPosters(post: WeekendPost, pictures: ReadonlyMap<string, string>): WeekendPost {
  return {
    ...post,
    days: post.days.map((day) => ({
      ...day,
      items: day.items.map((item) => (item.image ? { ...item, image: pictures.get(item.image) ?? null } : item)),
    })),
  };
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

/** The caption: the same list as text, then where the rest is. Kept under Instagram's limit. */
export function buildCaption(post: WeekendPost): string {
  const { texts } = post;
  const head = `${texts.title.map((line) => line.text).join(" ")} (${post.range})`;
  const accounts = venueAccounts(post);
  const mentions = accounts.length > 0 ? `\n\nEtiketler: ${accounts.map((account) => `@${account}`).join(" ")}` : "";
  const tail = `Saatler, fiyatlar ve bilet bağlantıları: ${SITE_HOST} (link profilde)${mentions}\n\n${texts.hashtags}`;

  const lines: string[] = [];
  let listed = 0;
  let budget = CAPTION_LIMIT - head.length - tail.length - 80;
  outer: for (const day of post.days) {
    const heading = `\n${day.label}`;
    if (budget < heading.length + 40) break;
    lines.push(heading);
    budget -= heading.length + 1;
    for (const item of day.items) {
      const line = `• ${item.time ? `${item.time} ` : ""}${item.title}${item.venue ? ` — ${item.venue}` : ""}`;
      if (budget < line.length + 1) break outer;
      lines.push(line);
      budget -= line.length + 1;
      listed++;
    }
  }
  const more = post.total > listed ? `\n… ve ${post.total - listed} etkinlik daha.` : "";
  return `${head}\n${lines.join("\n")}${more}\n\n${tail}`;
}
