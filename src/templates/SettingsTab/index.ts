import { ButtonComponent, Notice, PluginSettingTab, Setting } from "obsidian";
import {
  FolderSuggest,
  confirmAction,
  renderSocialLinks,
} from "../../components";
import { DEFAULT_WEEK_CALCULATION, WEEK_CALCULATIONS } from "../../constants";
import { getDirection, t } from "../../languages";
import type PersianTasksPlugin from "../../main";
import {
  filenamePattern,
  isValidJournal,
  pathFor,
  readCalendarProfiles,
} from "../../services";
import type { Profile } from "../../types";
import { now } from "../../utils/date";
import { applyIcon } from "../../utils/ui";

export class SettingsTab extends PluginSettingTab {
  editing?: Profile;
  draft: Profile = { name: "", folder: "", fa: true };
  private suggest?: FolderSuggest;
  private cleanupBannerLinks?: () => void;

  constructor(public readonly host: PersianTasksPlugin) {
    super(host.app, host);
    this.host.register?.(() => {
      this.cleanupBannerLinks?.();
      this.cleanupBannerLinks = undefined;
    });
  }

  edit(profile?: Profile): void {
    this.editing = profile;
    this.draft = profile ? { ...profile } : { name: "", folder: "", fa: true };
    this.display();
  }

  hide(): void {
    this.suggest?.close();
    this.suggest = undefined;
    this.cleanupBannerLinks?.();
    this.cleanupBannerLinks = undefined;
    super.hide?.();
  }

  private renderBanner(container: HTMLElement): void {
    const contentEl = container.createDiv({ cls: "pt-help-banner" });

    contentEl.createDiv({
      cls: "pt-help-banner-title",
      text: t("settings.banner.title"),
    });

    this.cleanupBannerLinks?.();
    renderSocialLinks(contentEl, {
      registerCleanup: (cleanup) => {
        this.cleanupBannerLinks = cleanup;
      },
    });
  }

  display(): void {
    this.suggest?.close();
    this.suggest = undefined;

    const { containerEl: container, host: plugin } = this;
    const dir = getDirection();

    container.empty();
    container.classList.add("pt-settings");
    container.dir = dir;

    const save = () => {
      void plugin.save();
      this.display();
    };

    this.renderBanner(container);
    this.renderGeneralSection(container, save);
    this.renderProfilesSection(container, save);
  }

  private renderGeneralSection(container: HTMLElement, save: () => void): void {
    const { host: plugin } = this;
    const { config: settings } = plugin;

    new Setting(container)
      .setName(t("settings.language"))
      .addDropdown((control) =>
        control
          .addOptions({
            en: t("settings.english"),
            fa: t("settings.persian"),
          })
          .setValue(settings.fa ? "fa" : "en")
          .onChange((value) => {
            settings.fa = value === "fa";
            plugin.applyLocale();
            save();
          }),
      );

    if (readCalendarProfiles(plugin.app, plugin.today)) {
      new Setting(container)
        .setName(t("settings.followCalendar"))
        .setDesc(t("settings.followCalendarDesc"))
        .addToggle((control) =>
          control
            .setValue(settings.followCalendar !== false)
            .onChange((value) => {
              settings.followCalendar = value;
              save();
            }),
        );
    }
  }

