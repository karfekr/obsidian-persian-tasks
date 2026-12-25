import { type App, MarkdownView, Notice, TFile, TFolder } from "obsidian";
import { t } from "../languages";
import type { Profile } from "../types";
import { ownedByProfile, pathFor } from "./journalService";

async function openFileInLeaf(
  app: App,
  file: TFile,
  line?: number,
  newTab = false,
): Promise<void> {
  if (newTab) {
    const leaf = app.workspace.getLeaf("tab");
    await leaf.openFile(
      file,
      line !== undefined
        ? { active: true, eState: { line } }
        : { active: true },
    );
    app.workspace.setActiveLeaf?.(leaf, { focus: true });
    return;
  }

  const existingLeaf = app.workspace
    .getLeavesOfType?.("markdown")
    ?.find(
      (leaf) => leaf.view instanceof MarkdownView && leaf.view.file === file,
    );
  if (existingLeaf && line === undefined) {
    app.workspace.setActiveLeaf?.(existingLeaf, { focus: true });
    return;
  }

  const leaf =
    existingLeaf ??
    app.workspace.getActiveViewOfType?.(MarkdownView)?.leaf ??
    app.workspace.getMostRecentLeaf?.() ??
    app.workspace.getLeaf(false);

  if (leaf) {
    await leaf.openFile(
      file,
      line !== undefined
        ? { active: true, eState: { line } }
        : { active: true },
    );
    app.workspace.setActiveLeaf?.(leaf, { focus: true });
  }
}

async function ensureParentFolders(
  app: App,
  filePath: string,
): Promise<boolean> {
  const slash = filePath.lastIndexOf("/");
  if (slash <= 0) return true;
  const folderPath = filePath.slice(0, slash);
  let current = "";
  for (const segment of folderPath.split("/")) {
    current = current ? `${current}/${segment}` : segment;
    const existing = app.vault.getAbstractFileByPath(current);
    if (existing instanceof TFolder) continue;
    if (existing instanceof TFile) {
      new Notice(t("notice.folderConflict"));
      return false;
    }
    try {
      await app.vault.createFolder(current);
    } catch (error) {
      if (!(app.vault.getAbstractFileByPath(current) instanceof TFolder)) {
        throw error;
      }
    }
  }
  return true;
}

export async function openDailyNoteForProfile(
  app: App,
  profile: Profile,
  day: string,
  opts: {
    isStillCurrent: () => boolean;
    confirmCreate: (filePath: string) => Promise<boolean>;
  },
): Promise<void> {
  const filePath = pathFor(profile, day);
  if (ownedByProfile(profile, filePath) !== day) {
    new Notice(t("notice.conflict"));
    return;
  }

  const existing = app.vault.getAbstractFileByPath(filePath);
  if (existing instanceof TFile) {
    if (existing.path !== filePath) {
      new Notice(t("notice.conflict"));
      return;
    }
    await openFileInLeaf(app, existing);
    return;
  }

  if (existing instanceof TFolder) {
    new Notice(t("notice.folderConflict"));
    return;
  }

  const confirmed = await opts.confirmCreate(filePath);
  if (!confirmed || !opts.isStillCurrent()) return;

  try {
    if (!(await ensureParentFolders(app, filePath))) return;
  } catch {
    new Notice(t("notice.createFailed"));
    return;
  }

  if (!opts.isStillCurrent() || ownedByProfile(profile, filePath) !== day) {
    return;
  }

  let created: TFile;
  try {
    created = await app.vault.create(filePath, "");
  } catch {
    const retry = app.vault.getAbstractFileByPath(filePath);
    if (retry instanceof TFile && retry.path === filePath) {
      await openFileInLeaf(app, retry);
      return;
    }
    new Notice(t("notice.createFailed"));
    return;
  }

  if (opts.isStillCurrent()) {
    await openFileInLeaf(app, created);
  }
}
