import { applyIcon } from "../utils/ui";

export type EmptyStateOptions = {
  icon: string;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
};

export function renderEmptyState(
  container: HTMLElement,
  opts: EmptyStateOptions,
): void {
  container.empty();
  const wrapper = container.createDiv({ cls: "pt-empty" });
  const iconEl = wrapper.createDiv({
    cls: "pt-empty__icon",
    attr: { "aria-hidden": "true" },
  });
  applyIcon(iconEl, opts.icon);
  wrapper.createDiv({ cls: "pt-empty__title", text: opts.title });
  if (opts.description) {
    wrapper.createDiv({ cls: "pt-empty__desc", text: opts.description });
  }
  if (opts.actionLabel && opts.onAction) {
    const btn = wrapper.createEl("button", {
      cls: "pt-empty__action mod-cta",
      text: opts.actionLabel,
      attr: { type: "button" },
    });
    btn.addEventListener("click", opts.onAction);
  }
}
