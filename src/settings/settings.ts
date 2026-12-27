export type Hotkeys = {
	accept: string;
	cancel: string;
	request: string;
	partial: string;
	next: string;
	disable: string;
};

export type ChatHotkeys = {
	newConversation: string;
	conversationHistory: string;
	deleteConversation: string;
	focusInput: string;
	focusModelSelector: string;
};

export interface CopilotPluginSettings {
	enabled: boolean;
	hotkeys: Hotkeys;
	chatHotkeys: ChatHotkeys;
	suggestionDelay: number;
	debug: boolean;
	onlyOnHotkey: boolean;
	onlyInCodeBlock: boolean;
	exclude: string[];
	proxy: string;
	serverPath: string;
	/** Model of new messages; empty until the account's models are known. */
	chatModel: string;
	/** Reasoning effort; empty for the model's default. */
	chatEffort: string;
	systemPrompt: string;
	invertEnterSendBehavior: boolean;
	extraCACerts: string;
	githubEnterpriseHostname: string;
	enableMarkdownRendering: boolean;
	openChatOnStartup: boolean;
}

export const DEFAULT_SETTINGS: CopilotPluginSettings = {
	enabled: true,
	hotkeys: {
		accept: "Tab",
		cancel: "Escape",
		request: "Mod-Shift-/",
		partial: "Mod-Shift-.",
		next: "Mod-Shift-ArrowDown",
		disable: "Mod-Shift-ArrowRight",
	},
	chatHotkeys: {
		newConversation: "alt+n",
		conversationHistory: "alt+h",
		deleteConversation: "alt+d",
		focusInput: "alt+m",
		focusModelSelector: "alt+shift+m",
	},
	suggestionDelay: 500,
	debug: false,
	onlyOnHotkey: false,
	onlyInCodeBlock: false,
	exclude: [],
	proxy: "",
	serverPath: "",
	chatModel: "",
	chatEffort: "",
	systemPrompt:
		"You are GitHub Copilot, an AI assistant. You are helping the user with their tasks in Obsidian.",
	invertEnterSendBehavior: false,
	extraCACerts: "",
	githubEnterpriseHostname: "",
	enableMarkdownRendering: true,
	openChatOnStartup: true,
};

type SavedSettings = Partial<CopilotPluginSettings> & {
	chatSettings?: { selectedModel?: { value?: string } };
};

/** Merge saved data with the defaults, converting settings of version 1.x. */
export function loadSettings(
	saved: SavedSettings | null,
): CopilotPluginSettings {
	const defaults = structuredClone(DEFAULT_SETTINGS);
	const data: SavedSettings = structuredClone(saved ?? {});

	const hotkeys = { ...defaults.hotkeys, ...data.hotkeys };
	for (const name of Object.keys(hotkeys) as (keyof Hotkeys)[]) {
		// The old defaults used Cmd, which is the Windows key outside macOS.
		if (hotkeys[name] === defaults.hotkeys[name].replace("Mod-", "Cmd-")) {
			hotkeys[name] = defaults.hotkeys[name];
		}
	}

	const settings: CopilotPluginSettings = {
		...defaults,
		chatModel: data.chatSettings?.selectedModel?.value ?? "",
	};
	for (const key of Object.keys(
		defaults,
	) as (keyof CopilotPluginSettings)[]) {
		if (typeof data[key] === typeof defaults[key]) {
			Object.assign(settings, { [key]: data[key] });
		}
	}
	settings.hotkeys = hotkeys;
	settings.chatHotkeys = { ...defaults.chatHotkeys, ...data.chatHotkeys };
	if (!(settings.suggestionDelay >= 0)) {
		settings.suggestionDelay = defaults.suggestionDelay;
	}
	return settings;
}

/** Strip the protocol and trailing slashes from a host the user entered. */
export const normalizeHostname = (hostname: string): string =>
	hostname
		.trim()
		.replace(/^https?:\/\//, "")
		.replace(/\/+$/, "");
