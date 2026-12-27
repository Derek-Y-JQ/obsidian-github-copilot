import {
	App,
	FuzzySuggestModal,
	Platform,
	PluginSettingTab,
	Setting,
	SettingDefinitionItem,
	SettingGroupItem,
	debounce,
} from "obsidian";

import type CopilotPlugin from "../main";
import { t, TranslationKey } from "../i18n";
import { hotkeyFromEvent, HotkeyFormat } from "./hotkeys";
import {
	ChatHotkeys,
	CopilotPluginSettings,
	DEFAULT_SETTINGS,
	Hotkeys,
	normalizeHostname,
} from "./settings";

class ExcludeModal extends FuzzySuggestModal<string> {
	constructor(
		app: App,
		private excluded: string[],
		private onChoose: (path: string) => void,
	) {
		super(app);
		this.setPlaceholder(t("settings.exclude.placeholder"));
	}

	getItems(): string[] {
		return this.app.vault
			.getAllLoadedFiles()
			.map(({ path }) => path)
			.filter((path) => path !== "/" && !this.excluded.includes(path));
	}

	getItemText(path: string): string {
		return path;
	}

	onChooseItem(path: string): void {
		this.onChoose(path);
	}
}

const INLINE_HOTKEYS: (keyof Hotkeys)[] = [
	"accept",
	"partial",
	"next",
	"cancel",
	"request",
	"disable",
];

const CHAT_HOTKEYS: (keyof ChatHotkeys)[] = [
	"newConversation",
	"conversationHistory",
	"deleteConversation",
	"focusInput",
	"focusModelSelector",
];

class CopilotPluginSettingTab extends PluginSettingTab {
	icon = "bot-message-square";
	private apply = debounce(
		() => void this.plugin.applySettings(),
		1000,
		true,
	);

	constructor(
		app: App,
		private plugin: CopilotPlugin,
	) {
		super(app, plugin);
	}

	getControlValue(key: string): unknown {
		return this.plugin.settings[key as keyof CopilotPluginSettings];
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		const next =
			key === "githubEnterpriseHostname"
				? normalizeHostname(String(value))
				: value;
		Object.assign(this.plugin.settings, { [key]: next });
		await this.plugin.saveSettings();
		this.apply();
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		const { exclude } = this.plugin.settings;
		return [
			{
				type: "group",
				heading: t("settings.inline"),
				items: [
					this.toggle("enabled"),
					this.toggle("onlyOnHotkey"),
					this.toggle("onlyInCodeBlock"),
					{
						name: t("settings.suggestionDelay"),
						desc: t("settings.suggestionDelay.desc"),
						control: {
							type: "number",
							key: "suggestionDelay",
							min: 0,
							step: 50,
							defaultValue: DEFAULT_SETTINGS.suggestionDelay,
							validate: (value) =>
								value >= 0
									? undefined
									: t("settings.suggestionDelay.invalid"),
						},
					},
					{
						name: t("settings.account"),
						desc: t("settings.account.inline"),
						render: (setting: Setting) => {
							const { copilotAgent } = this.plugin;
							this.accountButtons(
								setting,
								() => copilotAgent.signIn(),
								() => copilotAgent.signOut(),
							);
						},
					},
					{
						type: "page",
						name: t("settings.hotkeys"),
						desc: t("settings.hotkeys.desc"),
						items: INLINE_HOTKEYS.map((name) =>
							this.hotkey(
								`hotkey.${name}`,
								this.plugin.settings.hotkeys,
								DEFAULT_SETTINGS.hotkeys,
								name,
								"editor",
							),
						),
					},
				],
			},
			{
				type: "list",
				heading: t("settings.exclude"),
				emptyState: t("settings.exclude.empty"),
				items: exclude.map((path) => ({
					name: path,
					searchable: false,
				})),
				onDelete: (index) => {
					exclude.splice(index, 1);
					void this.plugin.saveSettings();
					this.update();
				},
				addItem: {
					name: t("settings.exclude.add"),
					action: () =>
						new ExcludeModal(this.app, exclude, (path) => {
							exclude.push(path);
							void this.plugin.saveSettings();
							this.update();
						}).open(),
				},
			},
			{
				type: "group",
				heading: t("settings.chat"),
				items: [
					this.toggle("openChatOnStartup"),
					this.toggle("enableMarkdownRendering"),
					this.toggle("invertEnterSendBehavior"),
					{
						name: t("settings.systemPrompt"),
						desc: t("settings.systemPrompt.desc"),
						control: {
							type: "textarea",
							key: "systemPrompt",
							rows: 4,
						},
					},
					{
						name: t("settings.account"),
						desc: t("settings.account.chat"),
						render: (setting: Setting) => {
							this.accountButtons(
								setting,
								() => this.plugin.openChat(),
								() => this.plugin.chat.signOut(),
							);
						},
					},
					{
						type: "page",
						name: t("settings.chatHotkeys"),
						desc: t("settings.chatHotkeys.desc"),
						items: CHAT_HOTKEYS.map((name) =>
							this.hotkey(
								`chatHotkey.${name}`,
								this.plugin.settings.chatHotkeys,
								DEFAULT_SETTINGS.chatHotkeys,
								name,
								"chat",
							),
						),
					},
				],
			},
			{
				type: "group",
				heading: t("settings.connection"),
				items: [
					this.text("proxy", "http://127.0.0.1:7890"),
					this.text("extraCACerts", "/path/to/ca.pem"),
					this.text("githubEnterpriseHostname", "company.ghe.com"),
					this.text("serverPath", ""),
					this.toggle("debug"),
				],
			},
		];
	}

