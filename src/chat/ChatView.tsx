import { StrictMode } from "react";
import { Root, createRoot } from "react-dom/client";
import { ItemView, WorkspaceLeaf } from "obsidian";
import type CopilotPlugin from "../main";
import Chat from "./components/Chat";
import { PluginContext } from "./context";

export const CHAT_VIEW_TYPE = "github-copilot-chat-view";

export default class ChatView extends ItemView {
	private root: Root | null = null;

	constructor(
		leaf: WorkspaceLeaf,
		private plugin: CopilotPlugin,
	) {
		super(leaf);
	}

	getViewType(): string {
		return CHAT_VIEW_TYPE;
	}

	getIcon(): string {
		return "bot-message-square";
	}

	getDisplayText(): string {
		return "Copilot Chat";
	}

	async onOpen(): Promise<void> {
		this.contentEl.addClass("copilot-chat");
		this.root = createRoot(this.contentEl);
		this.root.render(
			<StrictMode>
				<PluginContext.Provider value={this.plugin}>
					<Chat />
				</PluginContext.Provider>
			</StrictMode>,
		);
		void this.plugin.chat.open();
	}

	async onClose(): Promise<void> {
		this.root?.unmount();
		this.root = null;
	}
}
