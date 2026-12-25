import { createDefaultConfig } from "../constants";
import type { PluginConfig } from "../types";

export function normalizeConfig(raw: unknown): PluginConfig {
  const defaults = createDefaultConfig();
  if (!raw || typeof raw !== "object") return defaults;
  const data = raw as Partial<PluginConfig>;
  return {
    profiles: Array.isArray(data.profiles) ? data.profiles : [],
    active:
      typeof data.active === "number" && Number.isInteger(data.active)
        ? Math.max(0, data.active)
        : 0,
    fa: typeof data.fa === "boolean" ? data.fa : defaults.fa,
    ...(typeof data.followCalendar === "boolean"
      ? { followCalendar: data.followCalendar }
      : {}),
  };
}

export class SettingsStore {
  private pending?: Promise<void>;

  constructor(
    private readonly persist: (snapshot: PluginConfig) => Promise<void>,
  ) {}

  save(config: PluginConfig): Promise<void> {
    const snapshot = JSON.parse(JSON.stringify(config)) as PluginConfig;
    const task = this.pending
      ? this.pending.then(() => this.persist(snapshot))
      : this.persist(snapshot);
    const clear = () => {
      if (this.pending === queued) this.pending = undefined;
    };
    const queued = task.then(clear, clear);
    this.pending = queued;
    return task;
  }
}
