type CreateElOptions = {
  text?: string;
  cls?: string | string[];
  attr?: Record<string, string>;
  type?: string;
};

function createElement(
  this: HTMLElement,
  tag: string,
  opts: CreateElOptions = {},
): HTMLElement {
  const el = document.createElement(tag);
  if (opts.text !== undefined) el.textContent = opts.text;
  if (opts.cls) {
    const classes = Array.isArray(opts.cls)
      ? opts.cls
      : opts.cls.split(/\s+/).filter(Boolean);
    el.classList.add(...classes);
  }
  for (const [k, v] of Object.entries(opts.attr ?? {})) {
    el.setAttribute(k, v);
  }
  if (opts.type) el.setAttribute("type", opts.type);
  this.append(el);
  return el;
}

export function installObsidianDomHelpers(): void {
  Object.assign(HTMLElement.prototype, {
    createEl: createElement,
    createSpan(this: HTMLElement, opts?: CreateElOptions) {
      return createElement.call(this, "span", opts);
    },
    createDiv(this: HTMLElement, opts?: string | CreateElOptions) {
      return createElement.call(
        this,
        "div",
        typeof opts === "string" ? { cls: opts } : opts,
      );
    },
    empty(this: HTMLElement) {
      this.replaceChildren();
    },
    addClass(this: HTMLElement, ...classes: string[]) {
      this.classList.add(...classes);
    },
    toggleClass(this: HTMLElement, cls: string, value: boolean) {
      this.classList.toggle(cls, value);
    },
    setText(this: HTMLElement, text: string) {
      this.textContent = text;
    },
  });
}
