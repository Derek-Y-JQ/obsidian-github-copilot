import { ChildProcessWithoutNullStreams, spawn } from "child_process";
import { existsSync } from "fs";
import { join } from "path";
import { pathToFileURL } from "url";
import { Notice } from "obsidian";

import type CopilotPlugin from "../main";
import AuthModal from "../modal/AuthModal";
import Logger from "../helpers/Logger";
import Vault from "../helpers/Vault";
import { systemProxy } from "../helpers/proxy";
import { t } from "../i18n";
import Documents from "./Documents";
import JsonRpc from "./JsonRpc";
import { installWithNotice } from "../runtime/download";
import { LANGUAGE_SERVER } from "../runtime/packages";

export interface CompletionItem {
	insertText: string;
	range?: {
		start: { line: number; character: number };
		end: { line: number; character: number };
	};
	command?: { command: string; arguments?: unknown[] };
}

export interface SignInResult {
	status?: string;
	user?: string;
	userCode?: string;
	verificationUri?: string;
	command?: { command: string; arguments?: unknown[] };
}

export type AgentState =
	| "stopped"
	| "starting"
	| "ready"
	| "signedOut"
	| "error";

interface Connection {
	process: ChildProcessWithoutNullStreams;
	rpc: JsonRpc;
	documents: Documents;
}

const EDITOR = { name: "Obsidian", version: "1.0.0" };

class CopilotAgent {
	state: AgentState = "stopped";
	stateMessage = "";
	private connection: Connection | null = null;
	private queue: Promise<void> = Promise.resolve();
	private activeConfig = "";
	private log = Logger.getInstance();

	constructor(private plugin: CopilotPlugin) {}

	/** Start, stop or restart the server so that it matches the settings. */
	refresh(force = false): Promise<void> {
		const run = async () => {
			const settings = this.plugin.settings;
			const config = settings.enabled
				? JSON.stringify([
						settings.proxy,
						settings.extraCACerts,
						settings.githubEnterpriseHostname,
						settings.serverPath,
					])
				: "";
			if (!force && config === this.activeConfig) return;
			this.kill();
			this.activeConfig = config;
			if (!config) return this.setState("stopped");
			try {
				await this.start();
			} catch (error) {
				this.kill();
				// Let the next refresh try again.
				this.activeConfig = "";
				const message =
					error instanceof Error ? error.message : String(error);
				this.setState("error", message);
				new Notice(t("agent.startFailed", { message }), 10000);
			}
		};
		this.queue = this.queue.then(run, run);
		return this.queue;
	}

	stop(): void {
		this.activeConfig = "";
		this.kill();
	}

	get ready(): boolean {
		return this.state === "ready" && this.connection !== null;
	}

	focus(path: string, text: string): void {
		this.connection?.documents.focus(this.absolutePath(path), text);
	}

	close(path: string): void {
		this.connection?.documents.close(this.absolutePath(path));
	}

	async complete(
		path: string,
		text: string,
		position: { line: number; character: number },
		manual: boolean,
		signal: AbortSignal,
	): Promise<CompletionItem[]> {
		if (!this.connection) return [];
		const { rpc, documents } = this.connection;
		const tabSize = Vault.getTabSize(this.plugin.app);
		this.plugin.statusBar?.setBusy(true);
		try {
			const result = await rpc.request<{ items?: CompletionItem[] }>(
				"textDocument/inlineCompletion",
				{
					textDocument: documents.sync(this.absolutePath(path), text),
					position,
					context: { triggerKind: manual ? 1 : 2 },
					formattingOptions: { tabSize, insertSpaces: true },
				},
				signal,
			);
			return result?.items ?? [];
		} finally {
			this.plugin.statusBar?.setBusy(false);
		}
	}

	didShow(item: CompletionItem): void {
		this.connection?.rpc.notify("textDocument/didShowCompletion", { item });
	}

	didAccept(item: CompletionItem): void {
		if (!item.command) return;
		this.connection?.rpc
			.request("workspace/executeCommand", item.command)
			.catch((error) => this.log.log(`Accept not recorded: ${error}`));
	}

	didPartiallyAccept(item: CompletionItem, acceptedLength: number): void {
		this.connection?.rpc.notify(
			"textDocument/didPartiallyAcceptCompletion",
			{
				item,
				acceptedLength,
			},
		);
	}

	async signIn(): Promise<void> {
		if (!this.connection) {
			new Notice(t("agent.notRunning"));
			return;
		}
		try {
			const result =
				await this.connection.rpc.request<SignInResult>("signIn");
			if (result.userCode) {
				new AuthModal(this.plugin, result).open();
			} else {
				await this.checkStatus();
				new Notice(t("agent.alreadySignedIn"));
			}
		} catch (error) {
			new Notice(t("agent.signInFailed", { message: error.message }));
		}
	}

