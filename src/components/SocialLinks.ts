import { DEFAULT_SOCIAL_LINKS } from "../constants";
import { onLocaleChange, t } from "../languages";
import { applyIcon } from "../utils/ui";

export type SocialLinksOptions = {
  className?: string;
  registerCleanup?: (cleanup: () => void) => void;
};

/**
 * Renders the row of help, documentation, and community icon links used by
 * the settings help/feedback banner (matched from Persian Calendar).
 */
export function renderSocialLinks(
  container: HTMLElement,
  options: SocialLinksOptions = {},
): HTMLElement {
  const { className = "pt-social-links", registerCleanup } = options;

  const containerEl = container.createDiv({ cls: className });
  const unsubscribers: Array<() => void> = [];

  for (const link of DEFAULT_SOCIAL_LINKS) {
    const a = containerEl.createEl("a", {
      attr: { href: link.href },
    });
    applyIcon(a, link.icon);

    const updateTitle = () => {
      const label = t(link.title);
      a.setAttribute("aria-label", label);
    };
    updateTitle();
    unsubscribers.push(onLocaleChange(updateTitle));
  }

  registerCleanup?.(() => {
    for (const unsubscribe of unsubscribers) {
      unsubscribe();
    }
    unsubscribers.length = 0;
  });

  return containerEl;
}
