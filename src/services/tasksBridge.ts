import {
  MIN_TASKS_QUERY_VERSION,
  MIN_TASKS_TOGGLE_VERSION,
  TASKS_PLUGIN_ID,
} from "../constants";
import type {
  TaskDates,
  TaskMetadata,
  TaskPriority,
  TaskStatusInfo,
  TaskStatusType,
  TasksApiCapabilities,
} from "../types";

/**
 * Public ReadOnlyTask shape returned by Obsidian Tasks apiV1.queryTasks()
 * (introduced in Obsidian Tasks 8.7.0).
 * Only documented public fields are declared here.
 */
export type TasksReadOnlyTask = {
  readonly path: string;
  readonly lineNumber: number;
  readonly originalMarkdown: string;
  readonly description: string;
  readonly status?: {
    readonly symbol: string;
    readonly name: string;
    readonly type: string;
    readonly nextStatusSymbol: string;
  };
  readonly created?: unknown;
  readonly start?: unknown;
  readonly scheduled?: unknown;
  readonly due?: unknown;
  readonly done?: unknown;
  readonly cancelled?: unknown;
  readonly scheduledDateIsInferred?: boolean;
  readonly priority?: string;
  readonly recurrenceRule?: string;
  readonly onCompletion?: string;
  readonly id?: string;
  readonly dependsOn?: readonly string[];
  readonly tags?: readonly string[];
};

/**
 * Public TasksApiV1 subset used by Persian Tasks.
 * - executeToggleTaskDoneCommand: available since Obsidian Tasks 7.2.0
 * - queryTasks: available since Obsidian Tasks 8.7.0
 */
export type TasksApiV1 = {
  executeToggleTaskDoneCommand?: (line: string, path: string) => string;
  queryTasks?: (
    querySource: string,
    queryPath?: string,
  ) => readonly TasksReadOnlyTask[];
};

type TasksPluginInstance = {
  manifest?: { version?: unknown };
  apiV1?: TasksApiV1;
};

type TasksHost = {
  plugins?: {
    enabledPlugins?: { has?(id: string): boolean };
    getPlugin?(id: string): TasksPluginInstance | null | undefined;
  };
};

const VALID_STATUS_TYPES = new Set<string>([
  "TODO",
  "DONE",
  "IN_PROGRESS",
  "ON_HOLD",
  "CANCELLED",
  "NON_TASK",
  "EMPTY",
]);

const CHECKBOX_SYMBOL_RE = /^\s*(?:>\s*)*(?:[-+*]|\d+[.)])\s+\[(.)\](?:\s+|$)/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}/;
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)/;

/** Compares core MAJOR.MINOR.PATCH portions of two version strings. */
export function compareVersions(a: string, b: string): number | undefined {
  const ma = a.trim().match(SEMVER_RE);
  const mb = b.trim().match(SEMVER_RE);
  if (!ma || !mb) return undefined;
  for (let i = 1; i <= 3; i++) {
    const diff = Number(ma[i]) - Number(mb[i]);
    if (diff !== 0) return diff;
  }
  return 0;
}

function meetsMinVersion(version: string | undefined, min: string): boolean {
  if (!version) return true;
  const cmp = compareVersions(version, min);
  // If manifest version is unparseable, rely on runtime method check.
  return cmp === undefined || cmp >= 0;
}

export function isValidStatusType(value: unknown): value is TaskStatusType {
  return typeof value === "string" && VALID_STATUS_TYPES.has(value);
}

export function isTerminalStatusType(
  type: TaskStatusType | undefined,
): boolean {
  return type === "DONE" || type === "CANCELLED" || type === "NON_TASK";
}

export function extractCheckboxSymbol(rawLine: string): string | undefined {
  const match = rawLine.match(CHECKBOX_SYMBOL_RE);
  return match ? match[1] : undefined;
}

/**
 * Detects whether Obsidian Tasks is installed, enabled, and exposes
 * compatible public apiV1 methods.
 */