  private renderProfilesSection(
    container: HTMLElement,
    save: () => void,
  ): void {
    const { host: plugin } = this;
    const { config: settings } = plugin;

    if (
      readCalendarProfiles(plugin.app, plugin.today) &&
      settings.followCalendar !== false
    ) {
      const notice = container.createDiv({ cls: "pt-settings-banner" });
      applyIcon(
        notice.createSpan({
          cls: "pt-settings-banner__icon",
          attr: { "aria-hidden": "true" },
        }),
        "calendar-check",
      );
      notice.createSpan({ text: t("settings.calendarManaged") });
      return;
    }

    const header = container.createDiv({ cls: "pt-settings-section-header" });
    header.createEl("h3", { text: t("settings.profilesTitle") });
    header.createEl("p", {
      cls: "pt-settings-section-desc",
      text: t("settings.profilesDesc"),
    });

    if (!settings.profiles.length) {
      container.createDiv({
        cls: "pt-settings-empty",
        text: t("settings.noProfiles"),
      });
    } else {
      const listEl = container.createDiv({ cls: "pt-profile-list" });
      settings.profiles.forEach((profile, profileIndex) => {
        const isActive = profileIndex === settings.active;
        const row = new Setting(listEl)
          .setClass(
            isActive
              ? "pt-profile-card pt-profile-card--active"
              : "pt-profile-card",
          )
          .setName(profile.name)
          .setDesc(`\u2066${pathFor(profile, now())}\u2069`);

        row.addButton((b) =>
          b
            .setButtonText(
              isActive ? t("settings.active") : t("settings.select"),
            )
            .setDisabled(isActive)
            .onClick(() => {
              settings.active = profileIndex;
              save();
            }),
        );
        row.addExtraButton((b) =>
          b
            .setIcon("pencil")
            .setTooltip(t("settings.edit"))
            .onClick(() => this.edit(profile)),
        );
        row.addExtraButton((b) =>
          b
            .setIcon("trash")
            .setTooltip(t("settings.remove"))
            .onClick(async () => {
              const confirmed = await confirmAction(plugin.app, {
                title: t("modal.removeProfileTitle"),
                message: t("modal.removeProfileMessage", {
                  name: profile.name,
                }),
                confirmLabel: t("modal.removeProfileConfirm"),
                danger: true,
              });
              if (!confirmed) return;
              const active = settings.profiles[settings.active];
              settings.profiles.splice(profileIndex, 1);
              if (this.editing === profile) this.edit();
              settings.active = Math.max(0, settings.profiles.indexOf(active));
              save();
            }),
        );
      });
    }

    // Profile editor card
    const editor = container.createDiv({ cls: "pt-profile-editor" });
    editor.createEl("h4", {
      cls: "pt-profile-editor__title",
      text: this.editing ? t("settings.editProfile") : t("settings.newProfile"),
    });

    const profile = this.draft;
    const previewBox = editor.createDiv({ cls: "pt-preview-box" });
    const previewIcon = previewBox.createSpan({
      cls: "pt-preview-box__icon",
      attr: { "aria-hidden": "true" },
    });
    const previewText = previewBox.createSpan({ cls: "pt-preview-box__text" });

    const updatePreview = () => {
      const valid = isValidJournal(profile, now());
      previewBox.toggleClass("is-valid", valid);
      previewBox.toggleClass("is-invalid", !valid);
      previewIcon.empty();
      applyIcon(previewIcon, valid ? "check-circle-2" : "alert-circle");
      previewText.dir = valid ? "ltr" : getDirection();
      previewText.textContent = valid
        ? pathFor(profile, now())
        : t("settings.previewInvalid");
    };

    new Setting(editor).setName(t("settings.name")).addText((control) =>
      control
        .setValue(profile.name)
        .setPlaceholder(t("settings.namePlaceholder"))
        .onChange((value) => {
          profile.name = value.trim();
        }),
    );

    new Setting(editor)
      .setName(t("settings.folder"))
      .setDesc(t("settings.folderDesc"))
      .addText((control) => {
        control.inputEl.dir = "ltr";
        control
          .setValue(profile.folder)
          .setPlaceholder("Journal/[jYYYY]/[jMM]")
          .onChange((value) => {
            profile.folder = value.trim().replace(/^\/+|\/+$/g, "");
            updatePreview();
          });
        if (typeof plugin.app.vault?.getAllFolders === "function") {
          try {
            const suggest = new FolderSuggest(plugin.app, control.inputEl);
            suggest.onSelect((folder) => {
              control.setValue(folder.path);
              profile.folder = folder.path;
              updatePreview();
              suggest.close();
            });
            this.suggest = suggest;
          } catch {
            // Gracefully skip folder suggest when unavailable.
          }
        }
      });

    new Setting(editor)
      .setName(t("settings.format"))
      .setDesc(t("settings.formatDesc"))
      .addText((control) => {
        control.inputEl.dir = "ltr";
        control
          .setValue(filenamePattern(profile))
          .setPlaceholder("jYYYY-jMM-jDD")
          .onChange((value) => {
            profile.format = value.trim();
            updatePreview();
          });
      });

    const weekOptions: Record<string, string> = {};
    for (const mode of WEEK_CALCULATIONS) {
      weekOptions[mode] = t(`settings.weekOptions.${mode}`);
    }
    new Setting(editor)
      .setName(t("settings.weekCalculation"))
      .addDropdown((control) =>
        control
          .addOptions(weekOptions)
          .setValue(profile.weekCalculation ?? DEFAULT_WEEK_CALCULATION)
          .onChange((value) => {
            profile.weekCalculation = value;
            updatePreview();
          }),
      );

    editor.append(previewBox);
    updatePreview();

    const actions = editor.createDiv({ cls: "pt-profile-editor__actions" });
    if (this.editing) {
      new ButtonComponent(actions)
        .setButtonText(t("settings.cancel"))
        .onClick(() => this.edit());
    }
    new ButtonComponent(actions)
      .setButtonText(
        this.editing ? t("settings.saveChanges") : t("settings.addAndActivate"),
      )
      .setCta()
      .onClick(() => {
        if (
          !profile.name ||
          !isValidJournal(profile, now()) ||
          settings.profiles.some(
            (existing) =>
              existing !== this.editing &&
              (existing.name === profile.name ||
                existing.folder.toLowerCase() === profile.folder.toLowerCase()),
          )
        ) {
          new Notice(t("notice.invalidProfile"));
          return;
        }
        const index = this.editing
          ? settings.profiles.indexOf(this.editing)
          : -1;
        if (index >= 0) settings.profiles[index] = { ...profile };
        else settings.active = settings.profiles.push({ ...profile }) - 1;
        this.editing = undefined;
        this.draft = { name: "", folder: "", fa: true };
        save();
      });
  }
}
