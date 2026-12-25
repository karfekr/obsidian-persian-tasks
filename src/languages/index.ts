import type { Direction, Locale } from "../types";
import en from "./local/en.json";
import fa from "./local/fa.json";

const translations = { en, fa } as const;

let currentLocale: Locale = "en";
const listeners = new Set<() => void>();

function resolvePath(source: Record<string, unknown>, key: string): unknown {
  let current: unknown = source;
  for (const part of key.split(".")) {
    if (current && typeof current === "object" && part in current) {
      current = (current as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return current;
}

export function setLocale(locale: Locale): void {
  if (currentLocale === locale) return;
  currentLocale = locale;
  for (const listener of listeners) listener();
}

export function getLocale(): Locale {
  return currentLocale;
}

export function getDirection(locale: Locale = currentLocale): Direction {
  return locale === "fa" ? "rtl" : "ltr";
}

export function onLocaleChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function t(
  key: string,
  params?: Record<string, string | number>,
  locale: Locale = currentLocale,
): string {
  const raw =
    resolvePath(translations[locale], key) ??
    resolvePath(translations.en, key) ??
    key;
  const text = typeof raw === "string" ? raw : key;
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (_, token: string) =>
    token in params ? String(params[token]) : `{${token}}`,
  );
}