	private accountButtons(
		setting: Setting,
		signIn: () => Promise<void>,
		signOut: () => Promise<void>,
	): void {
		setting
			.addButton((button) =>
				button.setButtonText(t("settings.signIn")).onClick(signIn),
			)
			.addButton((button) =>
				button.setButtonText(t("settings.signOut")).onClick(signOut),
			);
	}

	private toggle(
		key:
			| "enabled"
			| "onlyOnHotkey"
			| "onlyInCodeBlock"
			| "openChatOnStartup"
			| "enableMarkdownRendering"
			| "invertEnterSendBehavior"
			| "debug",
	): SettingGroupItem {
		return {
			name: t(`settings.${key}`),
			desc: t(`settings.${key}.desc`),
			control: { type: "toggle", key },
		};
	}

	private text(
		key:
			| "proxy"
			| "extraCACerts"
			| "githubEnterpriseHostname"
			| "serverPath",
		placeholder: string,
	): SettingGroupItem {
		return {
			name: t(`settings.${key}`),
			desc: t(`settings.${key}.desc`),
			control: {
				type: "text",
				key,
				placeholder,
				validate: (value) =>
					key === "proxy" &&
					value &&
					!/^https?:\/\/[^/\s]+/.test(value)
						? t("settings.proxy.invalid")
						: undefined,
			},
		};
	}

	private hotkey<K extends string>(
		label: TranslationKey,
		values: Record<K, string>,
		defaults: Record<K, string>,
		name: K,
		format: HotkeyFormat,
	): SettingGroupItem {
		return {
			name: t(label),
			render: (setting: Setting) => {
				const field = setting.controlEl.createEl("button", {
					cls: "copilot-hotkey",
				});
				let recording = false;
				const show = () =>
					field.setText(values[name] || t("settings.hotkeys.none"));
				const change = async (value: string) => {
					values[name] = value;
					show();
					await this.plugin.saveSettings();
					this.apply();
				};
				show();
				field.addEventListener("click", () => {
					recording = true;
					field.setText(t("settings.hotkeys.record"));
				});
				field.addEventListener("blur", () => {
					recording = false;
					show();
				});
				field.addEventListener("keydown", (event) => {
					if (!recording) return;
					event.preventDefault();
					event.stopPropagation();
					const value = hotkeyFromEvent(
						event,
						format,
						Platform.isMacOS,
					);
					if (value === null) return;
					recording = false;
					void change(value);
				});
				setting
					.addExtraButton((button) =>
						button
							.setIcon("rotate-ccw")
							.setTooltip(t("settings.hotkeys.reset"))
							.onClick(() => change(defaults[name])),
					)
					.addExtraButton((button) =>
						button
							.setIcon("x")
							.setTooltip(t("settings.hotkeys.clear"))
							.onClick(() => change("")),
					);
			},
		};
	}
}

export default CopilotPluginSettingTab;
