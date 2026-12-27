import { base } from "w3c-keyname";

export type HotkeyFormat = "editor" | "chat";

type KeyPress = Pick<
	KeyboardEvent,
	"key" | "keyCode" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey"
>;

/**
 * Describe a key press, or return null while only modifiers are held.
 * "editor" is the CodeMirror notation (Ctrl-Shift-a), "chat" is ctrl+shift+a.
 */
export function hotkeyFromEvent(
	event: KeyPress,
	format: HotkeyFormat,
	isMac = false,
): string | null {
	if (["Control", "Alt", "Shift", "Meta"].includes(event.key)) return null;
	// The base key ignores what Shift and Option turn the character into.
	const name = base[event.keyCode] ?? event.key;
	const key = name === " " ? "Space" : name;
	const parts = [
		event.ctrlKey && "Ctrl",
		event.altKey && "Alt",
		event.shiftKey && "Shift",
		event.metaKey && (isMac && format === "editor" ? "Cmd" : "Meta"),
		key,
	].filter((part): part is string => !!part);
	return format === "editor"
		? parts.join("-")
		: parts.join("+").toLowerCase();
}

/** Key names that version 1.x saved instead of the character. */
const KEY_NAMES: Record<string, string> = {
	slash: "/",
	period: ".",
	comma: ",",
	semicolon: ";",
	minus: "-",
	equal: "=",
	quote: "'",
	backquote: "`",
	bracketleft: "[",
	bracketright: "]",
	backslash: "\\",
};

/** Whether a key press is a hotkey in the "chat" notation. */
export function matchesHotkey(event: KeyPress, hotkey: string): boolean {
	if (!hotkey) return false;
	const pressed = hotkeyFromEvent(event, "chat");
	if (pressed === null) return false;
	const parts = (text: string) =>
		text
			.toLowerCase()
			.split("+")
			.map((part) => KEY_NAMES[part.trim()] ?? part.trim())
			.sort()
			.join("+");
	return parts(pressed) === parts(hotkey);
}
