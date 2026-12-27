import { describe, expect, it } from "vitest";
import Vault from "../src/helpers/Vault";
import { parsePacResult, toPacResult } from "../src/helpers/proxy";
import { hotkeyFromEvent, matchesHotkey } from "../src/settings/hotkeys";
import {
	DEFAULT_SETTINGS,
	loadSettings,
	normalizeHostname,
} from "../src/settings/settings";

const press = (key: string, keyCode: number, modifiers = {}) => ({
	key,
	keyCode,
	ctrlKey: false,
	altKey: false,
	shiftKey: false,
	metaKey: false,
	...modifiers,
});

describe("loadSettings", () => {
	it("returns a copy of the defaults", () => {
		const settings = loadSettings(null);
		expect(settings).toEqual(DEFAULT_SETTINGS);
		settings.exclude.push("a");
		settings.hotkeys.accept = "x";
		expect(DEFAULT_SETTINGS.exclude).toEqual([]);
		expect(DEFAULT_SETTINGS.hotkeys.accept).toBe("Tab");
	});
	it("converts settings of version 1.x and drops its tokens", () => {
		const settings = loadSettings({
			nodePath: "/usr/bin/node",
			suggestionDelay: null,
			exclude: ["private"],
			hotkeys: { accept: "Ctrl-j", request: "Cmd-Shift-/" },
			chatSettings: {
				accessToken: { token: "secret" },
				selectedModel: { label: "GPT", value: "gpt-x" },
			},
		} as never);
		expect(settings).toMatchObject({
			suggestionDelay: 500,
			exclude: ["private"],
			chatModel: "gpt-x",
			hotkeys: {
				accept: "Ctrl-j",
				request: "Mod-Shift-/",
				cancel: "Escape",
			},
		});
		expect(JSON.stringify(settings)).not.toMatch(/secret|nodePath/);
	});
});

describe("hotkeys", () => {
	it("records the key and not the character it types", () => {
		const slash = press("?", 191, { shiftKey: true, metaKey: true });
		expect(hotkeyFromEvent(slash, "editor", true)).toBe("Shift-Cmd-/");
		expect(
			hotkeyFromEvent(press(" ", 32, { ctrlKey: true }), "editor"),
		).toBe("Ctrl-Space");
		expect(
			hotkeyFromEvent(press("Shift", 16, { shiftKey: true }), "editor"),
		).toBeNull();
	});
	it("matches chat keys, including names saved by version 1.x", () => {
		const altN = press("ñ", 78, { altKey: true });
		expect(matchesHotkey(altN, "alt+n")).toBe(true);
		expect(matchesHotkey(altN, "alt+shift+n")).toBe(false);
		expect(
			matchesHotkey(press("/", 191, { ctrlKey: true }), "ctrl+slash"),
		).toBe(true);
		expect(matchesHotkey(altN, "")).toBe(false);
	});
});

it("excludes a folder but not its neighbours", () => {
	expect(Vault.isFileExcluded("a/b.md", ["a"])).toBe(true);
	expect(Vault.isFileExcluded("a/b.md", ["a/"])).toBe(true);
	expect(Vault.isFileExcluded("ab.md", ["a"])).toBe(false);
});

it("converts proxies and host names", () => {
	expect(parsePacResult("PROXY 127.0.0.1:7890; DIRECT")).toBe(
		"http://127.0.0.1:7890",
	);
	expect(parsePacResult("DIRECT")).toBe("");
	expect(toPacResult("http://127.0.0.1:7890")).toBe("PROXY 127.0.0.1:7890");
	expect(toPacResult("https://proxy.example")).toBe(
		"HTTPS proxy.example:443",
	);
	expect(normalizeHostname(" https://a.ghe.com/ ")).toBe("a.ghe.com");
});