export function detectTasksApi(app: unknown): {
  api?: TasksApiV1;
  capabilities: TasksApiCapabilities;
} {
  const unavailable: TasksApiCapabilities = {
    installed: false,
    compatible: false,
    canQueryTasks: false,
    canToggleTask: false,
  };

  try {
    const plugins = (app as TasksHost | null | undefined)?.plugins;
    if (!plugins || typeof plugins.getPlugin !== "function") {
      return { capabilities: unavailable };
    }

    // If Obsidian exposes enabledPlugins and explicitly excludes Tasks, treat as disabled.
    if (
      plugins.enabledPlugins &&
      typeof plugins.enabledPlugins.has === "function" &&
      !plugins.enabledPlugins.has(TASKS_PLUGIN_ID)
    ) {
      return { capabilities: unavailable };
    }

    const plugin = plugins.getPlugin(TASKS_PLUGIN_ID);
    if (!plugin) {
      return { capabilities: unavailable };
    }

    const version =
      typeof plugin.manifest?.version === "string"
        ? plugin.manifest.version
        : undefined;
    const api = plugin.apiV1;
    if (!api || typeof api !== "object") {
      return {
        capabilities: {
          installed: true,
          compatible: false,
          ...(version ? { version } : {}),
          canQueryTasks: false,
          canToggleTask: false,
        },
      };
    }

    const canToggleTask =
      typeof api.executeToggleTaskDoneCommand === "function" &&
      meetsMinVersion(version, MIN_TASKS_TOGGLE_VERSION);
    const canQueryTasks =
      typeof api.queryTasks === "function" &&
      meetsMinVersion(version, MIN_TASKS_QUERY_VERSION);
    const compatible = canToggleTask || canQueryTasks;

    return {
      ...(compatible ? { api } : {}),
      capabilities: {
        installed: true,
        compatible,
        ...(version ? { version } : {}),
        canQueryTasks,
        canToggleTask,
      },
    };
  } catch {
    return { capabilities: unavailable };
  }
}

export function capabilitiesFingerprint(caps: TasksApiCapabilities): string {
  return `${caps.installed ? 1 : 0}:${caps.compatible ? 1 : 0}:${caps.version ?? ""}:${caps.canQueryTasks ? 1 : 0}:${caps.canToggleTask ? 1 : 0}`;
}

/**
 * Maps Obsidian Tasks ReadOnlyTask.priority values ("0"-"5") to shared TaskPriority.
 * "3" represents Normal/None priority (no outline indicator).
 */
export function mapTasksPriority(
  priority: string | undefined,
): TaskPriority | undefined {
  switch (priority) {
    case "0":
      return "highest";
    case "1":
      return "high";
    case "2":
      return "medium";
    case "4":
      return "low";
    case "5":
      return "lowest";
    default:
      return undefined;
  }
}

/**
 * Safely normalizes a Moment-like object or ISO date string from ReadOnlyTask
 * into a "YYYY-MM-DD" string without importing moment.
 */
