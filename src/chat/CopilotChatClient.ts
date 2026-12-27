import {
	CopilotClient,
	CopilotSession,
	RuntimeConnection,
} from "@microsoft/copilot-sdk";

export interface ChatModel {
	id: string;
	name: string;
	efforts: string[];
	defaultEffort?: string;
}

export interface ChatClientOptions {
	/** Path of the copilot-runtime executable. */
	executable: string;
	/** Folder for the runtime's own state, including the login. */
	baseDirectory: string;
	version: string;
	extraCACerts?: string;
	enterpriseHostname?: string;
	/** Proxies for a URL as a PAC list; undefined for the runtime's default. */
	resolveProxy: (url: string) => Promise<string | undefined>;
}

export interface Question {
	/** Identifies everything the session already has to know. */
	context: string;
	/** `context` of the question that follows this one. */
	nextContext: string;
	model: string;
	effort?: string;
	systemPrompt: string;
	/** Prompt for a session that knows the context, and for a new one. */
	prompt: string;
	fullPrompt: string;
	signal: AbortSignal;
	onText: (text: string) => void;
}

export interface SignInPrompts {
	openUrl: (url: string) => void;
	showCode: (code: string, url: string) => void;
	/** Ask whether the login may be stored without the system keychain. */
	allowPlaintext: () => Promise<boolean>;
}

type Effort = NonNullable<
	NonNullable<
		Parameters<CopilotClient["createSession"]>[0]["inference"]
	>["reasoningEffort"]
>;

const DAY = 24 * 60 * 60 * 1000;

/** Chat through the official Copilot SDK. The model gets no tools. */
export class CopilotChatClient {
	private client: CopilotClient;
	private live: { session: CopilotSession; context: string } | null = null;
	private flowId: string | null = null;

	constructor(private options: ChatClientOptions) {
		this.client = this.createClient();
	}

	private createClient(): CopilotClient {
		const { options } = this;
		const env: Record<string, string | undefined> = {
			...process.env,
			COPILOT_TELEMETRY_DISABLED: "true",
		};
		// Tokens meant for other tools would take precedence over the login.
		delete env.COPILOT_GITHUB_TOKEN;
		delete env.GH_TOKEN;
		delete env.GITHUB_TOKEN;
		if (options.extraCACerts) {
			env.NODE_EXTRA_CA_CERTS = options.extraCACerts;
		}
		return new CopilotClient({
			mode: "empty",
			clientInfo: {
				applicationName: "obsidian-github-copilot",
				applicationVersion: options.version,
			},
			network: { resolveProxy: ({ url }) => options.resolveProxy(url) },
			runtime: RuntimeConnection.forSpawnedStdio({
				path: options.executable,
				baseDirectory: options.baseDirectory,
				env,
			}),
		});
	}

	async start(): Promise<void> {
		await this.client.start();
		void this.removeOldSessions();
	}

	async isSignedIn(): Promise<boolean> {
		return (await this.client.getAuthStatus()).isAuthenticated;
	}

	/** Sign in with the browser, or with a code to enter on GitHub. */
	async signIn(useCode: boolean, prompts: SignInPrompts): Promise<void> {
		const { authenticate } = this.client.rpc.account;
		const method = useCode ? "device-code" : "web";
		const host = this.options.enterpriseHostname;
		const { flowId } = await authenticate.begin(
			host
				? { kind: "gitHubEnterpriseCloud", host, method }
				: { kind: "gitHub", method },
		);
		this.flowId = flowId;
		try {
			let step = await authenticate.advance({ flowId });
			while (step.kind !== "completed") {
				let allowPlaintext: boolean | undefined;
				switch (step.kind) {
					case "open-url":
						prompts.openUrl(step.url);
						break;
					case "device-code":
						prompts.showCode(step.userCode, step.verificationUri);
						break;
					case "plaintext-consent-required":
						allowPlaintext = await prompts.allowPlaintext();
						break;
					case "failed":
						throw new Error(step.message);
				}
				step = await authenticate.advance({ flowId, allowPlaintext });
			}
		} finally {
			this.flowId = null;
		}
		// The new login is saved but not active yet; a new start picks it up.
		if (!(await this.isSignedIn())) {
			await this.client.stop();
			this.client = this.createClient();
			await this.client.start();
		}
	}

