import type { TFile } from "obsidian";

export type Locale = "fa" | "en";
export type Direction = "rtl" | "ltr";

export type Profile = {
  name: string;
  folder: string;
  /** Retained for pre-pattern profiles persisted before v1 pattern support. */
  fa: boolean;
  format?: string;
  weekCalculation?: string;
};

export type CalendarProfile = Profile & { id: string };

export type CalendarProfileResult = {
  profiles: CalendarProfile[];
  active: number;
};

export type PluginConfig = {
  profiles: Profile[];
  active: number;
  fa: boolean;
  followCalendar?: boolean;
};

export type TaskPriority = "highest" | "high" | "medium" | "low" | "lowest";

export type TaskStatusType =
  | "TODO"
  | "DONE"
  | "IN_PROGRESS"
  | "ON_HOLD"
  | "CANCELLED"
  | "NON_TASK"
  | "EMPTY";

export type TaskStatusInfo = {
  symbol: string;
  name: string;
  type: TaskStatusType;
  nextStatusSymbol: string;
};

export type TaskDates = {
  created?: string;
  start?: string;
  scheduled?: string;
  due?: string;
  done?: string;
  cancelled?: string;
};

export type TaskMetadata = {
  status?: TaskStatusInfo;
  dates?: TaskDates;
  scheduledDateIsInferred?: boolean;
  recurrenceRule?: string;
  onCompletion?: string;
  id?: string;
  dependsOn?: string[];
};

export type TasksApiCapabilities = {
  installed: boolean;
  compatible: boolean;
  version?: string;
  canQueryTasks: boolean;
  canToggleTask: boolean;
};

export type Task = {
  line: number;
  note: string;
  /** Exact Markdown text after checkbox marker (preserved verbatim for safe writes). */
  body: string;
  /** Task text with recognized priority emoji removed so priority indicator never doubles up. */
  displayBody: string;
  priority?: TaskPriority;
  description?: string;
  parentLine?: number;
  offset: number;
  done: boolean;
  tags: string[];
  /** Checkbox character inside `[ ]` (e.g. " ", "x", "/", "-"). */
  statusSymbol?: string;
  /** Delegated status metadata when Obsidian Tasks integration is active. */
  status?: TaskStatusInfo;
  /** Delegated task dates/recurrence/link metadata when Obsidian Tasks integration is active. */
  tasksMeta?: TaskMetadata;
  /** Provider that interpreted this task entry. */
  provider?: "native" | "obsidian-tasks";
};

export type TaskRowData = Task & {
  file: TFile;
  path: string;
  snapshot: string;
  profile: Profile;
};

export type TaskTreeNode = {
  task: TaskRowData;
  depth: number;
  /** True when retained solely to preserve ancestor context for a matching descendant. */
  isContext: boolean;
  children: TaskTreeNode[];
};

export type SidebarViewState = {
  selected: string;
  search: string;
  searchOpen: boolean;
  collapsed: string[];
  collapsedTasks: string[];
};

export type SocialLink = {
  href: string;
  title: string;
  icon: string;
};
