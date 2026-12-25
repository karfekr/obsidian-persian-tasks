import { CALENDAR_PLUGIN_ID } from "../constants";
import type { CalendarProfileResult } from "../types";
import { isValidJournal } from "./journalService";

type CalendarSnapshot = {
  dailyNoteFormat: string;
  weekCalculation: string;
  activeProfile: { id: string };
  profiles: { id: string; name: string; notes: { dailyNotesPath: string } }[];
};

type CalendarHost = {
  plugins?: {
    getPlugin?(id: string): {
      api?: { getNoteSettings?(): CalendarSnapshot };
    } | null;
  };
};

export function readCalendarProfiles(
  app: unknown,
  day: string,
): CalendarProfileResult | undefined {
  try {
    const data = (app as CalendarHost)?.plugins
      ?.getPlugin?.(CALENDAR_PLUGIN_ID)
      ?.api?.getNoteSettings?.();
    if (!data) return undefined;
    const profiles = data.profiles.map(({ id, name, notes }) => ({
      id,
      name,
      folder: notes.dailyNotesPath,
      format: data.dailyNoteFormat,
      weekCalculation: data.weekCalculation,
      fa: false,
    }));
    const active = profiles.findIndex((p) => p.id === data.activeProfile.id);
    if (
      active < 0 ||
      !profiles.every(
        (p) => typeof p.format === "string" && isValidJournal(p, day),
      )
    ) {
      return undefined;
    }
    return { profiles, active };
  } catch {
    // Older or incompatible Calendar versions leave local settings in effect.
    return undefined;
  }
}
