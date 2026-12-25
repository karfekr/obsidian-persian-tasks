import { type App, TFile, TFolder } from "obsidian";
import { INDEX_DEBOUNCE_MS } from "../constants";
import type { Profile, TaskRowData, TasksApiCapabilities } from "../types";
import { compilesSegmentRegex, ownedByProfile } from "./journalService";
import { resolveTaskProvider } from "./taskProvider";
import { capabilitiesFingerprint } from "./tasksBridge";

export type IndexListener = () => void;

export class TaskIndex {
  rows = new Map<string, TaskRowData[]>();
  pending = new Map<string, symbol>();
  errors = new Set<string>();
  profile?: Profile;

  private listeners = new Set<IndexListener>();
  private timer?: number;

  constructor(
    public app: App,
    private onChange?: IndexListener,
    private beforeWrite?: () => void,
  ) {}

  subscribe(listener: IndexListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    this.onChange?.();
    for (const listener of this.listeners) listener();
  }

  scheduleNotify(): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = undefined;
      this.emit();
    }, INDEX_DEBOUNCE_MS);
  }

  getTasksCapabilities(): TasksApiCapabilities {
    return resolveTaskProvider(this.app).capabilities;
  }

  getAllRows(): TaskRowData[] {
    return Array.from(this.rows.values()).flat();
  }

  refresh(): void {
    this.reset(this.profile);
  }

  reset(profile?: Profile): void {
    this.rows.clear();
    this.pending.clear();
    this.errors.clear();
    this.profile = profile;
    window.clearTimeout(this.timer);
    this.timer = undefined;
    if (!profile) {
      this.emit();
      return;
    }
    // Descend only through exact folder segments accepted by the shared engine.
    let parents = [this.app.vault.getRoot()];
    for (const segment of profile.folder.split("/")) {
      const regex = compilesSegmentRegex(segment);
      parents = parents.flatMap((parent) =>
        parent.children.filter(
          (child): child is TFolder =>
            child instanceof TFolder && regex.test(child.name),
        ),
      );
    }
    for (const parent of parents) {
      for (const child of parent.children) {
        if (child instanceof TFile) void this.update(child);
      }
    }
    this.emit();
  }

  drop(path: string): void {
    this.pending.delete(path);
    this.errors.delete(path);
    this.rows.delete(path);
    this.scheduleNotify();
  }

  async update(file: TFile): Promise<void> {
    const profile = this.profile;
    const path = file.path;
    const noteDay = profile && ownedByProfile(profile, path);
    if (!profile || !noteDay) return;

    const token = Symbol();
    this.pending.set(path, token);
    try {
      const provider = resolveTaskProvider(this.app);
      const items = this.app.metadataCache.getFileCache(file)?.listItems ?? [];
      const hasTasks = items.some((item) => item.task !== undefined);
      const snapshot = hasTasks ? await this.app.vault.read(file) : "";
      if (this.pending.get(path) !== token || file.path !== path) return;
      const tasks = hasTasks
        ? provider.parseTasks(snapshot, items, noteDay, path)
        : [];
      const nextRows: TaskRowData[] = tasks.map((task) => ({
        ...task,
        profile,
        path,
        file,
        snapshot,
      }));
      this.rows.set(path, nextRows);
      this.errors.delete(path);
    } catch {
      if (this.pending.get(path) === token) {
        this.rows.delete(path);
        this.errors.add(path);
      }
    } finally {
      if (this.pending.get(path) === token) {
        this.pending.delete(path);
        this.scheduleNotify();
      }
    }
  }

  guard(profile: Profile, path: string, file: TFile | null): void {
    this.beforeWrite?.();
    if (
      profile !== this.profile ||
      !ownedByProfile(profile, path) ||
      this.app.vault.getAbstractFileByPath(path) !== file ||
      (file && file.path !== path)
    ) {
      throw Error("Conflict");
    }
  }

  async toggle(row: TaskRowData): Promise<void> {
    const { file, path, profile } = row;
    this.guard(profile, path, file);
    const provider = resolveTaskProvider(this.app);
    const startFingerprint = capabilitiesFingerprint(provider.capabilities);
    const fileTasks = this.rows.get(path) ?? [row];
    await this.app.vault.process(file, (source) => {
      this.guard(profile, path, file);
      const currentProvider = resolveTaskProvider(this.app);
      if (
        capabilitiesFingerprint(currentProvider.capabilities) !==
        startFingerprint
      ) {
        throw Error("Conflict");
      }
      return currentProvider.applyToggle(
        source,
        row.snapshot,
        row,
        fileTasks,
        path,
      );
    });
    await this.update(file);
  }

  destroy(): void {
    window.clearTimeout(this.timer);
    this.timer = undefined;
    this.pending.clear();
    this.errors.clear();
    this.rows.clear();
    this.listeners.clear();
    this.profile = undefined;
  }
}
