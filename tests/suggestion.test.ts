import { EditorState, Text } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import {
	isInCodeBlock,
	nextWord,
	setSuggestions,
	suggestionField,
	toSuggestion,
} from "../src/extensions/suggestion";

const item = (insertText: string, from?: number, to?: number) => ({
	insertText,
	...(from !== undefined && to !== undefined
		? {
				range: {
					start: { line: 0, character: from },
					end: { line: 0, character: to },
				},
			}
		: {}),
});

describe("toSuggestion", () => {
	it("removes what is already typed before the cursor", () => {
		const doc = Text.of(["hello wo"]);
		expect(toSuggestion(doc, 8, item("hello world", 0, 8))).toMatchObject({
			text: "rld",
			replace: 0,
		});
	});
	it("keeps text after the cursor that the suggestion repeats", () => {
		const doc = Text.of(["f(a)"]);
		expect(toSuggestion(doc, 3, item("f(a, b)", 0, 4))).toMatchObject({
			text: ", b",
			replace: 0,
		});
	});
	it("replaces text after the cursor that it does not repeat", () => {
		const doc = Text.of(["f(ax"]);
		expect(toSuggestion(doc, 3, item("f(a)", 0, 4))).toMatchObject({
			text: ")",
			replace: 1,
		});
	});
	it("rejects a suggestion that does not fit", () => {
		const doc = Text.of(["abc"]);
		expect(toSuggestion(doc, 3, item("xyz", 0, 3))).toBeNull();
		expect(toSuggestion(doc, 3, item("abc", 0, 3))).toBeNull();
	});
});

describe("nextWord", () => {
	it("takes one word at a time", () => {
		expect(nextWord("hello world")).toBe("hello ");
		expect(nextWord(" world")).toBe(" world");
		expect(nextWord("\n- item")).toBe("\n- ");
	});
	it("splits Chinese into words instead of whole sentences", () => {
		const word = nextWord("今天天气很好，我们出去走走");
		expect(word.length).toBeGreaterThan(0);
		expect(word.length).toBeLessThan(5);
	});
});

describe("suggestionField", () => {
	const state = () => {
		const start = EditorState.create({
			doc: "a",
			selection: { anchor: 1 },
			extensions: suggestionField,
		});
		return start.update({
			effects: setSuggestions.of({
				suggestions: [{ text: "bcd", replace: 0, item: item("bcd") }],
				index: 0,
			}),
		}).state;
	};
	it("keeps matching the text while it is typed", () => {
		const next = state().update({
			changes: { from: 1, insert: "b" },
			selection: { anchor: 2 },
		}).state;
		expect(next.field(suggestionField)?.suggestions[0].text).toBe("cd");
	});
	it("disappears on other text, deletion and cursor movement", () => {
		const changes = [
			{ changes: { from: 1, insert: "x" }, selection: { anchor: 2 } },
			{ changes: { from: 0, to: 1 } },
			{ selection: { anchor: 0 } },
		];
		for (const change of changes) {
			expect(
				state().update(change).state.field(suggestionField),
			).toBeNull();
		}
	});
});

it("isInCodeBlock follows fences", () => {
	const lines = ["a", "````js", "```", "x", "````", "b"];
	const doc = Text.of(lines);
	const at = (line: number) => isInCodeBlock(doc, doc.line(line).from);
	expect([1, 3, 4, 6].map(at)).toEqual([false, true, true, false]);
});
