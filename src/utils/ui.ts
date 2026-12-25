import { setIcon, setTooltip } from "obsidian";

export function applyIcon(el: HTMLElement, icon: string): void {
  if (typeof setIcon === "function") setIcon(el, icon);
}

export function applyTooltip(el: HTMLElement, text: string): void {
  if (typeof setTooltip === "function") setTooltip(el, text);
  else el.setAttribute("title", text);
}

export function createIconButton(
  parent: HTMLElement,
  opts: {
    icon: string;
    label: string;
    cls?: string;
    pressed?: boolean;
    expanded?: boolean;
    onClick: () => void;
  },
): HTMLButtonElement {
  const button = parent.createEl("button", {
    cls: opts.cls ? `pt-icon-btn ${opts.cls}` : "pt-icon-btn",
    attr: { type: "button", "aria-label": opts.label },
  });
  if (opts.pressed !== undefined) {
    button.setAttribute("aria-pressed", String(opts.pressed));
  }
  if (opts.expanded !== undefined) {
    button.setAttribute("aria-expanded", String(opts.expanded));
  }
  applyIcon(button, opts.icon);
  applyTooltip(button, opts.label);
  button.addEventListener("click", opts.onClick);
  return button;
}

export function updateIconButton(
  button: HTMLButtonElement,
  icon: string,
  label: string,
): void {
  button.empty();
  applyIcon(button, icon);
  button.setAttribute("aria-label", label);
  applyTooltip(button, label);
}
