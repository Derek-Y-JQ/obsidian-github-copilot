import { pathToFileURL } from "url";
import JsonRpc from "./JsonRpc";

export interface DocumentId {
	uri: string;
	version: number;
}

/** Keeps the language server's copy of the open notes up to date. */
export default class Documents {
	private open = new Map<string, { version: number; text: string }>();

	constructor(private rpc: JsonRpc) {}

	sync(absolutePath: string, text: string): DocumentId {
		const uri = pathToFileURL(absolutePath).href;
		const current = this.open.get(uri);
		if (!current) {
			this.open.set(uri, { version: 0, text });
			this.rpc.notify("textDocument/didOpen", {
				textDocument: { uri, languageId: "markdown", version: 0, text },
			});
			return { uri, version: 0 };
		}
		if (current.text !== text) {
			current.text = text;
			current.version++;
			this.rpc.notify("textDocument/didChange", {
				textDocument: { uri, version: current.version },
				contentChanges: [{ text }],
			});
		}
		return { uri, version: current.version };
	}

	focus(absolutePath: string, text: string): void {
		const { uri } = this.sync(absolutePath, text);
		this.rpc.notify("textDocument/didFocus", { textDocument: { uri } });
	}

	close(absolutePath: string): void {
		const uri = pathToFileURL(absolutePath).href;
		if (!this.open.delete(uri)) return;
		this.rpc.notify("textDocument/didClose", { textDocument: { uri } });
	}
}
