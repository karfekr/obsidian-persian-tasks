import type { Command, Plugin } from "obsidian";
import { onLocaleChange, t } from "../languages";

export type CommandActions = {
  openSidebar: () => void | Promise<void>;
};

export class CommandRegistry {
  private commandIds: string[] = [];
  private unsubscribeLocale?: () => void;

  constructor(
    private readonly plugin: Plugin,
    private readonly actions: CommandActions,
  ) {}

  init(): void {
    this.registerAll();
    this.unsubscribeLocale = onLocaleChange(() => this.reload());
  }

  destroy(): void {
    this.unregisterAll();
    this.unsubscribeLocale?.();
    this.unsubscribeLocale = undefined;
  }

  reload(): void {
    this.unregisterAll();
    this.registerAll();
  }

  private register(command: Command): void {
    this.plugin.addCommand(command);
    this.commandIds.push(command.id);
  }

  private unregisterAll(): void {
    const remove = (
      this.plugin as Plugin & { removeCommand?: (id: string) => void }
    ).removeCommand;
    if (typeof remove === "function") {
      for (const id of this.commandIds) remove.call(this.plugin, id);
    }
    this.commandIds = [];
  }

  private registerAll(): void {
    // Preserve original sidebar command ID ("day").
    this.register({
      id: "day",
      name: t("command.day"),
      icon: "calendar-check",
      callback: () => void this.actions.openSidebar(),
    });
  }
}
