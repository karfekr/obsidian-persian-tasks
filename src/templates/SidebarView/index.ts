import {
  Component,
  ItemView,
  type ViewStateResult,
  type WorkspaceLeaf,
} from "obsidian";
import { renderEmptyState, renderTaskRow, taskRowKey } from "../../components";
import {
  GROUP_ICONS,
  MAX_FULL_INDENT_DEPTH,
  SEARCH_DEBOUNCE_MS,
  SIDEBAR_VIEW_TYPE,
} from "../../constants";
import { getDirection, getLocale, onLocaleChange, t } from "../../languages";
import type PersianTasksPlugin from "../../main";
import { buildGroupedTaskTrees, countTreeNodes } from "../../services";
import type { SidebarViewState, TaskRowData, TaskTreeNode } from "../../types";
import { formatDigits, formatJalaliHeader, shiftDay } from "../../utils/date";
import {
  applyIcon,
  applyTooltip,
  createIconButton,
  updateIconButton,
} from "../../utils/ui";
import { createDefaultSidebarState, normalizeSidebarState } from "./state";

export class SidebarView extends ItemView {
  state: SidebarViewState = createDefaultSidebarState();

  private opened = false;
  private searchTimer?: number;
  private unsubscribeIndex?: () => void;
  private unsubscribeLocale?: () => void;
  private resizeObserver?: ResizeObserver;
  private markdownComponent?: Component;

  // Persistent DOM shell elements (prevent flicker & preserve focus/scroll)
  private shellEl!: HTMLElement;
  private profileSelectEl!: HTMLSelectElement;
  private searchToggleBtn!: HTMLButtonElement;
  private todayBtn!: HTMLButtonElement;

  private prevDayBtn!: HTMLButtonElement;
  private nextDayBtn!: HTMLButtonElement;
  private dateHeaderBtn!: HTMLButtonElement;

  private progressWrapEl!: HTMLElement;
  private progressTrackEl!: HTMLElement;
  private progressFillEl!: HTMLElement;
  private progressLabelEl!: HTMLElement;

  private searchTrayEl!: HTMLElement;
  private searchInputEl!: HTMLInputElement;
  private searchClearBtn!: HTMLButtonElement;

  private errorBannerEl!: HTMLElement;
  private listEl!: HTMLElement;
  private statusRegionEl!: HTMLElement;

  constructor(
    leaf: WorkspaceLeaf,
    public readonly host: PersianTasksPlugin,
  ) {
    super(leaf);
  }

  getViewType(): string {
    return SIDEBAR_VIEW_TYPE;
  }

  getDisplayText(): string {
    return t("view.day");
  }

  getIcon(): string {
    return "calendar-check";
  }

