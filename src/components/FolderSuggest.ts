import {
  AbstractInputSuggest,
  type TFolder,
  prepareFuzzySearch,
} from "obsidian";

export class FolderSuggest extends AbstractInputSuggest<TFolder> {
  getSuggestions(query: string): TFolder[] {
    const folders = (this.app.vault?.getAllFolders?.() ?? []).filter(
      (folder) => !folder.isRoot(),
    );
    const trimmed = query.trim();
    if (!trimmed) {
      return [...folders].sort((a, b) => a.path.localeCompare(b.path));
    }
    const search = prepareFuzzySearch(trimmed);
    return folders
      .map((folder) => ({
        folder,
        score: search(folder.path)?.score ?? -Infinity,
      }))
      .filter(({ score }) => score > -Infinity)
      .sort(
        (a, b) =>
          b.score - a.score || a.folder.path.localeCompare(b.folder.path),
      )
      .map(({ folder }) => folder);
  }

  renderSuggestion(folder: TFolder, el: HTMLElement): void {
    el.setText(folder.path);
  }
}
