import { join } from "path";
import { Notice } from "obsidian";

import Logger from "../helpers/Logger";
import Vault from "../helpers/Vault";
import { resolveSystemProxy, toPacResult } from "../helpers/proxy";
import { t } from "../i18n";
import type CopilotPlugin from "../main";
import { InstallStatus, installWithNotice } from "../runtime/download";
import { dataFolder, isInstalled } from "../runtime/install";
import { CHAT_RUNTIME } from "../runtime/packages";
import { ChatModel, CopilotChatClient } from "./CopilotChatClient";
import {
	ChatMessage,
	Conversation,
	LinkedNote,
	createConversation,
	createMessage,
	loadHistory,
	promptText,
	promptWithHistory,
	saveHistory,
} from "./conversations";

export type SignInStep =
	| { kind: "waiting" }
	| { kind: "browser"; url: string }
	| { kind: "code"; code: string; url: string }
	| { kind: "plaintext"; answer: (allow: boolean) => void };

export interface ChatState {
	status:
		| "setup"
		| "starting"
		| "signedOut"
		| "signingIn"
		| "ready"
		| "error";
	/** Explains the "signedOut" and "error" states. */
	statusMessage: string;
	/** Progress while the runtime is downloaded. */
	download: InstallStatus | null;
	signInStep: SignInStep;
	models: ChatModel[];
	conversations: Conversation[];
	activeConversationId: string | null;
	/** Notes and selections that go along with the next message. */
	attachments: LinkedNote[];
	/** The answer that is being written. */
	answer: { conversationId: string; text: string } | null;
}

const errorMessage = (error: unknown) =>
	error instanceof Error ? error.message : String(error);

/** State and actions of the chat, shared by all chat views. */
class ChatStore {
	private state: ChatState;
	private listeners = new Set<() => void>();
	private client: CopilotChatClient | null = null;
	private abort: AbortController | null = null;
	private saving: Promise<void> = Promise.resolve();
	private historyLoaded: Promise<void>;
	private activeConfig: string;

	constructor(private plugin: CopilotPlugin) {
		this.state = {
			status: isInstalled(CHAT_RUNTIME) ? "starting" : "setup",
			statusMessage: "",
			download: null,
			signInStep: { kind: "waiting" },
			models: [],
			conversations: [],
			activeConversationId: null,
			attachments: [],
			answer: null,
		};
		this.activeConfig = this.config();
		this.historyLoaded = this.loadConversations();
	}

	getState = (): ChatState => this.state;

	subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	};

	private set(change: Partial<ChatState>): void {
		this.state = { ...this.state, ...change };
		this.listeners.forEach((listener) => listener());
	}

	get activeConversation(): Conversation | undefined {
		const { conversations, activeConversationId } = this.state;
		return conversations.find(({ id }) => id === activeConversationId);
	}

	/** The model for the next message. */
	get model(): ChatModel | undefined {
		const { models } = this.state;
		const { chatModel } = this.plugin.settings;
		return (
			models.find(({ id }) => id === chatModel) ??
			models.find(({ id }) => id === "auto") ??
			models[0]
		);
	}

	get effort(): string | undefined {
		const { chatEffort } = this.plugin.settings;
		return this.model?.efforts.includes(chatEffort)
			? chatEffort
			: undefined;
	}

	/** Start the chat runtime when a view needs it. */
	async open(): Promise<void> {
		if (this.client || !isInstalled(CHAT_RUNTIME)) return;
		await this.start();
	}

	/** Start the chat runtime and download it first when it is missing. */
	async start(): Promise<void> {
		if (this.client) return;
		this.set({ status: "starting", statusMessage: "" });
		this.activeConfig = this.config();
		let client: CopilotChatClient | null = null;
		const config = this.activeConfig;
		try {
			const executable = await installWithNotice(
				CHAT_RUNTIME,
				t("chat.downloading"),
				(download) => this.set({ download }),
			);
			if (this.client || config !== this.activeConfig) return;
			const { settings, manifest } = this.plugin;
			client = new CopilotChatClient({
				executable,
				baseDirectory: join(dataFolder(), "chat"),
				version: manifest.version,
				extraCACerts: settings.extraCACerts.trim(),
				enterpriseHostname: settings.githubEnterpriseHostname,
				resolveProxy: async (url) => {
					const proxy = this.plugin.settings.proxy.trim();
					return proxy ? toPacResult(proxy) : resolveSystemProxy(url);
				},
			});
			this.client = client;
			await client.start();
			await this.refreshAccount();
		} catch (error) {
			if (client && this.client !== client) return;
			this.client = null;
			void client?.stop().catch(() => {});
			this.fail(error);
		}
	}

	/** Restart the runtime when settings it only reads at start changed. */
	async applySettings(): Promise<void> {
		if (this.config() === this.activeConfig) return;
		this.activeConfig = this.config();
		if (!this.client) return;
		await this.close();
		await this.start();
	}

	async close(): Promise<void> {
		this.stop();
		const client = this.client;
		this.client = null;
		this.activeConfig = "";
		await client?.stop().catch(() => {});
	}

	private config(): string {
		const { extraCACerts, githubEnterpriseHostname } = this.plugin.settings;
		return JSON.stringify([extraCACerts, githubEnterpriseHostname]);
	}

	private fail(error: unknown): void {
		Logger.getInstance().error(`Chat: ${errorMessage(error)}`);
		this.set({ status: "error", statusMessage: errorMessage(error) });
	}

	private async refreshAccount(): Promise<void> {
		if (!this.client) return;
		if (!(await this.client.isSignedIn())) {
			this.set({ status: "signedOut" });
			return;
		}
		const models = await this.client.listModels();
		this.set({ status: "ready", statusMessage: "", models });
	}

	async signIn(useCode = false): Promise<void> {
		const { client } = this;
		if (!client) return;
		this.set({
			status: "signingIn",
			statusMessage: "",
			signInStep: { kind: "waiting" },
		});
		try {
			await client.signIn(useCode, {
				openUrl: (url) => {
					this.set({ signInStep: { kind: "browser", url } });
					window.open(url);
				},
				showCode: (code, url) =>
					this.set({ signInStep: { kind: "code", code, url } }),
				allowPlaintext: () =>
					new Promise((answer) =>
						this.set({ signInStep: { kind: "plaintext", answer } }),
					),
			});
		} catch (error) {
			if (client !== this.client) return;
			// After a cancel there is nothing left to explain.
			const cancelled = this.state.status !== "signingIn";
			this.set({
				status: "signedOut",
				statusMessage: cancelled ? "" : errorMessage(error),
			});
			return;
		}
		await this.refreshAccount().catch((error) => this.fail(error));
	}

	async cancelSignIn(): Promise<void> {
		const { signInStep } = this.state;
		this.set({ status: "signedOut", statusMessage: "" });
		if (signInStep.kind === "plaintext") signInStep.answer(false);
		await this.client?.cancelSignIn().catch(() => {});
	}

	async signOut(): Promise<void> {
		if (!this.client) {
			new Notice(t("chat.notRunning"));
			return;
		}
		this.stop();
		try {
			await this.client.signOut();
			new Notice(t("agent.signedOut"));
			await this.refreshAccount();
		} catch (error) {
			new Notice(errorMessage(error));
		}
	}

	async setModel(id: string): Promise<void> {
		this.plugin.settings.chatModel = id;
		this.set({});
		await this.plugin.saveSettings();
	}

	async setEffort(effort: string): Promise<void> {
		this.plugin.settings.chatEffort = effort;
		this.set({});
		await this.plugin.saveSettings();
	}

	attach(note: LinkedNote): void {
		const others = this.state.attachments.filter(
			({ path, filename }) =>
				path !== note.path || filename !== note.filename,
		);
		this.set({ attachments: [...others, note] });
	}

	detach(note: LinkedNote): void {
		this.set({
			attachments: this.state.attachments.filter((item) => item !== note),
		});
	}

	newConversation(): void {
		this.selectConversation(null);
	}

	selectConversation(activeConversationId: string | null): void {
		this.set({ activeConversationId });
		void this.save();
	}

	deleteConversation(id: string): void {
		const { conversations, activeConversationId, answer } = this.state;
		if (answer?.conversationId === id) this.stop();
		this.set({
			conversations: conversations.filter((item) => item.id !== id),
			activeConversationId:
				activeConversationId === id ? null : activeConversationId,
		});
		void this.save();
	}

	deleteAllConversations(): void {
		this.stop();
		this.set({ conversations: [], activeConversationId: null });
		void this.save();
	}

	/** Send a message together with the attachments and the given notes. */
	async send(content: string, notes: LinkedNote[] = []): Promise<void> {
		if (this.state.answer || !this.model) return;
		const linked = [...this.state.attachments, ...notes].filter(
			(note, index, all) =>
				all.findIndex(
					({ path, filename }) =>
						path === note.path && filename === note.filename,
				) === index,
		);
		let conversation = this.activeConversation;
		if (!conversation) {
			conversation = createConversation(content);
			this.set({
				conversations: [conversation, ...this.state.conversations],
				activeConversationId: conversation.id,
			});
		}
		this.setMessages(conversation.id, [
			...conversation.messages,
			createMessage("user", content, linked),
		]);
		this.set({ attachments: [] });
		await this.answerLast(conversation.id);
	}

	/** Answer the last message of the user again. */
	async regenerate(): Promise<void> {
		const conversation = this.activeConversation;
		if (!conversation || this.state.answer) return;
		const { messages } = conversation;
		const last = messages.map(({ role }) => role).lastIndexOf("user");
		if (last < 0) return;
		this.setMessages(conversation.id, messages.slice(0, last + 1));
		await this.answerLast(conversation.id);
	}

	/** Change a message of the user and continue from there. */
	async editMessage(id: string, content: string): Promise<void> {
		const conversation = this.activeConversation;
		if (!conversation || this.state.answer) return;
		const index = conversation.messages.findIndex((item) => item.id === id);
		if (index < 0) return;
		const { linkedNotes } = conversation.messages[index];
		this.setMessages(conversation.id, [
			...conversation.messages.slice(0, index),
			createMessage("user", content, linkedNotes),
		]);
		await this.answerLast(conversation.id);
	}

	/** Stop the answer that is being written and keep what is there. */
	stop(): void {
		this.abort?.abort();
	}

	private async answerLast(conversationId: string): Promise<void> {
		const { client, model } = this;
		const conversation = this.state.conversations.find(
			({ id }) => id === conversationId,
		);
		if (!client || !model || !conversation) return;
		const history = conversation.messages.slice(0, -1);
		const message = conversation.messages[conversation.messages.length - 1];
		const reply = createMessage("assistant", "");
		const { systemPrompt } = this.plugin.settings;
		const { effort } = this;
		const context = (messages: ChatMessage[]) =>
			JSON.stringify([
				conversationId,
				model.id,
				effort,
				systemPrompt,
				...messages.map(({ id }) => id),
			]);

		const abort = new AbortController();
		this.abort = abort;
		this.set({ answer: { conversationId, text: "" } });
		try {
			reply.content = await client.ask({
				context: context(history),
				nextContext: context([...history, message, reply]),
				model: model.id,
				effort,
				systemPrompt,
				prompt: promptText(message),
				fullPrompt: promptWithHistory(history, message),
				signal: abort.signal,
				onText: (text) =>
					this.set({ answer: { conversationId, text } }),
			});
			if (abort.signal.aborted) reply.error = t("chat.stopped");
			else if (!reply.content) reply.error = t("chat.emptyAnswer");
		} catch (error) {
			reply.content = this.state.answer?.text ?? "";
			reply.error = errorMessage(error);
		}
		this.abort = null;
		const current = this.state.conversations.find(
			({ id }) => id === conversationId,
		);
		if (current) {
			this.setMessages(conversationId, [...current.messages, reply]);
		}
		this.set({ answer: null });
	}

	private setMessages(id: string, messages: ChatMessage[]): void {
		this.set({
			conversations: this.state.conversations.map((item) =>
				item.id === id
					? { ...item, messages, updatedAt: Date.now() }
					: item,
			),
		});
		void this.save();
	}

	private historyPath(): string {
		return join(Vault.getPluginPath(this.plugin.app), "conversations.json");
	}

	private async loadConversations(): Promise<void> {
		try {
			const saved = await loadHistory(this.historyPath());
			this.set({
				conversations: [
					...this.state.conversations,
					...saved.conversations,
				],
				activeConversationId:
					this.state.activeConversationId ??
					saved.activeConversationId,
			});
		} catch (error) {
			new Notice(
				t("chat.historyUnreadable", { message: errorMessage(error) }),
				10000,
			);
		}
	}

	private save(): Promise<void> {
		this.saving = this.saving.then(async () => {
			// Saving earlier would replace the file with an empty history.
			await this.historyLoaded;
			const { conversations, activeConversationId } = this.state;
			try {
				await saveHistory(this.historyPath(), {
					conversations,
					activeConversationId,
				});
			} catch (error) {
				new Notice(
					t("chat.historyNotSaved", { message: errorMessage(error) }),
				);
			}
		});
		return this.saving;
	}
}

export default ChatStore;
