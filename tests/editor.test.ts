// @vitest-environment happy-dom
import { EditorView } from "@codemirror/view";
import { EditorState } from "@codemirror/state";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { editorInfoField } from "obsidian";
import { inlineSuggestions } from "../src/extensions";
import { currentSuggestion } from "../src/extensions/suggestion";
import { loadSettings } from "../src/settings/settings";

let view: EditorView;
let agent: { ready: boolean } & Record<
	"complete" | "didShow" | "didAccept" | "didPartiallyAccept",
	ReturnType<typeof vi.fn>
>;
let plugin: {
	settings: ReturnType<typeof loadSettings>;
	copilotAgent: typeof agent;
	canComplete: ReturnType<typeof vi.fn>;
	toggleCompletions: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
	vi.useFakeTimers();
	Object.assign(window, { setTimeout, clearTimeout });
	agent = {
		ready: true,
		complete: vi.fn(async () => [{ insertText: " world peace" }]),
		didShow: vi.fn(),
		didAccept: vi.fn(),
		didPartiallyAccept: vi.fn(),
	};
	plugin = {
		settings: loadSettings(null),
		copilotAgent: agent,
		canComplete: vi.fn(() => true),
		toggleCompletions: vi.fn(),
	};
	view = new EditorView({
		parent: document.body,
		state: EditorState.create({
			extensions: [editorInfoField, inlineSuggestions(plugin as never)],
		}),
	});
});

afterEach(() => {
	view.destroy();
	vi.useRealTimers();
});

const type = (insert: string) => {
	const from = view.state.selection.main.head;
	view.dispatch({
		changes: { from, insert },
		selection: { anchor: from + insert.length },
		userEvent: "input.type",
	});
};

/** Press a key and tell whether the editor handled it. */
const press = (key: string, keyCode: number) => {
	const event = new KeyboardEvent("keydown", {
		key,
		keyCode,
		cancelable: true,
		bubbles: true,
	} as KeyboardEventInit);
	view.contentDOM.dispatchEvent(event);
	return event.defaultPrevented;
};

it("shows a suggestion after the delay and accepts it with Tab", async () => {
	type("hello");
	await vi.advanceTimersByTimeAsync(499);
	expect(agent.complete).not.toHaveBeenCalled();
	await vi.advanceTimersByTimeAsync(1);
	expect(
		view.dom.querySelector(".copilot-inline-suggestion")?.textContent,
	).toBe(" world peace");
	expect(press("Tab", 9)).toBe(true);
	expect(view.state.doc.toString()).toBe("hello world peace");
	expect(agent.didAccept).toHaveBeenCalledOnce();
});

it("leaves Tab and Escape alone once a suggestion is dismissed", async () => {
	type("hello");
	await vi.advanceTimersByTimeAsync(500);
	expect(press("Escape", 27)).toBe(true);
	expect(currentSuggestion(view)).toBeNull();
	expect(press("Escape", 27)).toBe(false);
	expect(press("Tab", 9)).toBe(false);
	expect(view.state.doc.toString()).toBe("hello");
});

it("asks once for quick typing and ignores outdated answers", async () => {
	let answer = (_items: unknown[]) => {};
	agent.complete.mockImplementationOnce(
		() => new Promise((resolve) => (answer = resolve)),
	);
	type("a");
	await vi.advanceTimersByTimeAsync(300);
	type("b");
	await vi.advanceTimersByTimeAsync(500);
	expect(agent.complete).toHaveBeenCalledOnce();
	type("c");
	answer([{ insertText: "old" }]);
	await vi.advanceTimersByTimeAsync(1);
	expect(currentSuggestion(view)).toBeNull();
});

it("does not read excluded notes or complete automatically on request only", async () => {
	plugin.canComplete.mockReturnValue(false);
	type("a");
	await vi.advanceTimersByTimeAsync(500);
	plugin.canComplete.mockReturnValue(true);
	plugin.settings.onlyOnHotkey = true;
	type("b");
	await vi.advanceTimersByTimeAsync(500);
	expect(agent.complete).not.toHaveBeenCalled();
});
