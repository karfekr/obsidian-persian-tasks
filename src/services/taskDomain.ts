import type {
  Task,
  TaskMetadata,
  TaskPriority,
  TaskRowData,
  TaskStatusInfo,
  TaskStatusType,
  TaskTreeNode,
} from "../types";
import { normalizeSearchText } from "../utils/date";
import { extractCheckboxSymbol, isTerminalStatusType } from "./tasksBridge";

const TASK_LINE_RE =
  /^(\s*(?:>\s*)*(?:[-+*]|\d+[.)])\s+\[)([ xX])\](?:\s+|$)(.*)$/;
const ANY_TASK_LINE_RE =
  /^(\s*(?:>\s*)*(?:[-+*]|\d+[.)])\s+\[)(.)\](?:\s+|$)(.*)$/;
const LIST_ITEM_RE = /^\s*(?:>\s*)*(?:[-+*]|\d+[.)])\s+/;
const BLOCK_BOUNDARY_RE =
  /^\s*(?:>\s*)*(?:#{1,6}\s|```|~~~|(?:-{3,}|\*{3,}|_{3,})\s*$)/;
const IGNORED_SPANS_RE = /(`+).*?\1|\[\[.*?\]\]|\[[^\]]*\]\([^)]*\)/g;
const TAG_RE = /(?:^|\s)#[\p{L}\p{M}\d_/-]+/gu;

const TASKS_METADATA_RE =
  /✅\uFE0F?\s*\d{4}-\d{2}-\d{2}|(?:📅|📆|🗓)\uFE0F?\s*\d{4}-\d{2}-\d{2}|(?:⏳|⌛)\uFE0F?\s*\d{4}-\d{2}-\d{2}|🛫\uFE0F?\s*\d{4}-\d{2}-\d{2}|➕\uFE0F?\s*\d{4}-\d{2}-\d{2}|❌\uFE0F?\s*\d{4}-\d{2}-\d{2}|🔁\uFE0F?\s*(?:every\b|daily\b|weekly\b|monthly\b|yearly\b)[a-zA-Z0-9, !]*(?=\s*(?:$|[#🔺⏫🔼🔽⏬✅📅📆🗓⏳⌛🛫➕❌🔁🏁🆔⛔]))|🏁\uFE0F?\s*(?:delete|keep)(?=\s|$|[#🔺⏫🔼🔽⏬✅📅📆🗓⏳⌛🛫➕❌🔁🏁🆔⛔])|🆔\uFE0F?\s*[a-zA-Z0-9_-]+|⛔\uFE0F?\s*[a-zA-Z0-9_-]+(?:\s*,\s*[a-zA-Z0-9_-]+)*|(?:🔺|⏫|🔼|🔽|⏬)\uFE0F?/gu;

export type ListItemHint = {
  task?: string;
  parent?: number;
  position: { start: { line: number }; end?: { line: number } };
};

export function visualIndent(rawLine: string): number {
  const withoutQuotes = rawLine.replace(/^(\s*>\s*)+/, "");
  let width = 0;
  for (const ch of withoutQuotes) {
    if (ch === " ") width += 1;
    else if (ch === "\t") width += 4;
    else break;
  }
  return width;
}

function stripBlockquotePrefix(rawLine: string): string {
  return rawLine.replace(/^\s*(?:>\s*)*/, "");
}

function stripIndentWidth(rawLine: string, width: number): string {
  const text = stripBlockquotePrefix(rawLine);
  let consumed = 0;
  let index = 0;
  while (index < text.length && consumed < width) {
    const ch = text[index];
    if (ch === " ") {
      consumed += 1;
      index += 1;
    } else if (ch === "\t") {
      consumed += 4;
      index += 1;
    } else {
      break;
    }
  }
  return text.slice(index);
}

function taskQuoteDepth(rawLine: string): number {
  const match = rawLine.match(/^(?:\s*>)+/);
  return match ? (match[0].match(/>/g)?.length ?? 0) : 0;
}

const PRIORITY_MARKERS: readonly { marker: string; level: TaskPriority }[] = [
  { marker: "🔺", level: "highest" },
  { marker: "⏫", level: "high" },
  { marker: "🔼", level: "medium" },
  { marker: "🔽", level: "low" },
  { marker: "⏬", level: "lowest" },
];

function findIgnoredRanges(body: string): [number, number][] {
  const ranges: [number, number][] = [];
  for (const match of body.matchAll(IGNORED_SPANS_RE)) {
    const start = match.index ?? 0;
    ranges.push([start, start + match[0].length]);
  }
  return ranges;
}

function isIndexIgnored(
  index: number,
  ignoredRanges: readonly [number, number][],
): boolean {
  return ignoredRanges.some(([start, end]) => index >= start && index < end);
}

/**
 * Extracts only the five Obsidian Tasks priority markers outside inline code and links.
 */
function extractPriority(
  body: string,
  ignoredRanges: readonly [number, number][],
): TaskPriority | undefined {
  let foundLevel: TaskPriority | undefined;
  let foundIndex = -1;

  for (const { marker, level } of PRIORITY_MARKERS) {
    let searchFrom = 0;
    while (searchFrom < body.length) {
      const idx = body.indexOf(marker, searchFrom);
      if (idx < 0) break;
      if (
        !isIndexIgnored(idx, ignoredRanges) &&
        (foundIndex < 0 || idx < foundIndex)
      ) {
        foundLevel = level;
        foundIndex = idx;
        break;
      }
      searchFrom = idx + marker.length;
    }
  }

  return foundLevel;
}

/**
 * Removes recognized Obsidian Tasks emoji metadata outside inline code,
 * wikilinks, and Markdown links for clean sidebar presentation.
 *
 * Preserves:
 * - Original raw `body` (never mutated on disk or in snapshots)
 * - Ordinary emojis (e.g. 🚀, 🎉, standalone ✅/📅/🏁/🔁 without Tasks values)
 * - Ordinary dates (e.g. "Meeting on 2026-12-25")
 * - Tags (#work), inline code, wikilinks, and Markdown links
 */
export function stripTaskMetadata(body: string): string {
  const ignoredRanges = findIgnoredRanges(body);
  const removals: [number, number][] = [];

  for (const match of body.matchAll(TASKS_METADATA_RE)) {
    const start = match.index ?? 0;
    const end = start + match[0].length;
    if (isIndexIgnored(start, ignoredRanges)) continue;
    removals.push([start, end]);
  }

  if (removals.length === 0) {
    return body.trim();
  }

  let result = "";
  let cursor = 0;
  for (const [start, end] of removals) {
    const chunk = body.slice(cursor, start);
    result += chunk;
    // Collapse redundant space boundary created by removing a token.
    if (
      result.endsWith(" ") &&
      (body.slice(end).startsWith(" ") || end === body.length)
    ) {
      result = result.slice(0, -1);
    }
    cursor = end;
  }
  result += body.slice(cursor);

  return result.trim();
}

export type TaskLineEnrichment = {
  /** Clean single-line task title parsed by Obsidian Tasks (ReadOnlyTask.description). */
  cleanTitle?: string;
  status?: TaskStatusInfo;
  priority?: TaskPriority;
  tags?: string[];
  tasksMeta?: TaskMetadata;
  originalMarkdown?: string;
};

export function parseTask(
  raw: string,
  line: number,
  note: string,
  enrichment?: TaskLineEnrichment,
): Task | undefined {
  const statusOverride = enrichment?.status;
  if (statusOverride?.type === "NON_TASK") return undefined;

  const match = statusOverride
    ? raw.match(ANY_TASK_LINE_RE)
    : raw.match(TASK_LINE_RE);
  if (!match) return undefined;
  if (statusOverride && match[2] !== statusOverride.symbol) return undefined;

  const statusSymbol = match[2];
  const body = match[3];
  const ignoredRanges = findIgnoredRanges(body);
  const clean = body.replace(IGNORED_SPANS_RE, " ");
  const markerPriority = extractPriority(body, ignoredRanges);
  const priority = enrichment?.priority ?? markerPriority;
  const displayBody =
    typeof enrichment?.cleanTitle === "string" &&
    enrichment.cleanTitle.trim().length > 0
      ? enrichment.cleanTitle.trim()
      : stripTaskMetadata(body);
  const done = statusOverride
    ? statusOverride.type === "DONE"
    : statusSymbol !== " ";
  const nativeTags = clean.match(TAG_RE)?.map((tag) => tag.trim()) ?? [];
  const tags =
    enrichment?.tags && enrichment.tags.length > 0
      ? enrichment.tags
      : nativeTags;

  return {
    line,
    note,
    body,
    displayBody,
    ...(priority ? { priority } : {}),
    offset: match[1].length,
    done,
    statusSymbol,
    ...(statusOverride ? { status: statusOverride } : {}),
    ...(enrichment?.tasksMeta ? { tasksMeta: enrichment.tasksMeta } : {}),
    provider: enrichment ? "obsidian-tasks" : "native",
    tags,
  };
}

/**
 * Extracts indented continuation lines immediately following a task line.
 * Stops before any sibling/child list item, heading, fence, or dedented block.
 */
export function extractTaskDescription(
  lines: string[],
  taskLine: number,
  listItemLines: Set<number>,
): string | undefined {
  const taskRaw = lines[taskLine] ?? "";
  const baseIndent = visualIndent(taskRaw);
  const baseQuoteDepth = taskQuoteDepth(taskRaw);
  const collected: { raw: string; blank: boolean; indent: number }[] = [];

  for (let i = taskLine + 1; i < lines.length; i++) {
    const raw = lines[i] ?? "";
    const stripped = stripBlockquotePrefix(raw);
    if (stripped.trim() === "") {
      collected.push({ raw: "", blank: true, indent: Infinity });
      continue;
    }
    if (taskQuoteDepth(raw) < baseQuoteDepth) break;
    if (listItemLines.has(i) || LIST_ITEM_RE.test(raw)) break;
    if (BLOCK_BOUNDARY_RE.test(raw)) break;

    const lineIndent = visualIndent(raw);
    if (lineIndent <= baseIndent) break;

    collected.push({ raw, blank: false, indent: lineIndent });
  }

  while (collected.length && collected[collected.length - 1].blank) {
    collected.pop();
  }
  if (!collected.length) return undefined;

  const minIndent = Math.min(
    ...collected.filter((item) => !item.blank).map((item) => item.indent),
  );
  const description = collected
    .map((item) => (item.blank ? "" : stripIndentWidth(item.raw, minIndent)))
    .join("\n")
    .trimEnd();

  return description || undefined;
}

/**
 * Parses all tasks within a note snapshot while preserving nested parent-child
 * relationships (preferring Obsidian metadataCache `parent` pointers with an
 * indentation-stack fallback) and multiline continuation descriptions.
 */
export function parseNoteTasks(
  snapshot: string,
  listItems: ListItemHint[],
  note: string,
  enrichments?: ReadonlyMap<number, TaskLineEnrichment>,
): Task[] {
  const lines = snapshot.split(/\r?\n/);
  const listByLine = new Map<number, ListItemHint>();
  const listItemLines = new Set<number>();

  for (const item of listItems) {
    const line = item.position.start.line;
    listByLine.set(line, item);
    listItemLines.add(line);
  }

  const taskLines = Array.from(listItems)
    .filter((item) => item.task !== undefined)
    .map((item) => item.position.start.line);
  const uniqueTaskLines = [...new Set(taskLines)].sort((a, b) => a - b);

  const tasks: Task[] = [];
  const taskLineSet = new Set<number>();
  const indentStack: { line: number; indent: number }[] = [];

  for (const line of uniqueTaskLines) {
    const raw = lines[line] ?? "";
    const candidate = enrichments?.get(line);
    // Only apply external metadata when the cached line matches the live snapshot.
    const matchedEnrichment =
      candidate &&
      (candidate.originalMarkdown === undefined ||
        candidate.originalMarkdown.trimEnd() === raw.trimEnd())
        ? candidate
        : undefined;
    const parsed = parseTask(raw, line, note, matchedEnrichment);
    if (!parsed) continue;

    const description = extractTaskDescription(lines, line, listItemLines);
    if (description) parsed.description = description;

    let resolvedParent: number | undefined;
    const item = listByLine.get(line);
    if (item && typeof item.parent === "number" && item.parent >= 0) {
      let cursor: number | undefined = item.parent;
      const visited = new Set<number>();
      while (cursor !== undefined && cursor >= 0 && !visited.has(cursor)) {
        visited.add(cursor);
        if (taskLineSet.has(cursor)) {
          resolvedParent = cursor;
          break;
        }
        const parentItem = listByLine.get(cursor);
        cursor =
          parentItem &&
          typeof parentItem.parent === "number" &&
          parentItem.parent >= 0
            ? parentItem.parent
            : undefined;
      }
    }

    const indent = visualIndent(raw);
    while (
      indentStack.length &&
      indentStack[indentStack.length - 1].indent >= indent
    ) {
      indentStack.pop();
    }
    if (
      resolvedParent === undefined &&
      item?.parent === undefined &&
      indentStack.length > 0
    ) {
      resolvedParent = indentStack[indentStack.length - 1].line;
    }

    if (resolvedParent !== undefined) parsed.parentLine = resolvedParent;
    indentStack.push({ line, indent });
    taskLineSet.add(line);
    tasks.push(parsed);
  }

  return tasks;
}

export function isTaskOnDay(task: Task, day: string): boolean {
  return task.note === day;
}

/**
 * Plain substring search against task textual content and descriptions only.
 * Never matches filenames, paths, profile names, or dates.
 * Does not parse query operators or commands.
 */
export function matchesTaskContent(task: Task, query: string): boolean {
  const needle = normalizeSearchText(query);
  if (!needle) return true;
  const content = task.description
    ? `${task.displayBody}\n${task.description}`
    : task.displayBody;
  return normalizeSearchText(content).includes(needle);
}

/**
 * Counts rendered task nodes (including nested descendants).
 */
export function countTreeNodes(nodes: TaskTreeNode[]): number {
  let total = 0;
  for (const node of nodes) {
    total += 1 + countTreeNodes(node.children);
  }
  return total;
}

/**
 * Builds the task forest for a day, grouped strictly by each top-level
 * parent's own completion status (`open` vs `completed`) so children always
 * remain nested directly beneath their parent with their own independent state.
 * Preserves original document order (path, line) — never reorders by priority.
 * When searching, matching nested tasks retain ancestor context without
 * pulling in unrelated sibling tasks.
 */
export function buildGroupedTaskTrees(
  allRows: TaskRowData[],
  activeDay: string,
  search: string,
): {
  open: TaskTreeNode[];
  completed: TaskTreeNode[];
  doneCount: number;
  dayTotal: number;
  matchedCount: number;
} {
  const byPath = new Map<string, TaskRowData[]>();
  for (const row of allRows) {
    let bucket = byPath.get(row.path);
    if (!bucket) {
      bucket = [];
      byPath.set(row.path, bucket);
    }
    bucket.push(row);
  }

  const paths = [...byPath.keys()].sort((a, b) => a.localeCompare(b));
  const open: TaskTreeNode[] = [];
  const completed: TaskTreeNode[] = [];
  let doneCount = 0;
  let dayTotal = 0;
  let matchedCount = 0;

  for (const path of paths) {
    const fileRows = (byPath.get(path) ?? []).sort((a, b) => a.line - b.line);
    const byLine = new Map<number, TaskRowData>();
    const childrenByParent = new Map<number | undefined, TaskRowData[]>();

    for (const row of fileRows) {
      byLine.set(row.line, row);
      const parentKey =
        row.parentLine !== undefined && byLine.has(row.parentLine)
          ? row.parentLine
          : undefined;
      let children = childrenByParent.get(parentKey);
      if (!children) {
        children = [];
        childrenByParent.set(parentKey, children);
      }
      children.push(row);
    }

    const directMatches = new Set<number>();
    const included = new Set<number>();

    for (const row of fileRows) {
      if (!isTaskOnDay(row, activeDay)) continue;
      dayTotal += 1;
      if (row.done) doneCount += 1;

      if (matchesTaskContent(row, search)) {
        directMatches.add(row.line);
        matchedCount += 1;

        let cursor: number | undefined = row.line;
        const seen = new Set<number>();
        while (cursor !== undefined && !seen.has(cursor)) {
          seen.add(cursor);
          included.add(cursor);
          const parent: number | undefined = byLine.get(cursor)?.parentLine;
          cursor =
            parent !== undefined && byLine.has(parent) ? parent : undefined;
        }
      }
    }

    if (!included.size) continue;

    const buildNodes = (
      parentLine: number | undefined,
      depth: number,
    ): TaskTreeNode[] => {
      const list = childrenByParent.get(parentLine) ?? [];
      const result: TaskTreeNode[] = [];
      for (const row of list) {
        if (!included.has(row.line)) continue;
        result.push({
          task: row,
          depth,
          isContext: !directMatches.has(row.line),
          children: buildNodes(row.line, depth + 1),
        });
      }
      return result;
    };

    for (const rootNode of buildNodes(undefined, 0)) {
      if (rootNode.task.done) completed.push(rootNode);
      else open.push(rootNode);
    }
  }

  const compareRoots = (a: TaskTreeNode, b: TaskTreeNode) =>
    a.task.path.localeCompare(b.task.path) || a.task.line - b.task.line;
  open.sort(compareRoots);
  completed.sort(compareRoots);

  return { open, completed, doneCount, dayTotal, matchedCount };
}

export function isTerminalTask(task: Task): boolean {
  if (task.status) return isTerminalStatusType(task.status.type);
  return task.done;
}

/**
 * Returns the last line index belonging to the task at `startLine`
 * (including any indented description lines or nested descendants).
 * Trailing blank lines between sibling items are excluded.
 */
export function findTaskSubtreeEnd(lines: string[], startLine: number): number {
  const startRaw = lines[startLine] ?? "";
  const baseIndent = visualIndent(startRaw);
  const baseQuoteDepth = taskQuoteDepth(startRaw);
  let lastContentLine = startLine;

  for (let i = startLine + 1; i < lines.length; i++) {
    const raw = lines[i] ?? "";
    const stripped = stripBlockquotePrefix(raw);
    if (stripped.trim() === "") continue;
    if (taskQuoteDepth(raw) < baseQuoteDepth) break;
    if (BLOCK_BOUNDARY_RE.test(raw)) break;
    if (visualIndent(raw) <= baseIndent) break;
    lastContentLine = i;
  }

  return lastContentLine;
}

function collectIncompleteDescendants(
  target: Task,
  allFileTasks: Task[],
): Task[] {
  const childrenByParent = new Map<number, Task[]>();
  for (const task of allFileTasks) {
    if (task.parentLine === undefined) continue;
    let bucket = childrenByParent.get(task.parentLine);
    if (!bucket) {
      bucket = [];
      childrenByParent.set(task.parentLine, bucket);
    }
    bucket.push(task);
  }

  const descendants: Task[] = [];
  const queue = [...(childrenByParent.get(target.line) ?? [])];
  const visited = new Set<number>([target.line]);
  while (queue.length > 0) {
    const child = queue.shift();
    if (!child || visited.has(child.line)) continue;
    visited.add(child.line);
    if (!isTerminalTask(child)) {
      descendants.push(child);
    }
    const nested = childrenByParent.get(child.line);
    if (nested) queue.push(...nested);
  }

  return descendants;
}

function resolveStatusTypeForSymbol(
  symbol: string | undefined,
  symbolToType: ReadonlyMap<string, TaskStatusType>,
): TaskStatusType | undefined {
  if (symbol === undefined) return undefined;
  const known = symbolToType.get(symbol);
  if (known) return known;
  if (symbol === "x" || symbol === "X") return "DONE";
  if (symbol === " ") return "TODO";
  return undefined;
}

function splitMultiLineToggleOutput(
  outputLines: string[],
  symbolToType: ReadonlyMap<string, TaskStatusType>,
  previousSymbol: string | undefined,
): { preLines: string[]; primaryLine?: string; postLines: string[] } {
  if (outputLines.length === 0) {
    return { preLines: [], postLines: [] };
  }
  if (outputLines.length === 1) {
    return { preLines: [], primaryLine: outputLines[0], postLines: [] };
  }

  // Prefer the line that transitioned to DONE/CANCELLED (or away from previousSymbol)
  // so generated open recurring occurrences never absorb descriptions or children.
  let primaryIndex = outputLines.findIndex((line) => {
    const sym = extractCheckboxSymbol(line);
    const type = resolveStatusTypeForSymbol(sym, symbolToType);
    return type === "DONE" || type === "CANCELLED";
  });
  if (primaryIndex < 0 && previousSymbol !== undefined) {
    primaryIndex = outputLines.findIndex(
      (line) => extractCheckboxSymbol(line) !== previousSymbol,
    );
  }
  if (primaryIndex < 0) primaryIndex = 0;

  return {
    preLines: outputLines.slice(0, primaryIndex),
    primaryLine: outputLines[primaryIndex],
    postLines: outputLines.slice(primaryIndex + 1),
  };
}

function validateTaskLineAgainstSnapshot(
  rawLine: string | undefined,
  task: Task,
): string {
  if (rawLine === undefined) throw Error("Conflict");
  const cleanLine = rawLine.replace(/\r$/, "");
  const expectedSymbol = task.statusSymbol ?? (task.done ? "x" : " ");
  const current = parseTask(
    cleanLine,
    task.line,
    task.note,
    task.status ? { status: task.status } : undefined,
  );
  if (
    !current ||
    current.offset !== task.offset ||
    current.body !== task.body ||
    current.statusSymbol !== expectedSymbol
  ) {
    throw Error("Conflict");
  }
  return cleanLine;
}

function applySplitToggleAtLine(
  lines: string[],
  lineIndex: number,
  split: { preLines: string[]; primaryLine?: string; postLines: string[] },
): void {
  if (split.primaryLine === undefined) {
    const subtreeEnd = findTaskSubtreeEnd(lines, lineIndex);
    if (subtreeEnd > lineIndex) {
      throw new Error("Cannot delete a task with description or subtasks");
    }
    lines.splice(lineIndex, 1);
    return;
  }

  // Compute subtree end before modifying so postLines (e.g. newly generated
  // recurring occurrences) stay outside this task's description and children.
  const subtreeEnd = findTaskSubtreeEnd(lines, lineIndex);
  lines[lineIndex] = split.primaryLine;
  if (split.postLines.length > 0) {
    lines.splice(subtreeEnd + 1, 0, ...split.postLines);
  }
  if (split.preLines.length > 0) {
    lines.splice(lineIndex, 0, ...split.preLines);
  }
}

export function toggleTask(
  source: string,
  snapshot: string,
  task: Task,
): string {
  return toggleTaskRecursive(source, snapshot, task, [task]);
}

/**
 * Atomically updates task checkboxes inside Markdown source (standalone mode).
 * - Completing a task recursively completes all descendants.
 * - Unchecking a task only unchecks that task (leaving descendants unchanged).
 * - Completing a child never modifies its parent or siblings.
 */
export function toggleTaskRecursive(
  source: string,
  snapshot: string,
  target: Task,
  allFileTasks: Task[],
): string {
  if (source !== snapshot) throw Error("Conflict");
  const lines = source.split("\n");

  const flipLine = (task: Task, nextChar: "x" | " ") => {
    const raw = lines[task.line];
    const current = parseTask(
      raw?.replace(/\r$/, "") ?? "",
      task.line,
      task.note,
    );
    if (
      !current ||
      current.done !== task.done ||
      current.offset !== task.offset ||
      current.body !== task.body
    ) {
      throw Error("Conflict");
    }
    lines[task.line] =
      raw.slice(0, task.offset) + nextChar + raw.slice(task.offset + 1);
  };

  if (target.done) {
    flipLine(target, " ");
    return lines.join("\n");
  }

  flipLine(target, "x");
  for (const child of collectIncompleteDescendants(target, allFileTasks)) {
    flipLine(child, "x");
  }

  return lines.join("\n");
}

/**
 * Atomically delegates task toggling to an external line-toggle function
 * (such as Obsidian Tasks' `apiV1.executeToggleTaskDoneCommand`).
 *
 * Safety guarantees:
 * - Rejects stale writes when `source !== snapshot` or any affected line changed.
 * - Preserves original CRLF or LF line endings.
 * - Only recurses into non-terminal descendants when toggling the target actually
 *   resulted in completion (`DONE`), never assuming custom status cycles complete.
 * - Never blindly toggles already-completed or cancelled descendants.
 * - Applies descendant edits bottom-up so multi-line recurring outputs never shift
 *   remaining target indices, and places generated occurrences outside subtrees.
 */
export function toggleTaskRecursiveWithDelegation(
  source: string,
  snapshot: string,
  target: Task,
  allFileTasks: Task[],
  delegateLine: (cleanLine: string) => string,
): string {
  if (source !== snapshot) throw Error("Conflict");
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/\r?\n/);

  const symbolToType = new Map<string, TaskStatusType>();
  for (const t of allFileTasks) {
    if (t.status) {
      symbolToType.set(t.status.symbol, t.status.type);
    }
  }

  // Toggle the target line logically first to inspect whether it actually completed.
  const targetClean = validateTaskLineAgainstSnapshot(
    lines[target.line],
    target,
  );
  const targetOutput = delegateLine(targetClean);
  const targetOutputLines =
    targetOutput === "" ? [] : targetOutput.split(/\r?\n/);
  const targetPrevSymbol = target.statusSymbol ?? (target.done ? "x" : " ");
  const targetSplit = splitMultiLineToggleOutput(
    targetOutputLines,
    symbolToType,
    targetPrevSymbol,
  );

  const targetNextType =
    targetSplit.primaryLine !== undefined
      ? resolveStatusTypeForSymbol(
          extractCheckboxSymbol(targetSplit.primaryLine),
          symbolToType,
        )
      : undefined;
  const shouldCompleteDescendants =
    !isTerminalTask(target) && targetNextType === "DONE";

  if (shouldCompleteDescendants) {
    // Process incomplete descendants from bottom to top so multi-line
    // recurring task insertions never shift pending line indices above them.
    const descendants = collectIncompleteDescendants(target, allFileTasks).sort(
      (a, b) => b.line - a.line,
    );

    const prepared = descendants.map((desc) => ({
      desc,
      cleanLine: validateTaskLineAgainstSnapshot(lines[desc.line], desc),
    }));

    for (const { desc, cleanLine } of prepared) {
      const output = delegateLine(cleanLine);
      const outputLines = output === "" ? [] : output.split(/\r?\n/);
      const prevSymbol = desc.statusSymbol ?? (desc.done ? "x" : " ");
      const split = splitMultiLineToggleOutput(
        outputLines,
        symbolToType,
        prevSymbol,
      );
      applySplitToggleAtLine(lines, desc.line, split);
    }
  }

  // Apply the target's edit last (subtreeEnd now reflects any descendant recurrences).
  applySplitToggleAtLine(lines, target.line, targetSplit);

  return lines.join(eol);
}
