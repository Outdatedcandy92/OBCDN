import {Editor, EditorPosition, MarkdownView, Notice, Plugin, requestUrl} from "obsidian";
import {CdnPasteSettingTab, DEFAULT_SETTINGS, MyPluginSettings} from "./settings";

interface HackCdnFile {
	deployedUrl: string;
	file: string;
	sha: string;
	size: number;
}

interface HackCdnResponse {
	files: HackCdnFile[];
	cdnBase?: string;
}

interface EditorRange {
	from: EditorPosition;
	to: EditorPosition;
}

const IMAGE_EMBED_REGEX = /!\[\[(?:Pasted image [^\]]+|[^\]]+\.(?:png|jpe?g|gif|bmp|webp|svg|avif|heic?|tiff?))\]\]/gi;

export default class CdnPastePlugin extends Plugin {
	settings: MyPluginSettings;

	async onload() {
		await this.loadSettings();

		this.addSettingTab(new CdnPasteSettingTab(this.app, this));

		this.addCommand({
			id: "upload-clipboard-image-to-cdn",
			name: "Upload clipboard image to CDN",
			editorCallback: async (editor) => {
				const file = await this.readClipboardImage();
				if (!file) {
					new Notice("No image in clipboard.");
					return;
				}
				await this.uploadAndInsert(file, editor);
			},
		});

		this.registerDomEvent(document, "paste", async (evt: ClipboardEvent) => {
			const editor = this.getActiveEditor();
			if (!editor) {
				return;
			}
			const file = this.pickFirstImage(evt);
			if (!file) {
				return;
			}
			evt.preventDefault();
			evt.stopPropagation();
			this.removeDefaultPastedEmbed(editor);
			setTimeout(() => this.removeDefaultPastedEmbed(editor), 0);
			setTimeout(() => this.removeDefaultPastedEmbed(editor), 100);
			const placeholderRange = this.insertPlaceholder(editor);
			await this.uploadAndInsert(file, editor, placeholderRange);
		});
	}

	getActiveEditor(): Editor | null {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		return view?.editor ?? null;
	}

	pickFirstImage(evt: ClipboardEvent): File | null {
		const items = evt.clipboardData?.items;
		if (!items) {
			return null;
		}
		for (let index = 0; index < items.length; index += 1) {
			const item = items[index];
			if (!item) {
				continue;
			}
			if (item.kind === "file" && item.type.startsWith("image/")) {
				const file = item.getAsFile();
				if (file) {
					return file;
				}
			}
		}
		return null;
	}

	async readClipboardImage(): Promise<File | null> {
		const supportsClipboardRead = typeof navigator !== "undefined" && Boolean((navigator as Navigator & {clipboard?: Clipboard}).clipboard?.read);
		if (!supportsClipboardRead) {
			return null;
		}
		try {
			const clipboardItems = await (navigator as Navigator & {clipboard: Clipboard}).clipboard.read();
			for (const item of clipboardItems) {
				for (const type of item.types) {
					if (type.startsWith("image/")) {
						const blob = await item.getType(type);
						return new File([blob], "clipboard-image", {type: blob.type});
					}
				}
			}
			return null;
		} catch (error) {
			console.error("Failed to read clipboard", error);
			return null;
		}
	}

	removeDefaultPastedEmbed(editor: Editor) {
		const cursor = editor.getCursor();
		const linesToCheck = [cursor.line];
		if (cursor.line > 0) {
			linesToCheck.push(cursor.line - 1);
		}
		if (cursor.line + 1 < editor.lineCount()) {
			linesToCheck.push(cursor.line + 1);
		}

		for (const line of linesToCheck) {
			const lineText = editor.getLine(line);
			IMAGE_EMBED_REGEX.lastIndex = 0;
			const hasEmbed = IMAGE_EMBED_REGEX.test(lineText);
			IMAGE_EMBED_REGEX.lastIndex = 0;
			if (!hasEmbed) {
				continue;
			}
			const cleaned = lineText.replace(IMAGE_EMBED_REGEX, "").replace(/\s{2,}/g, " ").trimEnd();
			editor.replaceRange(cleaned, {line, ch: 0}, {line, ch: lineText.length});
			if (line === cursor.line) {
				const ch = Math.min(cursor.ch, cleaned.length);
				editor.setCursor({line, ch});
			}
		}
	}

	insertPlaceholder(editor: Editor): EditorRange {
		const from = editor.getCursor();
		editor.replaceSelection("![[Uploading to CDN...]]");
		const to = editor.getCursor();
		return {from, to};
	}

	replacePlaceholder(editor: Editor, range: EditorRange, replacement: string) {
		editor.replaceRange(replacement, range.from, range.to);
	}

	async uploadAndInsert(file: File, editor: Editor, placeholderRange?: EditorRange) {
		const notice = new Notice("Uploading image to CDN...", 0);
		try {
			const dataUrl = await this.toDataUrl(file);
			const uploadedUrl = await this.uploadToCdn(dataUrl);
			if (!uploadedUrl) {
				throw new Error("CDN response missing deployedUrl");
			}
			this.removeDefaultPastedEmbed(editor);
			const text = this.settings.insertAsMarkdownImage
				? `![${this.settings.altText}](${uploadedUrl})`
				: uploadedUrl;
			if (placeholderRange) {
				this.replacePlaceholder(editor, placeholderRange, text);
			} else {
				editor.replaceSelection(text);
			}
		} catch (error) {
			console.error(error);
			if (placeholderRange) {
				this.replacePlaceholder(editor, placeholderRange, "");
			}
			new Notice("Failed to upload image to CDN.");
		} finally {
			notice.hide();
		}
	}

	async toDataUrl(file: File): Promise<string> {
		const arrayBuffer = await file.arrayBuffer();
		const base64 = arrayBufferToBase64(arrayBuffer);
		return `data:${file.type};base64,${base64}`;
	}

	async uploadToCdn(dataUrl: string): Promise<string | null> {
		const headers: Record<string, string> = {
			"Content-Type": "application/json",
		};
		const token = this.settings.authToken.trim();
		if (token.length > 0) {
			headers["Authorization"] = `Bearer ${token}`;
		}

		const response = await requestUrl({
			url: this.settings.cdnEndpoint,
			method: "POST",
			headers,
			body: JSON.stringify([dataUrl]),
		});
		const body = response.json as HackCdnResponse;
		return body?.files?.[0]?.deployedUrl ?? null;
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, (await this.loadData()) as Partial<MyPluginSettings>);
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
	let binary = "";
	const bytes = new Uint8Array(buffer);
	for (const byte of bytes) {
		binary += String.fromCharCode(byte);
	}
	return btoa(binary);
}
