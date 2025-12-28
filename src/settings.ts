import {App, PluginSettingTab, Setting} from "obsidian";
import CdnPastePlugin from "./main";

export interface MyPluginSettings {
	cdnEndpoint: string;
	authToken: string;
	insertAsMarkdownImage: boolean;
	altText: string;
}

export const DEFAULT_SETTINGS: MyPluginSettings = {
	cdnEndpoint: "https://cdn.hackclub.com/api/v3/new",
	authToken: "beans",
	insertAsMarkdownImage: true,
	altText: "image",
};

export class CdnPasteSettingTab extends PluginSettingTab {
	plugin: CdnPastePlugin;

	constructor(app: App, plugin: CdnPastePlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	display(): void {
		const {containerEl} = this;

		containerEl.empty();

		new Setting(containerEl)
			.setName("CDN endpoint")
			.setDesc("POST target for uploads.")
			.addText((text) =>
				text
					.setPlaceholder("https://cdn.hackclub.com/api/v3/new")
					.setValue(this.plugin.settings.cdnEndpoint)
					.onChange(async (value) => {
						this.plugin.settings.cdnEndpoint = value.trim();
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Authorization token")
			.setDesc("Bearer token sent in the Authorization header.")
			.addText((text) =>
				text
					.setPlaceholder("beans")
					.setValue(this.plugin.settings.authToken)
					.onChange(async (value) => {
						this.plugin.settings.authToken = value.trim();
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Insert as markdown image")
			.setDesc("If disabled, only the URL is inserted.")
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.insertAsMarkdownImage)
					.onChange(async (value) => {
						this.plugin.settings.insertAsMarkdownImage = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName("Alt text")
			.setDesc("Used when inserting as markdown image.")
			.addText((text) =>
				text
					.setPlaceholder("image")
					.setValue(this.plugin.settings.altText)
					.onChange(async (value) => {
						this.plugin.settings.altText = value;
						await this.plugin.saveSettings();
					}),
			);
	}
}