export function formatTaskDate(value: unknown): string | undefined {
  if (!value) return undefined;
  if (typeof value === "string") {
    const match = value.match(ISO_DATE_RE);
    return match ? match[0] : undefined;
  }
  if (typeof value === "object") {
    const candidate = value as {
      isValid?: () => boolean;
      format?: (fmt: string) => string;
    };
    if (typeof candidate.format === "function") {
      try {
        if (typeof candidate.isValid === "function" && !candidate.isValid()) {
          return undefined;
        }
        const formatted = candidate.format("YYYY-MM-DD");
        return ISO_DATE_RE.test(formatted) ? formatted : undefined;
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

export function toTaskMetadata(ro: TasksReadOnlyTask): {
  status?: TaskStatusInfo;
  priority?: TaskPriority;
  tags?: string[];
  tasksMeta: TaskMetadata;
} {
  const status: TaskStatusInfo | undefined =
    ro.status &&
    typeof ro.status.symbol === "string" &&
    isValidStatusType(ro.status.type)
      ? {
          symbol: ro.status.symbol,
          name: typeof ro.status.name === "string" ? ro.status.name : "",
          type: ro.status.type,
          nextStatusSymbol:
            typeof ro.status.nextStatusSymbol === "string"
              ? ro.status.nextStatusSymbol
              : ro.status.symbol,
        }
      : undefined;

  const dates: TaskDates = {};
  const created = formatTaskDate(ro.created);
  const start = formatTaskDate(ro.start);
  const scheduled = formatTaskDate(ro.scheduled);
  const due = formatTaskDate(ro.due);
  const done = formatTaskDate(ro.done);
  const cancelled = formatTaskDate(ro.cancelled);
  if (created) dates.created = created;
  if (start) dates.start = start;
  if (scheduled) dates.scheduled = scheduled;
  if (due) dates.due = due;
  if (done) dates.done = done;
  if (cancelled) dates.cancelled = cancelled;

  const tasksMeta: TaskMetadata = {
    ...(status ? { status } : {}),
    ...(Object.keys(dates).length > 0 ? { dates } : {}),
    ...(typeof ro.scheduledDateIsInferred === "boolean"
      ? { scheduledDateIsInferred: ro.scheduledDateIsInferred }
      : {}),
    ...(typeof ro.recurrenceRule === "string" && ro.recurrenceRule.length > 0
      ? { recurrenceRule: ro.recurrenceRule }
      : {}),
    ...(typeof ro.onCompletion === "string" && ro.onCompletion.length > 0
      ? { onCompletion: ro.onCompletion }
      : {}),
    ...(typeof ro.id === "string" && ro.id.length > 0 ? { id: ro.id } : {}),
    ...(Array.isArray(ro.dependsOn) && ro.dependsOn.length > 0
      ? {
          dependsOn: ro.dependsOn.filter(
            (d): d is string => typeof d === "string",
          ),
        }
      : {}),
  };

  const priority = mapTasksPriority(ro.priority);
  const tags = Array.isArray(ro.tags)
    ? ro.tags.filter((tag): tag is string => typeof tag === "string")
    : undefined;

  return {
    ...(status ? { status } : {}),
    ...(priority ? { priority } : {}),
    ...(tags ? { tags } : {}),
    tasksMeta,
  };
}

/**
 * Queries Obsidian Tasks synchronously for a single vault file path while
 * bypassing the user's Global Query (`ignore global query`).
 * Results are strictly filtered by exact `path` equality to avoid substring collisions.
 *
 * NOTE: Tasks excluded by Obsidian Tasks' Global Filter are not indexed by Tasks
 * and will simply be absent from the returned array. Callers must retain native
 * Markdown discovery so ordinary Markdown tasks are never silently hidden.
 *
 * Returns `undefined` when `queryTasks()` is unavailable or throws.
 */
export function queryTasksForFile(
  app: unknown,
  path: string,
): TasksReadOnlyTask[] | undefined {
  const { api, capabilities } = detectTasksApi(app);
  if (!capabilities.canQueryTasks || typeof api?.queryTasks !== "function") {
    return undefined;
  }
  if (!path || path.includes("\n") || path.includes("\r")) {
    return undefined;
  }

  try {
    const querySource = `ignore global query\npath includes ${path}`;
    const results = api.queryTasks(querySource, path);
    if (!Array.isArray(results)) return undefined;
    return results.filter((item: unknown): item is TasksReadOnlyTask => {
      if (item === null || typeof item !== "object") return false;
      const candidate = item as Record<string, unknown>;
      return (
        candidate.path === path &&
        typeof candidate.lineNumber === "number" &&
        Number.isInteger(candidate.lineNumber) &&
        typeof candidate.originalMarkdown === "string"
      );
    });
  } catch {
    return undefined;
  }
}

/**
 * Delegates toggling a single task Markdown line to Obsidian Tasks' public API.
 * Returns `undefined` when the toggle API is unavailable or incompatible.
 * Throws if the API is available but returns an invalid value or throws an error,
 * allowing atomic vault.process() callers to abort cleanly instead of bypassing semantics.
 */
export function toggleTaskLineWithApi(
  app: unknown,
  line: string,
  path: string,
): string | undefined {
  const { api, capabilities } = detectTasksApi(app);
  if (
    !capabilities.canToggleTask ||
    typeof api?.executeToggleTaskDoneCommand !== "function"
  ) {
    return undefined;
  }
  const result = api.executeToggleTaskDoneCommand(line, path);
  if (typeof result !== "string") {
    throw new Error("Invalid toggle result from Obsidian Tasks API");
  }
  return result;
}
