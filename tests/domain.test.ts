import type { TFile } from "obsidian";
import { expect, it } from "vitest";
import {
  buildGroupedTaskTrees,
  countTreeNodes,
  isTaskOnDay,
  matchesTaskContent,
  normalizeConfig,
  ownedByProfile,
  parseNoteTasks,
  parseTask,
  toggleTask,
  toggleTaskRecursive,
} from "../src/services";
import type { TaskRowData } from "../src/types";
import {
  formatDigits,
  formatJalaliHeader,
  jalali,
  normalizeSearchText,
  parseLocalDate,
  toAsciiDigits,
} from "../src/utils/date";

const d = "2025-03-21";
const testProfile = { name: "Main", folder: "Daily", fa: true };

function task(body: string, note = d) {
  const row = parseTask(`- [ ] ${body}`, 0, note);
  if (!row) throw Error("Missing");
  return row;
}

function toRows(
  snapshot: string,
  listItems: {
    task?: string;
    parent?: number;
    position: { start: { line: number } };
  }[],
  path = "Daily/1404-01-01.md",
  note = d,
): TaskRowData[] {
  return parseNoteTasks(snapshot, listItems, note).map((t) => ({
    ...t,
    profile: testProfile,
    path,
    file: { path } as TFile,
    snapshot,
  }));
}

it("round trips Nowruz and digits", () => {
  expect(jalali(d)).toBe("1404-01-01");
  expect(parseLocalDate(toAsciiDigits(formatDigits("1404-01-01", true)))).toBe(
    d,
  );
  expect(parseLocalDate("1403-12-30")).toBe("2025-03-20");
  expect(parseLocalDate("1404-12-30")).toBeUndefined();
});

it("formats Jalali header with localized digits matching the UI language", () => {
  expect(formatJalaliHeader("2026-12-26", "fa")).toBe("شنبه، ۵ دی ۱۴۰۵");
  expect(formatJalaliHeader("2026-12-25", "fa")).toBe("جمعه، ۴ دی ۱۴۰۵");
  expect(formatJalaliHeader("2026-12-25", "en")).toBe("Friday, 4 Dey 1405");
  expect(formatJalaliHeader("2025-03-21", "fa")).toBe("جمعه، ۱ فروردین ۱۴۰۴");
  expect(formatJalaliHeader("2026-12-25", "en")).not.toMatch(/[۰-۹٠-٩]/);
});

it.each([
  ["🔺", "highest"],
  ["⏫", "high"],
  ["🔼", "medium"],
  ["🔽", "low"],
  ["⏬", "lowest"],
] as const)(
  "recognizes %s as %s priority without duplicating marker in displayBody",
  (marker, expected) => {
    const parsed = task(`Ship release ${marker} #work`);
    expect(parsed.priority).toBe(expected);
    expect(parsed.body).toBe(`Ship release ${marker} #work`);
    expect(parsed.displayBody).toBe("Ship release #work");
    expect(parsed.displayBody).not.toContain(marker);
  },
);

it("treats tasks without priority markers as normal priority and ignores markers in code/links", () => {
  const normal = task("Ordinary task");
  expect(normal.priority).toBeUndefined();
  expect(normal.displayBody).toBe("Ordinary task");

  const inCode = task("Document `🔺` and [[⏫]] syntax");
  expect(inCode.priority).toBeUndefined();
  expect(inCode.displayBody).toBe("Document `🔺` and [[⏫]] syntax");
});

it("hides recognized Obsidian Tasks metadata in displayBody while preserving raw Markdown", () => {
  const body =
    "Task 📅 2025-03-20 ⏳ 2025-03-21 🛫 2025-03-19 ➕ 2025-03-18 ✅ 2025-03-22 ❌ 2025-03-23 🔁 every day 🆔 abc123 ⛔ dep1,dep2 🏁 delete";
  const parsed = task(body);
  expect(parsed.priority).toBeUndefined();
  expect(parsed.body).toBe(body);
  expect(parsed.displayBody).toBe("Task");
  // Belongs strictly to its daily note — due/scheduled markers no longer move tasks across days
  expect(isTaskOnDay(parsed, d)).toBe(true);
  expect(isTaskOnDay(parsed, "2025-03-20")).toBe(false);
  expect(parseTask("- [/] test", 0, d)).toBeUndefined();

  // Checkbox toggling preserves all metadata markers verbatim in Markdown source
  const line = `- [ ] ${body}`;
  expect(toggleTask(line, line, parsed)).toBe(`- [x] ${body}`);
});

