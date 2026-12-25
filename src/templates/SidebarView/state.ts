import type { SidebarViewState } from "../../types";
import { parseLocalDate } from "../../utils/date";

export function createDefaultSidebarState(): SidebarViewState {
  return {
    selected: "",
    search: "",
    searchOpen: false,
    collapsed: [],
    collapsedTasks: [],
  };
}

export function normalizeSidebarState(raw: unknown): SidebarViewState {
  const base = createDefaultSidebarState();
  if (!raw || typeof raw !== "object") return base;
  const value = raw as Partial<SidebarViewState>;
  const selected =
    typeof value.selected === "string" && parseLocalDate(value.selected, false)
      ? value.selected
      : "";
  const search = typeof value.search === "string" ? value.search : "";
  const collapsed = Array.isArray(value.collapsed)
    ? value.collapsed.filter((item): item is string => typeof item === "string")
    : [];
  const collapsedTasks = Array.isArray(value.collapsedTasks)
    ? value.collapsedTasks.filter(
        (item): item is string => typeof item === "string",
      )
    : [];
  return {
    selected,
    search,
    searchOpen: Boolean(value.searchOpen || search),
    collapsed,
    collapsedTasks,
  };
}