	async cancelSignIn(): Promise<void> {
		if (!this.flowId) return;
		await this.client.rpc.account.authenticate.cancel({
			flowId: this.flowId,
		});
	}

	async signOut(): Promise<void> {
		await this.closeSession();
		await this.client.rpc.account.logoutCurrent();
	}

	async listModels(): Promise<ChatModel[]> {
		const models = await this.client.listModels();
		return models
			.filter(({ policy }) => policy?.state !== "disabled")
			.map((model) => ({
				id: model.id,
				name: model.name,
				efforts: model.supportedReasoningEfforts ?? [],
				defaultEffort: model.defaultReasoningEffort,
			}));
	}

	/**
	 * Ask a question and return the whole answer. When the signal is aborted
	 * the answer so far is returned.
	 */
	async ask(question: Question): Promise<string> {
		const { signal, onText } = question;
		const known = this.live?.context === question.context;
		if (!known) {
			await this.closeSession();
			if (signal.aborted) return "";
			const session = await this.client.createSession({
				model: question.model,
				systemMessage: {
					mode: "replace",
					content: question.systemPrompt,
				},
				tools: { availableTools: [] },
				events: { streaming: true },
				inference: {
					reasoningEffort: question.effort as Effort | undefined,
				},
			});
			this.live = { session, context: question.context };
		}
		const { session } = this.live!;

		// One answer can consist of several messages.
		const parts = new Map<string, string>();
		const text = () => [...parts.values()].filter(Boolean).join("\n\n");
		let unsubscribe = () => {};
		let onAbort = () => {};
		try {
			await new Promise<void>((resolve, reject) => {
				unsubscribe = session.on((event) => {
					if (signal.aborted) return;
					switch (event.type) {
						case "assistant.message_delta": {
							const { messageId, deltaContent } = event.data;
							parts.set(
								messageId,
								(parts.get(messageId) ?? "") + deltaContent,
							);
							onText(text());
							break;
						}
						case "assistant.message":
							parts.set(event.data.messageId, event.data.content);
							onText(text());
							break;
						case "session.error":
							reject(new Error(event.data.message));
							break;
						case "session.idle":
							resolve();
							break;
					}
				});
				onAbort = () => {
					session.abort().catch(() => {});
					resolve();
				};
				signal.addEventListener("abort", onAbort);
				if (signal.aborted) return onAbort();
				session
					.send({
						prompt: known ? question.prompt : question.fullPrompt,
					})
					.catch(reject);
			});
		} catch (error) {
			await this.closeSession();
			throw error;
		} finally {
			unsubscribe();
			signal.removeEventListener("abort", onAbort);
		}
		if (signal.aborted) await this.closeSession();
		else this.live = { session, context: question.nextContext };
		return text();
	}

	async stop(): Promise<void> {
		await this.closeSession();
		await this.client.stop();
	}

	/** End the current session and delete the runtime's copy of it. */
	private async closeSession(): Promise<void> {
		const live = this.live;
		this.live = null;
		if (!live) return;
		try {
			await live.session.disconnect();
			await this.client.deleteSession(live.session.sessionId);
		} catch {
			// The runtime is gone; removeOldSessions deletes it later.
		}
	}

	/** Delete sessions left behind when Obsidian was closed. */
	private async removeOldSessions(): Promise<void> {
		try {
			for (const session of await this.client.listSessions()) {
				if (Date.now() - session.modifiedTime.getTime() > DAY) {
					await this.client.deleteSession(session.sessionId);
				}
			}
		} catch {
			// Only housekeeping; it is tried again at the next start.
		}
	}
}
