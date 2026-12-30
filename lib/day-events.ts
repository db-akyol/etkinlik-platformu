/**
 * Events known by their days, with no hour.
 *
 * The university announces a symposium as "29-30 Nisan 2027": two days and
 * no hour. `events.start_at` cannot be empty, and a made-up hour would be
 * read as a real one. Such an event is stored from 00:00 of its first day to
 * 23:59 of its last, Istanbul time, and that pair is what marks it: nothing
 * with an hour of its own starts at midnight and ends a minute before the
 * next one. No column says it, so an event typed in by hand with those two
 * times is one as well.
 *
 * Everything that prints an hour or asks which day an event is on goes
 * through here: the hour of such an event is not "00:00", and it is on each
 * of its days, not only the first.
 *
 * No imports from lib/format-event.ts, which uses this file.
 */
import { istanbulLocalToUtcIso } from "./istanbul-time";

type Timed = { start_at: string; end_at: string | null };

/** Turkey has been at UTC+3 all year since 2016 (see lib/istanbul-time.ts). */
const ISTANBUL_OFFSET_MS = 3 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** An instant's Istanbul wall clock, as "YYYY-MM-DDTHH:MM:SS". */
function istanbulWallClock(iso: string): string {
  return new Date(Date.parse(iso) + ISTANBUL_OFFSET_MS).toISOString().slice(0, 19);
}

/** The stored start and end of an event known only by its days ("YYYY-MM-DD", Istanbul). */
export function dayEventTimes(firstDay: string, lastDay: string = firstDay): { start_at: string; end_at: string } {
  return {
    start_at: istanbulLocalToUtcIso(`${firstDay}T00:00`),
    end_at: istanbulLocalToUtcIso(`${lastDay < firstDay ? firstDay : lastDay}T23:59`),
  };
}

/** The first and last day of an event stored without an hour; null for an event with one. */
export function dayEventDays(event: Timed): { from: string; to: string } | null {
  if (!event.end_at) return null;
  const start = istanbulWallClock(event.start_at);
  const end = istanbulWallClock(event.end_at);
  if (!start.endsWith("T00:00:00") || !end.endsWith("T23:59:00") || end < start) return null;
  return { from: start.slice(0, 10), to: end.slice(0, 10) };
}

/** Every Istanbul day an event is on: the day it starts, or each day of one without an hour. */
export function eventDayKeys(event: Timed): string[] {
  const days = dayEventDays(event);
  if (!days) return [istanbulWallClock(event.start_at).slice(0, 10)];

  const keys: string[] = [];
  const last = Date.parse(`${days.to}T12:00:00Z`);
  for (let at = Date.parse(`${days.from}T12:00:00Z`); at <= last; at += DAY_MS) {
    keys.push(new Date(at).toISOString().slice(0, 10));
  }
  return keys;
}

/** Whether an event is on `dayKey` ("YYYY-MM-DD", Istanbul). */
export function isOnDay(event: Timed, dayKey: string): boolean {
  const days = dayEventDays(event);
  return days ? days.from <= dayKey && dayKey <= days.to : istanbulWallClock(event.start_at).slice(0, 10) === dayKey;
}

/**
 * The day the all-days listing files an event under: the day it starts, or
 * today for an event without an hour that began earlier and is still on.
 */
export function listingDayKey(event: Timed, todayKey: string): string {
  const days = dayEventDays(event);
  if (days && days.from < todayKey && todayKey <= days.to) return todayKey;
  return istanbulWallClock(event.start_at).slice(0, 10);
}

/**
 * Whether the listing still has an event as of `floor` (midnight Istanbul
 * today, from getUpcomingFloor): it starts today or later, or it has no hour
 * and its last day has not passed. An end time alone does not count: a night
 * that ran past midnight was yesterday's.
 */
export function isStillUpcoming(event: Timed, floor: string): boolean {
  const floorMs = Date.parse(floor);
  if (Date.parse(event.start_at) >= floorMs) return true;
  return dayEventDays(event) !== null && Date.parse(event.end_at!) >= floorMs;
}
