import { Extension } from "@codemirror/state";
import { Plugin, TFile } from "obsidian";

import CopilotAgent from "./copilot/CopilotAgent";
import ChatStore from "./chat/ChatStore";
import ChatView, { CHAT_VIEW_TYPE } from "./chat/ChatView";
import { currentSelection } from "./chat/noteActions";
import { inlineSuggestions } from "./extensions";
import Logger from "./helpers/Logger";
import Vault from "./helpers/Vault";
import { t } from "./i18n";
import CopilotPluginSettingTab from "./settings/CopilotPluginSettingTab";
import { CopilotPluginSettings, loadSettings } from "./settings/settings";
import { removeLegacyFiles } from "./runtime/install";
import StatusBar from "./status/StatusBar";

export default class CopilotPlugin extends Plugin {
	declare settings: CopilotPluginSettings;
	statusBar: StatusBar | null = null;
	copilotAgent: CopilotAgent;
	chat: ChatStore;
	private editorExtensions: Extension[] = [];
	private activeHotkeys = "";

	async onload() {
		this.settings = loadSettings(await this.loadData());
		Logger.getInstance().setDebug(this.settings.debug);

		this.copilotAgent = new CopilotAgent(this);
		this.chat = new ChatStore(this);
		this.statusBar = new StatusBar(this);
		this.addSettingTab(new CopilotPluginSettingTab(this.app, this));

		this.updateHotkeys();
		this.registerEditorExtension(this.editorExtensions);
		this.registerEvent(
			this.app.workspace.on("file-open", (file) => this.onFileOpen(file)),
		);
		this.registerEvent(
			this.app.vault.on("delete", ({ path }) =>
				this.copilotAgent.close(path),
			),
		);
		this.registerEvent(
			this.app.vault.on("rename", (_file, oldPath) =>
				this.copilotAgent.close(oldPath),
			),
		);

		this.registerView(CHAT_VIEW_TYPE, (leaf) => new ChatView(leaf, this));
		this.addCommand({
			id: "open-copilot-chat",
			name: t("command.openChat"),
			callback: () => this.openChat(),
		});
		this.addCommand({
			id: "chat-about-selection",
			name: t("command.chatSelection"),
			editorCheckCallback: (checking, editor) => {
				if (!editor.somethingSelected()) return false;
				if (!checking) {
					const selection = currentSelection(this.app);
					if (selection) this.chat.attach(selection);
					void this.openChat();
				}
				return true;
			},
		});
		this.addCommand({
			id: "toggle-completions",
			name: t("command.toggle"),
			callback: () => this.toggleCompletions(),
		});
		this.addCommand({
			id: "sign-in",
			name: t("command.signIn"),
			callback: () => this.copilotAgent.signIn(),
		});

		this.app.workspace.onLayoutReady(() => {
			void this.copilotAgent.refresh();
			void removeLegacyFiles(Vault.getPluginPath(this.app));
			if (this.settings.openChatOnStartup) void this.openChat(false);
		});
	}

	onunload() {
		this.copilotAgent?.stop();
		void this.chat?.close();
		this.statusBar = null;
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}

	/** Make the running plugin follow changed settings. */
	async applySettings(): Promise<void> {
		Logger.getInstance().setDebug(this.settings.debug);
		if (this.updateHotkeys()) this.app.workspace.updateOptions();
		await Promise.all([
			this.copilotAgent.refresh(),
			this.chat.applySettings(),
		]);
	}

	async toggleCompletions(): Promise<void> {
		this.settings.enabled = !this.settings.enabled;
		await this.saveSettings();
		await this.applySettings();
	}

	/** Whether completions may read a file. */
	canComplete(file: TFile): boolean {
		return !Vault.isFileExcluded(file.path, this.settings.exclude);
	}

	async openChat(reveal = true): Promise<void> {
		const { workspace } = this.app;
		let leaf = workspace.getLeavesOfType(CHAT_VIEW_TYPE)[0];
		if (!leaf) {
			const created = workspace.getRightLeaf(false);
			if (!created) return;
			leaf = created;
			await leaf.setViewState({ type: CHAT_VIEW_TYPE, active: reveal });
		}
		if (reveal) await workspace.revealLeaf(leaf);
	}

	private updateHotkeys(): boolean {
		const hotkeys = JSON.stringify(this.settings.hotkeys);
		if (hotkeys === this.activeHotkeys) return false;
		this.activeHotkeys = hotkeys;
		this.editorExtensions.length = 0;
		this.editorExtensions.push(inlineSuggestions(this));
		return true;
	}

	private async onFileOpen(file: TFile | null): Promise<void> {
		if (!file || file.extension !== "md" || !this.canComplete(file)) return;
		if (!this.copilotAgent.ready) return;
		this.copilotAgent.focus(
			file.path,
			await this.app.vault.cachedRead(file),
		);
	}
}
