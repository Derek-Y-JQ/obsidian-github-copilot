import { App, MarkdownView, Notice, TFile, normalizePath } from "obsidian";
import { t } from "../i18n";
import type { LinkedNote } from "./conversations";
import { linkTargets } from "./linkQuery";

/** The note the user worked in last; the chat itself has the focus. */
function lastMarkdownView(app: App): MarkdownView | null {
	const view = app.workspace.getMostRecentLeaf()?.view;
	return view instanceof MarkdownView ? view : null;
}

export async function readNote(app: App, file: TFile): Promise<LinkedNote> {
	return {
		path: file.path,
		filename: file.basename,
		content: await app.vault.cachedRead(file),
	};
}

export async function currentNote(app: App): Promise<LinkedNote | null> {
	const view = lastMarkdownView(app);
	if (!view?.file) {
		new Notice(t("chat.noNote"));
		return null;
	}
	return {
		path: view.file.path,
		filename: view.file.basename,
		content: view.editor.getValue(),
	};
}

export function currentSelection(app: App): LinkedNote | null {
	const view = lastMarkdownView(app);
	const content = view?.editor.getSelection();
	if (!view?.file || !content) {
		new Notice(t("chat.noSelection"));
		return null;
	}
	return {
		path: view.file.path,
		filename: t("chat.selectionOf", { name: view.file.basename }),
		content,
	};
}

/** Read the notes that a message links to. */
export async function linkedNotes(
	app: App,
	text: string,
): Promise<LinkedNote[]> {
	const notes: LinkedNote[] = [];
	const source = app.workspace.getActiveFile()?.path ?? "";
	for (const target of linkTargets(text)) {
		const file = app.metadataCache.getFirstLinkpathDest(target, source);
		if (file?.extension === "md") notes.push(await readNote(app, file));
		else new Notice(t("chat.noteNotFound", { name: target }));
	}
	return notes;
}

export function insertAtCursor(app: App, text: string): void {
	const view = lastMarkdownView(app);
	if (!view) {
		new Notice(t("chat.noNote"));
		return;
	}
	view.editor.replaceSelection(text);
	new Notice(t("chat.inserted", { name: view.file?.basename ?? "" }));
}

/** A file name without the characters that Obsidian or the OS reject. */
export const noteName = (title: string): string =>
	title
		.replace(/[\\/:*?"<>|#^[\]\n]/g, " ")
		.replace(/\s+/g, " ")
		.replace(/^[.\s]+|[.\s]+$/g, "") || "Copilot";

export async function saveAsNote(
	app: App,
	title: string,
	text: string,
): Promise<void> {
	try {
		const source = app.workspace.getActiveFile()?.path ?? "";
		const folder = app.fileManager.getNewFileParent(source);
		const base = normalizePath(`${folder.path}/${noteName(title)}`);
		let path = `${base}.md`;
		for (let n = 1; app.vault.getAbstractFileByPath(path); n++) {
			path = `${base} ${n}.md`;
		}
		const file = await app.vault.create(path, text);
		await app.workspace.getLeaf("tab").openFile(file);
	} catch (error) {
		new Notice(t("chat.noteNotSaved", { message: error.message }));
	}
}
