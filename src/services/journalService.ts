import {
  CalendarDate,
  GregorianCalendar,
  PersianCalendar,
  getDayOfWeek,
  parseDate,
  toCalendar,
} from "@internationalized/date";
import { compile, format, parse, validate } from "persian-date-engine";
import { DEFAULT_WEEK_CALCULATION } from "../constants";
import type { Profile } from "../types";

const persian = new PersianCalendar();
const western = new GregorianCalendar();

export function filenamePattern(profile: Profile): string {
  return profile.format ?? (profile.fa ? "jYYYY-jMM-jDD" : "YYYY-MM-DD");
}

function saturdayOffset(day: CalendarDate): number {
  return getDayOfWeek(day, "en-US", "sat");
}

function weekNumber(
  day: CalendarDate,
  mode = DEFAULT_WEEK_CALCULATION,
): number {
  const anchor = mode.startsWith("gregorian") ? day : toCalendar(day, persian);
  const fromStart = mode.endsWith("week-start");
  function firstWeek(year: number): CalendarDate {
    const first = new CalendarDate(anchor.calendar, year, 1, 1);
    const offset = saturdayOffset(first);
    return first.add({ days: fromStart ? (7 - offset) % 7 : -offset });
  }
  let start = firstWeek(anchor.year);
  if (fromStart && day.compare(start) < 0) start = firstWeek(anchor.year - 1);
  if (!fromStart && day.compare(firstWeek(anchor.year + 1)) >= 0) return 1;
  return Math.floor(day.compare(start) / 7) + 1;
}

function buildContext(iso: string, profile: Profile) {
  const day = parseDate(iso);
  const j = toCalendar(day, persian);
  return {
    gy: day.year,
    gm: day.month,
    gd: day.day,
    jy: j.year,
    jm: j.month,
    jd: j.day,
    season: Math.ceil(j.month / 3),
    quarter: Math.ceil(day.month / 3),
    dow: saturdayOffset(day) + 1,
    week: weekNumber(day, profile.weekCalculation),
  };
}

export function pathFor(profile: Profile, iso: string): string {
  const parts = buildContext(iso, profile);
  const folder = format(profile.folder, parts, { mode: "bracketed" });
  const name = format(filenamePattern(profile), parts);
  return `${folder}/${name}.md`;
}

// YY and jYY need a century when no full year is supplied; match modern journals.
function resolveDate(
  year: number | undefined,
  month: number | undefined,
  day: number | undefined,
  jalaliCalendar: boolean,
  shortYear: boolean,
): string | undefined {
  if (year === undefined || !month || !day) return undefined;
  let fullYear = year;
  if (shortYear) {
    fullYear += jalaliCalendar
      ? fullYear < 50
        ? 1400
        : 1300
      : fullYear < 50
        ? 2000
        : 1900;
  }
  if (fullYear < 1 || fullYear > 9999) return undefined;
  const result = new CalendarDate(
    jalaliCalendar ? persian : western,
    fullYear,
    month,
    day,
  );
  if (
    result.year !== fullYear ||
    result.month !== month ||
    result.day !== day
  ) {
    return undefined;
  }
  const iso = toCalendar(result, western).toString();
  return iso.length === 10 ? iso : undefined;
}

export function ownedByProfile(
  profile: Profile,
  path: string,
): string | undefined {
  const slash = path.lastIndexOf("/");
  if (slash < 1 || !path.endsWith(".md")) return undefined;
  const folder = parse(profile.folder, path.slice(0, slash), {
    mode: "bracketed",
  });
  if (!folder) return undefined;
  const pattern = filenamePattern(profile);
  const file = parse(pattern, path.slice(slash + 1, -3));
  if (!file) return undefined;
  const segments = [
    ...compile(profile.folder, { mode: "bracketed" }).segments,
    ...compile(pattern).segments,
  ];
  const has = (name: string) =>
    segments.some((s) => s.type === "token" && s.token.token === name);
  const fields = { ...folder, ...file };
  if (has("jYYYY") && folder.jy !== undefined && folder.jy >= 100) {
    fields.jy = folder.jy;
  }
  if (has("YYYY") && folder.gy !== undefined && folder.gy >= 100) {
    fields.gy = folder.gy;
  }
  const iso =
    resolveDate(fields.jy, fields.jm, fields.jd, true, !has("jYYYY")) ??
    resolveDate(fields.gy, fields.gm, fields.gd, false, !has("YYYY"));
  // Reject inconsistent folder, weekday, week, cross-calendar, or repeated fields.
  if (iso && pathFor(profile, iso) === path) return iso;
  return undefined;
}

export function isSafeSegment(segment: string): boolean {
  return (
    !!segment &&
    !segment.startsWith(".") &&
    !Array.from(segment).some((ch) => ch.charCodeAt(0) < 32) &&
    !/[\\:*?"<>|]/.test(segment) &&
    !segment.replace(/\[[^[\]]+\]/g, "").match(/[[\]]/)
  );
}

const TIME_TOKENS = new Set([
  "HH",
  "H",
  "hh",
  "h",
  "mm",
  "m",
  "ss",
  "s",
  "A",
  "a",
]);

function usesUnsupportedToken(
  pattern: string,
  mode: "standard" | "bracketed",
): boolean {
  return compile(pattern, { mode }).segments.some(
    (s) => s.type === "token" && TIME_TOKENS.has(s.token.token),
  );
}

export function isValidJournal(profile: Profile, day: string): boolean {
  const formatStr = filenamePattern(profile);
  if (
    !profile.folder.split("/").every(isSafeSegment) ||
    !isSafeSegment(formatStr) ||
    formatStr.includes("/") ||
    formatStr.endsWith(".md")
  ) {
    return false;
  }
  if (
    !validate(profile.folder, { mode: "bracketed" }).valid ||
    !validate(formatStr).valid
  ) {
    return false;
  }
  if (
    usesUnsupportedToken(profile.folder, "bracketed") ||
    usesUnsupportedToken(formatStr, "standard")
  ) {
    return false;
  }
  try {
    const path = pathFor(profile, day);
    return (
      path
        .split("/")
        .every(
          (part) => part && !part.startsWith(".") && part.trim() === part,
        ) && ownedByProfile(profile, path) === day
    );
  } catch {
    return false;
  }
}

export function compilesSegmentRegex(segment: string): RegExp {
  return compile(segment, { mode: "bracketed" }).regex;
}
