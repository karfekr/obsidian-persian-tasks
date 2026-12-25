import { type App, type Component, MarkdownRenderer } from "obsidian";
import { t } from "../languages";
import type { TaskRowData } from "../types";
import { applyIcon, applyTooltip } from "../utils/ui";
import { createTaskCheckbox } from "./TaskCheckbox";

export type TaskRowCallbacks = {
  onToggle: (task: TaskRowData, checkbox: HTMLInputElement) => Promise<void>;
  onToggleCollapse?: (task: TaskRowData) => void;
};

export function taskRowKey(task: TaskRowData): string {
  return `${task.path}:${task.line}`;
}

export function renderTaskRow(
  parent: HTMLElement,
  task: TaskRowData,
  opts: {
    app: App;
    component: Component;
    fa: boolean;
    hasChildren: boolean;
    isCollapsed: boolean;
    isContext?: boolean;
    callbacks: TaskRowCallbacks;
  },
): HTMLElement {
  const { app, component, fa, hasChildren, isCollapsed, isContext, callbacks } =
    opts;

  const rowClasses = ["pt-row"];
  if (task.done) rowClasses.push("pt-row--done");
  if (hasChildren) rowClasses.push("pt-row--parent");
  if (isContext) rowClasses.push("pt-row--context");
  if (task.priority) rowClasses.push(`pt-row--priority-${task.priority}`);

  const row = parent.createDiv({
    cls: rowClasses.join(" "),
    attr: { "data-task-key": taskRowKey(task) },
  });

  if (task.priority) {
    row.setAttribute("data-priority", task.priority);
  }
  if (task.status) {
    row.setAttribute("data-status-type", task.status.type);
  }

  createTaskCheckbox(row, {
    checked: task.done,
    label: task.displayBody || task.path,
    priority: task.priority,
    priorityLabel: task.priority ? t(`priority.${task.priority}`) : undefined,
    statusSymbol: task.statusSymbol,
    onChange: (checkbox) => {
      void callbacks.onToggle(task, checkbox);
    },
  });

  const content = row.createDiv({ cls: "pt-row__content" });
  const textEl = content.createDiv({
    cls: "pt-row__text",
    text: task.displayBody,
    attr: { dir: "auto" },
  });
  if (task.done) textEl.addClass("pt-row__text--done");

  if (task.description) {
    const descEl = content.createDiv({
      cls: "pt-row__desc",
      attr: { dir: "auto" },
    });
    if (typeof MarkdownRenderer?.render === "function") {
      descEl.addClass("markdown-rendered");
      void MarkdownRenderer.render(
        app,
        task.description,
        descEl,
        task.path,
        component,
      ).catch(() => {
        descEl.empty();
        descEl.textContent = task.description ?? "";
      });
    } else {
      descEl.textContent = task.description;
    }
  }

  // Collapse/expand chevron sits at inline-end (far left in RTL, far right in LTR)
  if (hasChildren) {
    const collapseLabel = t(
      isCollapsed ? "task.expandSubtasks" : "task.collapseSubtasks",
    );
    const collapseBtn = row.createEl("button", {
      cls: isCollapsed
        ? "pt-row__collapse pt-row__collapse--collapsed"
        : "pt-row__collapse",
      attr: {
        type: "button",
        "aria-expanded": String(!isCollapsed),
        "aria-label": collapseLabel,
      },
    });
    applyIcon(collapseBtn, fa ? "chevron-left" : "chevron-right");
    applyTooltip(collapseBtn, collapseLabel);
    collapseBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      callbacks.onToggleCollapse?.(task);
    });
  }

  return row;
}