	/** Open the browser and wait until the user has entered the code. */
	async finishSignIn(result: SignInResult): Promise<boolean> {
		if (!this.connection || !result.command) return false;
		await this.connection.rpc.request(
			"workspace/executeCommand",
			result.command,
		);
		return this.checkStatus();
	}

	async signOut(): Promise<void> {
		if (!this.connection) {
			new Notice(t("agent.notRunning"));
			return;
		}
		await this.connection.rpc.request("signOut");
		this.setState("signedOut");
		new Notice(t("agent.signedOut"));
	}

	private absolutePath(path: string): string {
		return join(Vault.getBasePath(this.plugin.app), path);
	}

	private setState(state: AgentState, message = ""): void {
		this.state = state;
		this.stateMessage = message;
		this.plugin.statusBar?.update();
	}

	private kill(): void {
		const connection = this.connection;
		this.connection = null;
		connection?.rpc.close();
		connection?.process.kill();
	}

	private async serverPath(): Promise<string> {
		const custom = this.plugin.settings.serverPath.trim();
		if (custom) {
			if (!existsSync(custom)) {
				throw new Error(t("agent.serverMissing", { path: custom }));
			}
			return custom;
		}
		return installWithNotice(
			LANGUAGE_SERVER,
			t("agent.downloading"),
			(status) => this.setState("starting", status?.text),
		);
	}

	private async start(): Promise<void> {
		this.setState("starting");
		const { settings, app } = this.plugin;
		const executable = await this.serverPath();
		const certificates = settings.extraCACerts?.trim();
		const child = spawn(executable, ["--stdio"], {
			env: {
				...process.env,
				...(certificates ? { NODE_EXTRA_CA_CERTS: certificates } : {}),
			},
		});
		const rpc = new JsonRpc(child.stdout, child.stdin, (message) =>
			this.log.error(message),
		);
		const connection = {
			process: child,
			rpc,
			documents: new Documents(rpc),
		};
		this.connection = connection;

		child.stderr.on("data", (data) => this.log.log(`server: ${data}`));
		child.on("error", (error) => rpc.close(error));
		child.on("exit", (code) => {
			rpc.close(new Error(`Language server exited (${code})`));
			if (this.connection !== connection) return;
			this.connection = null;
			this.activeConfig = "";
			this.setState("error", t("agent.exited"));
			new Notice(t("agent.exited"));
		});

		rpc.on("window/showDocument", ({ uri }) => {
			window.open(uri);
			return { success: true };
		});
		rpc.on("window/showMessageRequest", ({ message }) => {
			new Notice(message);
			return null;
		});
		rpc.on("window/logMessage", ({ message }) => this.log.log(message));
		rpc.on("workspace/configuration", ({ items }) => items.map(() => null));
		rpc.on("didChangeStatus", ({ kind, message }) => {
			this.log.log(`status: ${kind} ${message}`);
			if (this.state === "ready") {
				this.stateMessage = kind === "Normal" ? "" : message;
				this.plugin.statusBar?.update();
			}
		});

		const base = Vault.getBasePath(app);
		await rpc.request("initialize", {
			processId: process.pid,
			capabilities: {
				workspace: { workspaceFolders: true },
				window: { showDocument: { support: true } },
			},
			workspaceFolders: [
				{ name: app.vault.getName(), uri: pathToFileURL(base).href },
			],
			initializationOptions: {
				editorInfo: EDITOR,
				editorPluginInfo: {
					name: "obsidian-github-copilot",
					version: this.plugin.manifest.version,
				},
			},
		});
		rpc.notify("initialized");

		const hostname = settings.githubEnterpriseHostname;
		const proxy =
			settings.proxy.trim() ||
			(await systemProxy("https://api.githubcopilot.com"));
		rpc.notify("workspace/didChangeConfiguration", {
			settings: {
				telemetry: { telemetryLevel: "off" },
				...(proxy ? { http: { proxy } } : {}),
				...(hostname
					? { "github-enterprise": { uri: `https://${hostname}` } }
					: {}),
			},
		});

		if (await this.checkStatus()) {
			const file = app.workspace.getActiveFile();
			if (file && this.plugin.canComplete(file)) {
				this.focus(file.path, await app.vault.cachedRead(file));
			}
		} else {
			await this.signIn();
		}
	}

	private async checkStatus(): Promise<boolean> {
		if (!this.connection) return false;
		const { status } = await this.connection.rpc.request<{
			status: string;
		}>("checkStatus", { localChecksOnly: false });
		const signedIn = status === "OK" || status === "MaybeOK";
		this.setState(
			signedIn ? "ready" : "signedOut",
			status === "NotAuthorized" ? t("agent.notAuthorized") : "",
		);
		return signedIn;
	}
}

export default CopilotAgent;
