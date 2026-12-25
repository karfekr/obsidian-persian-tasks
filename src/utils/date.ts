import {
  CalendarDate,
  GregorianCalendar,
  PersianCalendar,
  getDayOfWeek,
  parseDate,
  toCalendar,
  today,
} from "@internationalized/date";
import { JALALI_MONTHS, WEEKDAYS } from "persian-date-engine";
import type { Locale } from "../types";

const persian = new PersianCalendar();
const western = new GregorianCalendar();

const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";
const ARABIC_INDIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

export function now(): string {
  return today("Asia/Tehran").toString();
}

export function jalali(day: string): string {
  const d = toCalendar(parseDate(day), persian);
  return [d.year, d.month, d.day]
    .map((n, i) => String(n).padStart(i ? 2 : 4, "0"))
    .join("-");
}

/**
 * Formats an ISO Gregorian date as a Solar Hijri (Jalali) header label.
 * Uses Persian digits in the Persian UI and ASCII digits in the English UI,
 * independent of the active profile's filename format or calendar system.
 * Example (fa): "جمعه، ۴ دی ۱۴۰۵"
 * Example (en): "Friday, 4 Dey 1405"
 */
export function formatJalaliHeader(iso: string, locale: Locale): string {
  const day = parseDate(iso);
  const j = toCalendar(day, persian);
  const dow = getDayOfWeek(day, "en-US", "sat") + 1;
  const weekday = WEEKDAYS[locale][dow] ?? "";
  const month = JALALI_MONTHS[locale][j.month] ?? "";
  const separator = locale === "fa" ? "، " : ", ";
  const formatted = `${weekday}${separator}${j.day} ${month} ${j.year}`;
  return formatDigits(formatted, locale === "fa");
}

export function parseLocalDate(value: string, fa = true): string | undefined {
  if (!/^\d{4}-\d\d-\d\d$/.test(value)) return undefined;
  const [y, m, d] = value.split("-").map(Number);
  const iso = toCalendar(
    new CalendarDate(fa ? persian : western, y, m, d),
    western,
  ).toString();
  return iso.length === 10 && (fa ? jalali(iso) : iso) === value
    ? iso
    : undefined;
}

export function formatDigits(value: string | number, fa: boolean): string {
  const text = String(value);
  return fa ? text.replace(/\d/g, (c) => PERSIAN_DIGITS[Number(c)]) : text;
}

export function toAsciiDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (c) => String(PERSIAN_DIGITS.indexOf(c)))
    .replace(/[٠-٩]/g, (c) => String(ARABIC_INDIC_DIGITS.indexOf(c)));
}

/**
 * Normalizes Persian and English text for plain substring task search.
 */
export function normalizeSearchText(value: string): string {
  return toAsciiDigits(value)
    .replace(/ي|ى/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/ة/g, "ه")
    .replace(/أ|إ|ٱ/g, "ا")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ی")
    .replace(/[\u0640\u064B-\u065F\u0670]/g, "")
    .replace(/\u200C/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

export function shiftDay(day: string, days: number): string {
  return parseDate(day).add({ days }).toString();
}
