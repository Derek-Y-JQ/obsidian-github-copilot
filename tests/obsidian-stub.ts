/** The parts of the Obsidian API that the tested modules use. */
import { StateField } from "@codemirror/state";

export const notices: string[] = [];

export class Notice {
	constructor(message: string) {
		notices.push(message);
	}
	hide() {}
}

export class FileSystemAdapter {
	constructor(private base: string) {}
	getBasePath() {
		return this.base;
	}
}

export class MarkdownView {}

export const editorInfoField = StateField.define({
	create: () => ({ file: { path: "note.md" } }),
	update: (value) => value,
});

export const getLanguage = () => "zh";
export const requestUrl = () => Promise.reject(new Error("offline"));
export const normalizePath = (path: string) =>
	path.replace(/\/+/g, "/").replace(/^\/|\/$/g, "");
