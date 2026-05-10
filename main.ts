import { Plugin } from "obsidian";

import {
  DEFAULT_SETTINGS,
  UpicPluginSettings,
  UpicSettingTab,
} from "./src/settings";
import { registerPasteHandler } from "./src/handlers/paste";
import { registerDropHandler } from "./src/handlers/drop";
import { registerContextMenuHandler } from "./src/handlers/contextMenu";
import { uploadAllImages } from "./src/commands/uploadAll";
import { downloadAllImages } from "./src/commands/downloadAll";

export default class UpicPlugin extends Plugin {
  settings!: UpicPluginSettings;

  async onload(): Promise<void> {
    await this.loadSettings();

    registerPasteHandler(this);
    registerDropHandler(this);
    registerContextMenuHandler(this);

    this.addCommand({
      id: "upload-all-images",
      name: "Upload all local images in current note",
      callback: () => uploadAllImages(this),
    });

    this.addCommand({
      id: "download-all-images",
      name: "Download all network images in current note to local",
      callback: () => downloadAllImages(this),
    });

    this.addSettingTab(new UpicSettingTab(this.app, this));
  }

  async loadSettings(): Promise<void> {
    this.settings = Object.assign(
      {},
      DEFAULT_SETTINGS,
      await this.loadData(),
    ) as UpicPluginSettings;
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }
}
