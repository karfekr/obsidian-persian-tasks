import type { Task, TasksApiCapabilities } from "../types";
import {
  type ListItemHint,
  type TaskLineEnrichment,
  parseNoteTasks,
  toggleTaskRecursive,
  toggleTaskRecursiveWithDelegation,
} from "./taskDomain";
import {
  detectTasksApi,
  queryTasksForFile,
  toTaskMetadata,
  toggleTaskLineWithApi,
} from "./tasksBridge";

export type TaskProvider = {
  readonly kind: "native" | "obsidian-tasks";
  readonly capabilities: TasksApiCapabilities;
  parseTasks: (
    snapshot: string,
    listItems: ListItemHint[],
    noteDay: string,
    filePath: string,
  ) => Task[];
  applyToggle: (
    source: string,
    snapshot: string,
    target: Task,
    allFileTasks: Task[],
    filePath: string,
  ) => string;
};

const NATIVE_CAPABILITIES: TasksApiCapabilities = {
  installed: false,
  compatible: false,
  canQueryTasks: false,
  canToggleTask: false,
};

/**
 * Standalone Markdown task provider.
 * Preserves daily-note ownership, hierarchy, multiline descriptions,
 * priority marker recognition, and safe atomic recursive toggling.
 */
export function createNativeTaskProvider(
  capabilities: TasksApiCapabilities = NATIVE_CAPABILITIES,
): TaskProvider {
  return {
    kind: "native",
    capabilities,
    parseTasks(snapshot, listItems, noteDay) {
      return parseNoteTasks(snapshot, listItems, noteDay);
    },
    applyToggle(source, snapshot, target, allFileTasks) {
      return toggleTaskRecursive(source, snapshot, target, allFileTasks);
    },
  };
}

/**
 * Optional Obsidian Tasks adapter provider.
 *
 * Always anchors discovery, hierarchy, multiline descriptions, and original
 * source ordering on native Markdown parsing so Obsidian Tasks' Global Filter,
 * Global Query, or cold startup cache can never silently hide ordinary tasks.
 *
 * Delegates supported semantics to Obsidian Tasks' documented public apiV1:
 * - queryTasks(): priority, custom statuses, dates, recurrence/id metadata.
 * - executeToggleTaskDoneCommand(): status transitions, completion/cancelled
 *   dates, and recurring task line generation.
 */
export function createObsidianTasksProvider(
  app: unknown,
  capabilities: TasksApiCapabilities,
): TaskProvider {
  return {
    kind: "obsidian-tasks",
    capabilities,
    parseTasks(snapshot, listItems, noteDay, filePath) {
      let enrichments: Map<number, TaskLineEnrichment> | undefined;
      if (capabilities.canQueryTasks) {
        const queried = queryTasksForFile(app, filePath);
        if (queried && queried.length > 0) {
          enrichments = new Map<number, TaskLineEnrichment>();
          for (const ro of queried) {
            const meta = toTaskMetadata(ro);
            enrichments.set(ro.lineNumber, {
              ...meta,
              cleanTitle: ro.description,
              originalMarkdown: ro.originalMarkdown,
            });
          }
        }
      }
      return parseNoteTasks(snapshot, listItems, noteDay, enrichments);
    },
    applyToggle(source, snapshot, target, allFileTasks, filePath) {
      if (!capabilities.canToggleTask) {
        return toggleTaskRecursive(source, snapshot, target, allFileTasks);
      }
      return toggleTaskRecursiveWithDelegation(
        source,
        snapshot,
        target,
        allFileTasks,
        (cleanLine) => {
          const delegated = toggleTaskLineWithApi(app, cleanLine, filePath);
          if (delegated === undefined) {
            throw new Error(
              "Obsidian Tasks API became unavailable during write",
            );
          }
          return delegated;
        },
      );
    },
  };
}

/**
 * Resolves the active task provider based on runtime Obsidian Tasks capabilities.
 */
export function resolveTaskProvider(app: unknown): TaskProvider {
  const { capabilities } = detectTasksApi(app);
  if (capabilities.compatible) {
    return createObsidianTasksProvider(app, capabilities);
  }
  return createNativeTaskProvider(capabilities);
}