  getState(): Record<string, unknown> {
    return {
      ...this.state,
      collapsed: [...this.state.collapsed],
      collapsedTasks: [...this.state.collapsedTasks],
    };
  }

  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    this.state = normalizeSidebarState(state);
    await super.setState(state, result);
    if (this.opened) {
      this.searchInputEl.value = this.state.search;
      this.draw();
    }
  }

  async onOpen(): Promise<void> {
    this.opened = true;
    this.host.views.add(this);
    this.buildShell();
    this.observeSize();

    this.unsubscribeIndex = this.host.index.subscribe(() => {
      if (this.opened) this.draw();
    });
    this.unsubscribeLocale = onLocaleChange(() => {
      if (this.opened) this.draw();
    });

    this.draw();
  }

  async onClose(): Promise<void> {
    this.opened = false;
    window.clearTimeout(this.searchTimer);
    this.searchTimer = undefined;
    this.releaseMarkdownComponent();
    this.unsubscribeIndex?.();
    this.unsubscribeIndex = undefined;
    this.unsubscribeLocale?.();
    this.unsubscribeLocale = undefined;
    this.resizeObserver?.disconnect();
    this.resizeObserver = undefined;
    this.host.views.delete(this);
    this.contentEl.empty();
  }

  private releaseMarkdownComponent(): void {
    if (this.markdownComponent) {
      if (typeof this.removeChild === "function") {
        this.removeChild(this.markdownComponent);
      } else {
        this.markdownComponent.unload?.();
      }
      this.markdownComponent = undefined;
    }
  }

  private acquireMarkdownComponent(): Component {
    this.releaseMarkdownComponent();
    const child = new Component();
    this.markdownComponent =
      typeof this.addChild === "function" ? this.addChild(child) : child;
    return this.markdownComponent;
  }

  private observeSize(): void {
    if (typeof ResizeObserver !== "function") return;
    this.resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const width = entry.contentRect.width;
        const layout =
          width > 0 && width < 280
            ? "narrow"
            : width > 0 && width < 420
              ? "compact"
              : "wide";
        this.contentEl.setAttribute("data-layout", layout);
      }
    });
    this.resizeObserver.observe(this.contentEl);
  }

  private buildShell(): void {
    const root = this.contentEl;
    root.empty();
    root.addClass("pt-root");

    this.shellEl = root.createDiv({ cls: "pt-shell" });

    // Top compact utility bar: optional profile selector + search & go-to-today icon actions
    const topBar = this.shellEl.createDiv({ cls: "pt-topbar" });

    this.profileSelectEl = topBar.createEl("select", {
      cls: "dropdown pt-profile-select",
    });
    this.profileSelectEl.addEventListener("change", () => {
      const idx = Number(this.profileSelectEl.value);
      if (Number.isInteger(idx)) this.host.selectProfile(idx);
    });

    const actions = topBar.createDiv({ cls: "pt-topbar__actions" });

    this.searchToggleBtn = createIconButton(actions, {
      icon: "search",
      label: t("toolbar.search"),
      expanded: this.state.searchOpen,
      onClick: () => {
        this.state.searchOpen = !this.state.searchOpen;
        if (!this.state.searchOpen && this.state.search) {
          this.state.search = "";
          this.searchInputEl.value = "";
        }
        this.persistState();
        this.syncControls();
        if (this.state.searchOpen) this.searchInputEl.focus();
        else this.renderList();
      },
    });

    this.todayBtn = createIconButton(actions, {
      icon: "locate-fixed",
      label: t("nav.goToToday"),
      cls: "pt-today-btn",
      onClick: () => this.goToToday(),
    });

    // Date header row: previous/next arrows + clickable Jalali date header
    const dateBar = this.shellEl.createDiv({ cls: "pt-datebar" });

    this.prevDayBtn = createIconButton(dateBar, {
      icon: "chevron-left",
      label: t("nav.previousDay"),
      cls: "pt-datebar__arrow pt-datebar__prev",
      onClick: () => this.stepDay(-1),
    });

    this.dateHeaderBtn = dateBar.createEl("button", {
      cls: "pt-date-header",
      attr: { type: "button" },
    });
    this.dateHeaderBtn.addEventListener("click", () => {
      const activeDay = this.state.selected || this.host.today;
      void this.host.openDailyNote(activeDay);
    });

    this.nextDayBtn = createIconButton(dateBar, {
      icon: "chevron-right",
      label: t("nav.nextDay"),
      cls: "pt-datebar__arrow pt-datebar__next",
      onClick: () => this.stepDay(1),
    });

    // Subtle day progress bar
    this.progressWrapEl = this.shellEl.createDiv({ cls: "pt-progress" });
    this.progressTrackEl = this.progressWrapEl.createDiv({
      cls: "pt-progress__track",
      attr: {
        role: "progressbar",
        "aria-valuemin": "0",
        "aria-valuemax": "100",
      },
    });
    this.progressFillEl = this.progressTrackEl.createDiv({
      cls: "pt-progress__fill",
    });
    this.progressLabelEl = this.progressWrapEl.createSpan({
      cls: "pt-progress__label",
    });

    // Collapsible content-only search tray
    this.searchTrayEl = this.shellEl.createDiv({ cls: "pt-search-tray" });
    const searchField = this.searchTrayEl.createDiv({ cls: "pt-search-field" });
    applyIcon(
      searchField.createSpan({
        cls: "pt-search-field__icon",
        attr: { "aria-hidden": "true" },
      }),
      "search",
    );
    this.searchInputEl = searchField.createEl("input", {
      cls: "pt-search-field__input",
      attr: { type: "search", dir: "auto" },
    });
    this.searchInputEl.value = this.state.search;
    this.searchInputEl.addEventListener("input", () => {
      window.clearTimeout(this.searchTimer);
      this.searchClearBtn.hidden = this.searchInputEl.value.length === 0;
      this.searchTimer = window.setTimeout(() => {
        this.state.search = this.searchInputEl.value;
        this.syncControls();
        this.renderList();
      }, SEARCH_DEBOUNCE_MS);
    });
    this.searchInputEl.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        this.clearSearch(true);
        this.searchToggleBtn.focus();
      }
    });
    this.searchClearBtn = createIconButton(searchField, {
      icon: "x",
      label: t("toolbar.clearSearch"),
      cls: "pt-search-field__clear",
      onClick: () => {
        this.clearSearch(false);
        this.searchInputEl.focus();
      },
    });

    // Error banner shown only when note reads fail
    this.errorBannerEl = this.shellEl.createDiv({ cls: "pt-error-banner" });
    this.errorBannerEl.hidden = true;

    // Permanent All view with collapsible Open & Completed task group headers
    this.listEl = this.shellEl.createDiv({ cls: "pt-list" });

    // Screen-reader live region
    this.statusRegionEl = this.shellEl.createDiv({
      cls: "pt-sr-only",
      attr: { role: "status", "aria-live": "polite" },
    });
  }

  private clearSearch(closeTray: boolean): void {
    window.clearTimeout(this.searchTimer);
    this.searchTimer = undefined;
    this.state.search = "";
    this.searchInputEl.value = "";
    if (closeTray) this.state.searchOpen = false;
    this.persistState();
    this.syncControls();
    this.renderList();
  }

  private stepDay(delta: number): void {
    const current = this.state.selected || this.host.today;
    const target = shiftDay(current, delta);
    this.state.selected = target === this.host.today ? "" : target;
    this.persistState();
    this.draw();
  }

  private goToToday(): void {
    if (!this.host.index.profile || !this.state.selected) return;
    this.state.selected = "";
    this.persistState();
    this.draw();
  }

  private persistState(): void {
    this.host.app.workspace?.requestSaveLayout?.();
  }

  draw(): void {
    if (!this.opened && !this.shellEl) return;
    if (!this.shellEl) this.buildShell();

    this.contentEl.dir = getDirection();
    this.syncControls();
    this.renderList();
  }

  private syncControls(): void {
    const fa = this.host.config.fa;
    const locale = getLocale();
    const profile = this.host.index.profile;
    const activeDay = this.state.selected || this.host.today;

    const source = this.host.activeProfileSource();
    this.profileSelectEl.hidden = source.profiles.length <= 1;
    this.profileSelectEl.setAttribute("aria-label", t("toolbar.profile"));
    const profileNames = source.profiles.map((p) => p.name).join("\0");
    const existingNames = Array.from(this.profileSelectEl.options)
      .map((o) => o.text)
      .join("\0");
    if (profileNames !== existingNames) {
      this.profileSelectEl.empty();
      source.profiles.forEach((item, index) => {
        this.profileSelectEl.createEl("option", {
          text: item.name,
          value: String(index),
        });
      });
    }
    this.profileSelectEl.value = String(source.active);

    updateIconButton(this.searchToggleBtn, "search", t("toolbar.search"));
    this.searchToggleBtn.setAttribute(
      "aria-expanded",
      String(this.state.searchOpen),
    );
    this.searchToggleBtn.toggleClass(
      "is-active",
      this.state.search.trim().length > 0,
    );
    updateIconButton(this.todayBtn, "locate-fixed", t("nav.goToToday"));
    this.todayBtn.disabled = !profile;

    updateIconButton(
      this.prevDayBtn,
      fa ? "chevron-right" : "chevron-left",
      t("nav.previousDay"),
    );
    updateIconButton(
      this.nextDayBtn,
      fa ? "chevron-left" : "chevron-right",
      t("nav.nextDay"),
    );

    const headerLabel = formatJalaliHeader(activeDay, locale);
    const isToday = activeDay === this.host.today;
    this.dateHeaderBtn.textContent = headerLabel;
    this.dateHeaderBtn.dir = getDirection(locale);
    this.dateHeaderBtn.disabled = !profile;
    this.dateHeaderBtn.toggleClass("is-today", isToday);
    if (isToday) this.dateHeaderBtn.setAttribute("aria-current", "date");
    else this.dateHeaderBtn.removeAttribute("aria-current");
    this.dateHeaderBtn.setAttribute(
      "aria-label",
      `${headerLabel} — ${t("nav.openDailyNote")}`,
    );
    applyTooltip(this.dateHeaderBtn, t("nav.openDailyNote"));

    this.searchTrayEl.hidden = !this.state.searchOpen || !profile;
    this.searchInputEl.setAttribute(
      "placeholder",
      t("toolbar.searchPlaceholder"),
    );
    this.searchInputEl.setAttribute("aria-label", t("toolbar.search"));
    this.searchClearBtn.hidden = this.searchInputEl.value.length === 0;
    updateIconButton(this.searchClearBtn, "x", t("toolbar.clearSearch"));
  }

  private renderList(): void {
    const profile = this.host.index.profile;
    const fa = this.host.config.fa;
    const prevScroll = this.listEl.scrollTop;
    const activeEl = this.contentEl.ownerDocument
      ?.activeElement as HTMLElement | null;
    const focusedRowKey = activeEl
      ?.closest?.("[data-task-key]")
      ?.getAttribute("data-task-key");

    this.errorBannerEl.empty();
    this.errorBannerEl.hidden = this.host.index.errors.size === 0;
    if (this.host.index.errors.size) {
      applyIcon(
        this.errorBannerEl.createSpan({
          cls: "pt-error-banner__icon",
          attr: { "aria-hidden": "true" },
        }),
        "alert-circle",
      );
      this.errorBannerEl.createSpan({ text: t("empty.errorTitle") });
      const retry = this.errorBannerEl.createEl("button", {
        cls: "pt-error-banner__retry",
        text: t("empty.retry"),
        attr: { type: "button" },
      });
      retry.addEventListener("click", () => this.host.refreshTasks());
    }

    this.releaseMarkdownComponent();
    this.listEl.empty();

    if (!profile) {
      this.progressWrapEl.hidden = true;
      renderEmptyState(this.listEl, {
        icon: "folder",
        title: t("empty.noProfileTitle"),
        description: t("empty.noProfileDesc"),
      });
      return;
    }

    const activeDay = this.state.selected || this.host.today;
    const { open, completed, doneCount, dayTotal, matchedCount } =
      buildGroupedTaskTrees(
        this.host.index.getAllRows(),
        activeDay,
        this.state.search,
      );

    this.progressWrapEl.hidden = false;
    const pct = dayTotal ? Math.round((doneCount / dayTotal) * 100) : 0;
    this.progressFillEl.style.inlineSize = `${pct}%`;
    this.progressTrackEl.setAttribute("aria-valuenow", String(pct));
    this.progressLabelEl.textContent = t("progress.summary", {
      done: formatDigits(doneCount, fa),
      total: formatDigits(dayTotal, fa),
    });

    if (!open.length && !completed.length) {
      if (this.state.search.trim()) {
        renderEmptyState(this.listEl, {
          icon: "search-x",
          title: t("empty.noMatchesTitle"),
          description: t("empty.noMatchesDesc"),
          actionLabel: t("empty.clearSearch"),
          onAction: () => this.clearSearch(false),
        });
      } else if (!this.host.index.pending.size) {
        renderEmptyState(this.listEl, {
          icon: "calendar-check",
          title: t("empty.noTasksDayTitle"),
          description: t("empty.noTasksDayDesc"),
        });
      }
      return;
    }

    const component = this.acquireMarkdownComponent();
    const collapsedGroups = new Set(this.state.collapsed);
    const collapsedTasks = new Set(this.state.collapsedTasks);

    const renderNodes = (parent: HTMLElement, list: TaskTreeNode[]) => {
      for (const node of list) {
        const key = taskRowKey(node.task);
        const hasChildren = node.children.length > 0;
        const isCollapsed = hasChildren && collapsedTasks.has(key);

        const nodeEl = parent.createDiv({
          cls:
            node.depth === 0
              ? "pt-task-node"
              : "pt-task-node pt-task-node--nested",
          attr: { "data-depth": String(node.depth) },
        });
        if (isCollapsed) nodeEl.addClass("pt-task-node--collapsed");

        let childrenWrapEl: HTMLElement | undefined;

        const rowEl = renderTaskRow(nodeEl, node.task, {
          app: this.host.app,
          component,
          fa,
          hasChildren,
          isCollapsed,
          isContext: node.isContext,
          callbacks: {
            onToggle: (row, checkbox) => this.handleToggle(row, checkbox),
            onToggleCollapse: (row) => {
              const rowKey = taskRowKey(row);
              const nextCollapsed = !collapsedTasks.has(rowKey);
              if (nextCollapsed) {
                collapsedTasks.add(rowKey);
                if (!this.state.collapsedTasks.includes(rowKey)) {
                  this.state.collapsedTasks.push(rowKey);
                }
              } else {
                collapsedTasks.delete(rowKey);
                this.state.collapsedTasks = this.state.collapsedTasks.filter(
                  (k) => k !== rowKey,
                );
              }
              nodeEl.toggleClass("pt-task-node--collapsed", nextCollapsed);
              if (childrenWrapEl) {
                childrenWrapEl.toggleClass("is-collapsed", nextCollapsed);
                childrenWrapEl.hidden = nextCollapsed;
              }
              const collapseBtn =
                rowEl.querySelector<HTMLButtonElement>(".pt-row__collapse");
              if (collapseBtn) {
                const label = t(
                  nextCollapsed
                    ? "task.expandSubtasks"
                    : "task.collapseSubtasks",
                );
                collapseBtn.toggleClass(
                  "pt-row__collapse--collapsed",
                  nextCollapsed,
                );
                collapseBtn.setAttribute(
                  "aria-expanded",
                  String(!nextCollapsed),
                );
                collapseBtn.setAttribute("aria-label", label);
                applyTooltip(collapseBtn, label);
              }
              this.persistState();
            },
          },
        });

        if (hasChildren) {
          childrenWrapEl = nodeEl.createDiv({
            cls: isCollapsed
              ? "pt-task-children-wrap is-collapsed"
              : "pt-task-children-wrap",
          });
          childrenWrapEl.hidden = isCollapsed;
          const childrenInner = childrenWrapEl.createDiv({
            cls: "pt-task-children-inner",
          });
          const childrenEl = childrenInner.createDiv({
            cls:
              node.depth + 1 > MAX_FULL_INDENT_DEPTH
                ? "pt-task-children pt-task-children--deep"
                : "pt-task-children",
          });
          renderNodes(childrenEl, node.children);
        }
      }
    };

    const groups: { key: "open" | "completed"; nodes: TaskTreeNode[] }[] = [
      { key: "open", nodes: open },
      { key: "completed", nodes: completed },
    ];

    for (const { key, nodes } of groups) {
      if (!nodes.length) continue;
      const isCollapsed = collapsedGroups.has(key);

      const group = this.listEl.createEl("section", {
        cls: isCollapsed ? "pt-group pt-group--collapsed" : "pt-group",
      });
      const headerBtn = group.createEl("button", {
        cls: "pt-group__header",
        attr: {
          type: "button",
          "aria-expanded": String(!isCollapsed),
        },
      });
      applyIcon(
        headerBtn.createSpan({
          cls: "pt-group__chevron",
          attr: { "aria-hidden": "true" },
        }),
        fa ? "chevron-left" : "chevron-right",
      );
      applyIcon(
        headerBtn.createSpan({
          cls: "pt-group__icon",
          attr: { "aria-hidden": "true" },
        }),
        GROUP_ICONS[key],
      );
      headerBtn.createSpan({
        cls: "pt-group__title",
        text: t(`groups.${key}`),
      });
      headerBtn.createSpan({
        cls: "pt-group__count",
        text: formatDigits(countTreeNodes(nodes), fa),
      });

      const body = group.createDiv({ cls: "pt-group__body" });
      body.hidden = isCollapsed;

      headerBtn.addEventListener("click", () => {
        const nextCollapsed = !body.hidden;
        body.hidden = nextCollapsed;
        group.toggleClass("pt-group--collapsed", nextCollapsed);
        headerBtn.setAttribute("aria-expanded", String(!nextCollapsed));
        if (nextCollapsed) {
          if (!this.state.collapsed.includes(key)) {
            this.state.collapsed.push(key);
          }
        } else {
          this.state.collapsed = this.state.collapsed.filter((k) => k !== key);
        }
        this.persistState();
      });

      renderNodes(body, nodes);
    }

    this.statusRegionEl.textContent = formatDigits(matchedCount, fa);

    this.listEl.scrollTop = prevScroll;
    if (focusedRowKey) {
      const target = this.listEl.querySelector<HTMLInputElement>(
        `[data-task-key="${focusedRowKey}"] input[type="checkbox"]`,
      );
      target?.focus();
    }
  }

  private async handleToggle(
    task: TaskRowData,
    checkbox: HTMLInputElement,
  ): Promise<void> {
    checkbox.disabled = true;
    try {
      await this.host.index.toggle(task);
    } catch {
      this.host.notifyConflict();
      await this.host.index.update(task.file);
    }
    if (this.opened) this.draw();
  }
}