it("does not reorder tasks based on priority", () => {
  const md = [
    "- [ ] Low task 🔽",
    "- [ ] Highest task 🔺",
    "- [ ] Normal task",
    "- [ ] Medium task 🔼",
  ].join("\n");
  const listItems = [0, 1, 2, 3].map((line) => ({
    task: " ",
    parent: -1,
    position: { start: { line } },
  }));
  const rows = toRows(md, listItems);
  const { open } = buildGroupedTaskTrees(rows, d, "");
  expect(open.map((n) => n.task.displayBody)).toEqual([
    "Low task",
    "Highest task",
    "Normal task",
    "Medium task",
  ]);
});

it("groups nested tasks by top-level parent completion status while preserving independent child state and descriptions", () => {
  const md = [
    "- [x] تست",
    "  - [ ] تست",
    "- [x] خسته ام",
    "  توضیحات تسک",
    "- [x] چرا اینطوری کار میکنم؟",
    "  - [x] تست",
    "- [ ] والد باز",
    "  - [x] فرزند انجام‌شده",
  ].join("\n");

  const listItems = [
    { task: "x", parent: -1, position: { start: { line: 0 } } },
    { task: " ", parent: 0, position: { start: { line: 1 } } },
    { task: "x", parent: -1, position: { start: { line: 2 } } },
    { task: "x", parent: -1, position: { start: { line: 4 } } },
    { task: "x", parent: 4, position: { start: { line: 5 } } },
    { task: " ", parent: -1, position: { start: { line: 6 } } },
    { task: "x", parent: 6, position: { start: { line: 7 } } },
  ];

  const rows = toRows(md, listItems);
  const grouped = buildGroupedTaskTrees(rows, d, "");

  expect(grouped.open).toHaveLength(1);
  expect(grouped.open[0].task.body).toBe("والد باز");
  expect(grouped.open[0].children).toHaveLength(1);
  expect(grouped.open[0].children[0].task.done).toBe(true);
  expect(countTreeNodes(grouped.open)).toBe(2);

  expect(grouped.completed).toHaveLength(3);
  expect(grouped.completed[0].task.body).toBe("تست");
  expect(grouped.completed[0].children[0].task.done).toBe(false);
  expect(grouped.completed[1].task.body).toBe("خسته ام");
  expect(grouped.completed[1].task.description).toBe("توضیحات تسک");
  expect(grouped.completed[2].task.body).toBe("چرا اینطوری کار میکنم؟");
  expect(grouped.completed[2].children[0].task.done).toBe(true);
  expect(countTreeNodes(grouped.completed)).toBe(5);

  const searched = buildGroupedTaskTrees(rows, d, "توضیحات");
  expect(searched.open).toHaveLength(0);
  expect(searched.completed).toHaveLength(1);
  expect(searched.completed[0].task.body).toBe("خسته ام");
});

it("preserves arbitrary nesting depth with indentation fallback and multiline blank lines", () => {
  const md = [
    "- [ ] Root",
    "  Line 1",
    "",
    "  Line 2",
    "  - [ ] Level 1",
    "    - [ ] Level 2",
    "      - [ ] Level 3",
    "        - [ ] Level 4",
    "# Heading stops description",
  ].join("\n");

  const listItems = [
    { task: " ", position: { start: { line: 0 } } },
    { task: " ", position: { start: { line: 4 } } },
    { task: " ", position: { start: { line: 5 } } },
    { task: " ", position: { start: { line: 6 } } },
    { task: " ", position: { start: { line: 7 } } },
  ];

  const rows = toRows(md, listItems);
  expect(rows[0].description).toBe("Line 1\n\nLine 2");
  expect(rows[1].parentLine).toBe(0);
  expect(rows[2].parentLine).toBe(4);
  expect(rows[3].parentLine).toBe(5);
  expect(rows[4].parentLine).toBe(6);
});

