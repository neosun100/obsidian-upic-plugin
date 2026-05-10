import { App, PluginSettingTab, Setting } from "obsidian";

import type UpicPlugin from "../main";
import { DEFAULT_UPIC_BINARY } from "./upic";

export interface UpicPluginSettings {
  /** Absolute path to the uPic binary. */
  upicBinary: string;
  /** Paste image → auto-upload. */
  autoUploadOnPaste: boolean;
  /** Drag image in → auto-upload. */
  autoUploadOnDrop: boolean;
  /** Delete the local attachment after a successful upload? */
  deleteLocalAfterUpload: boolean;
  /** Show a toast on every successful upload (helpful for debugging). */
  showSuccessNotifications: boolean;
  /** Maximum subprocess timeout (ms) per upload. */
  uploadTimeoutMs: number;
}

export const DEFAULT_SETTINGS: UpicPluginSettings = {
  upicBinary: DEFAULT_UPIC_BINARY,
  autoUploadOnPaste: true,
  autoUploadOnDrop: true,
  deleteLocalAfterUpload: false,
  showSuccessNotifications: true,
  uploadTimeoutMs: 120_000,
};

export class UpicSettingTab extends PluginSettingTab {
  private readonly plugin: UpicPlugin;

  constructor(app: App, plugin: UpicPlugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();

    containerEl.createEl("h2", { text: "uPic Uploader Settings" });

    containerEl.createEl("p", {
      text:
        "This plugin invokes the installed uPic.app to upload images. " +
        "Configure uPic's default host, compression, and save-key template " +
        "from the uPic menu bar — those settings are inherited automatically.",
    });

    new Setting(containerEl)
      .setName("uPic binary path")
      .setDesc(
        "Absolute path to the uPic CLI. Change only if you installed uPic " +
          "in a non-standard location.",
      )
      .addText((t) =>
        t
          .setPlaceholder(DEFAULT_UPIC_BINARY)
          .setValue(this.plugin.settings.upicBinary)
          .onChange(async (v) => {
            this.plugin.settings.upicBinary = v.trim() || DEFAULT_UPIC_BINARY;
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Auto-upload on paste")
      .setDesc(
        "When you paste an image (Cmd+V), upload it and replace the " +
          "clipboard contents with a CDN Markdown image link.",
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.autoUploadOnPaste).onChange(async (v) => {
          this.plugin.settings.autoUploadOnPaste = v;
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName("Auto-upload on drag")
      .setDesc(
        "When you drag an image file from Finder into the editor, upload it " +
          "instead of saving it to the vault as a local attachment.",
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.autoUploadOnDrop).onChange(async (v) => {
          this.plugin.settings.autoUploadOnDrop = v;
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName("Delete local attachment after upload")
      .setDesc(
        "After a local image is uploaded via the 'Upload all images' command, " +
          "delete the attachment from your vault. Off by default — keeping " +
          "the local copy is safer.",
      )
      .addToggle((t) =>
        t.setValue(this.plugin.settings.deleteLocalAfterUpload).onChange(async (v) => {
          this.plugin.settings.deleteLocalAfterUpload = v;
          await this.plugin.saveSettings();
        }),
      );

    new Setting(containerEl)
      .setName("Show success notifications")
      .setDesc(
        "Show a toast every time an upload succeeds. Turn off if you find " +
          "it noisy; failures still surface as errors.",
      )
      .addToggle((t) =>
        t
          .setValue(this.plugin.settings.showSuccessNotifications)
          .onChange(async (v) => {
            this.plugin.settings.showSuccessNotifications = v;
            await this.plugin.saveSettings();
          }),
      );

    new Setting(containerEl)
      .setName("Upload timeout (seconds)")
      .setDesc(
        "Abort an upload if uPic hasn't responded in this many seconds. " +
          "Default 120. Large images on slow uploads may need more.",
      )
      .addText((t) =>
        t
          .setPlaceholder("120")
          .setValue(String(this.plugin.settings.uploadTimeoutMs / 1000))
          .onChange(async (v) => {
            const n = parseInt(v, 10);
            if (!Number.isFinite(n) || n < 5) return;
            this.plugin.settings.uploadTimeoutMs = n * 1000;
            await this.plugin.saveSettings();
          }),
      );

    containerEl.createEl("h3", { text: "Per-file override" });
    const p = containerEl.createEl("p");
    p.innerHTML =
      "Put <code>upic-auto-upload: false</code> in a note's YAML frontmatter " +
      "to disable automatic upload for that note. Manual commands still work.";
  }
}