it("searches task content and descriptions only with Persian and English normalization", () => {
  const persian = task("تماس با چاپخانه #کار", "2025-03-21");
  const withDesc = { ...task("Title"), description: "جزئیات مهم" };
  const english = task("Review Quarterly Report 2026", "2025-03-21");
  expect(matchesTaskContent(persian, "چاپخانه")).toBe(true);
  expect(matchesTaskContent(withDesc, "جزئیات")).toBe(true);
  expect(matchesTaskContent(task("کتاب‌خانه"), "كتاب خانه")).toBe(true);
  expect(matchesTaskContent(english, "quarterly report ۲۰۲۶")).toBe(true);
  expect(matchesTaskContent(english, "quarterly 2026")).toBe(false);
  expect(matchesTaskContent(task("Buy milk", "2025-03-21"), "2025-03-21")).toBe(
    false,
  );
  expect(matchesTaskContent(task("Buy milk"), "tag:milk")).toBe(false);
  expect(normalizeSearchText("  كِتاب‌خانه\t۱۲۳  ")).toBe("کتاب خانه 123");
});

it("recursively completes all descendants atomically while keeping unchecking and child completion independent", () => {
  const md = [
    "- [ ] Parent",
    "  Parent description",
    "  - [ ] Child",
    "    - [ ] Grandchild",
    "      - [ ] Great-grandchild",
    "    - [ ] Recurrence text 🔁 every day",
    "  - [ ] Sibling",
  ].join("\n");
  const listItems = [
    { task: " ", parent: -1, position: { start: { line: 0 } } },
    { task: " ", parent: 0, position: { start: { line: 2 } } },
    { task: " ", parent: 2, position: { start: { line: 3 } } },
    { task: " ", parent: 3, position: { start: { line: 4 } } },
    { task: " ", parent: 2, position: { start: { line: 5 } } },
    { task: " ", parent: 0, position: { start: { line: 6 } } },
  ];
  const tasks = parseNoteTasks(md, listItems, d);

  // Completing parent recursively completes ALL descendants including those with non-priority emoji markers
  const completed = toggleTaskRecursive(md, md, tasks[0], tasks);
  expect(completed).toBe(
    [
      "- [x] Parent",
      "  Parent description",
      "  - [x] Child",
      "    - [x] Grandchild",
      "      - [x] Great-grandchild",
      "    - [x] Recurrence text 🔁 every day",
      "  - [x] Sibling",
    ].join("\n"),
  );

  // Unchecking parent does NOT uncheck descendants
  const completedTasks = parseNoteTasks(completed, listItems, d);
  const uncheckedParent = toggleTaskRecursive(
    completed,
    completed,
    completedTasks[0],
    completedTasks,
  );
  expect(uncheckedParent).toBe(
    [
      "- [ ] Parent",
      "  Parent description",
      "  - [x] Child",
      "    - [x] Grandchild",
      "      - [x] Great-grandchild",
      "    - [x] Recurrence text 🔁 every day",
      "  - [x] Sibling",
    ].join("\n"),
  );

  // Completing a single child does NOT affect its parent or sibling
  const childCompleted = toggleTaskRecursive(md, md, tasks[1], tasks);
  expect(childCompleted).toBe(
    [
      "- [ ] Parent",
      "  Parent description",
      "  - [x] Child",
      "    - [x] Grandchild",
      "      - [x] Great-grandchild",
      "    - [x] Recurrence text 🔁 every day",
      "  - [ ] Sibling",
    ].join("\n"),
  );
});

it("restricts daily note ownership", () => {
  const p = { name: "a", folder: "Daily", fa: true };
  expect(ownedByProfile(p, "Daily/1404-01-01.md")).toBe(d);
  for (const path of [
    "Daily/X/1404-01-01.md",
    "Other/1404-01-01.md",
    "Daily/1404-13-01.md",
  ]) {
    expect(ownedByProfile(p, path)).toBeUndefined();
  }
});

it("safely migrates persisted configs by ignoring legacy read-only flag", () => {
  const legacy = {
    profiles: [{ name: "Main", folder: "Daily", fa: true }],
    active: 0,
    fa: true,
    read: true,
    followCalendar: true,
  };
  expect(normalizeConfig(legacy)).toEqual({
    profiles: [{ name: "Main", folder: "Daily", fa: true }],
    active: 0,
    fa: true,
    followCalendar: true,
  });
  expect(normalizeConfig({ active: -5, fa: "bad" })).toMatchObject({
    profiles: [],
    active: 0,
  });
});
