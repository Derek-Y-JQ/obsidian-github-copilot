import { StateEffect, StateField, Text, Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { CompletionItem } from "../copilot/CopilotAgent";

export interface Suggestion {
	/** Text still to be inserted at the cursor. */
	text: string;
	/** Number of characters after the cursor the suggestion replaces. */
	replace: number;
	item: CompletionItem;
}

export interface SuggestionState {
	suggestions: Suggestion[];
	index: number;
}

export const setSuggestions = StateEffect.define<SuggestionState | null>();

/** Turn a server item into the text to show at the cursor, if it fits there. */
export function toSuggestion(
	doc: Text,
	cursor: number,
	item: CompletionItem,
): Suggestion | null {
	let text = item.insertText.replace(/\r\n?/g, "\n");
	let replace = 0;
	if (item.range) {
		const offset = ({
			line,
			character,
		}: {
			line: number;
			character: number;
		}) => {
			const target = doc.line(Math.max(1, Math.min(line + 1, doc.lines)));
			return Math.min(target.from + character, target.to);
		};
		const from = offset(item.range.start);
		const to = offset(item.range.end);
		if (from > cursor || to < cursor) return null;
		const typed = doc.sliceString(from, cursor);
		if (!text.startsWith(typed)) return null;
		text = text.slice(typed.length);
		const rest = doc.sliceString(cursor, to);
		if (rest && text.endsWith(rest)) text = text.slice(0, -rest.length);
		else replace = rest.length;
	}
	return text ? { text, replace, item } : null;
}

/** Follow what the user types while it matches the suggestions. */
function advance(
	value: SuggestionState,
	transaction: Transaction,
): SuggestionState | null {
	const cursor = transaction.startState.selection.main.head;
	let inserted: string | null = "";
	transaction.changes.iterChanges((from, to, _fromB, _toB, text) => {
		inserted =
			inserted === "" && from === cursor && to === cursor
				? text.toString()
				: null;
	});
	if (!inserted) return null;
	const typed: string = inserted;
	const { main } = transaction.newSelection;
	if (!main.empty || main.head !== cursor + typed.length) return null;

	const current = value.suggestions[value.index];
	const suggestions = value.suggestions
		.filter(({ text }) => text.startsWith(typed) && text !== typed)
		.map((s) => ({ ...s, text: s.text.slice(typed.length) }));
	if (suggestions.length === 0) return null;
	const index = suggestions.findIndex((s) => s.item === current.item);
	return { suggestions, index: Math.max(0, index) };
}

export const suggestionField = StateField.define<SuggestionState | null>({
	create: () => null,
	update(value, transaction) {
		for (const effect of transaction.effects) {
			if (effect.is(setSuggestions)) return effect.value;
		}
		if (!value) return null;
		if (transaction.docChanged) return advance(value, transaction);
		return transaction.selection ? null : value;
	},
});

export const currentSuggestion = (view: EditorView): Suggestion | null => {
	const value = view.state.field(suggestionField, false);
	return value ? value.suggestions[value.index] : null;
};

export const clearSuggestion = (view: EditorView): boolean => {
	if (!currentSuggestion(view)) return false;
	view.dispatch({ effects: setSuggestions.of(null) });
	return true;
};

export const acceptSuggestion = (view: EditorView): Suggestion | null => {
	const suggestion = currentSuggestion(view);
	if (!suggestion) return null;
	const from = view.state.selection.main.head;
	view.dispatch({
		changes: {
			from,
			to: from + suggestion.replace,
			insert: suggestion.text,
		},
		selection: { anchor: from + suggestion.text.length },
		effects: setSuggestions.of(null),
		userEvent: "input.complete",
		scrollIntoView: true,
	});
	return suggestion;
};

const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });

/** The next word of a text, with the whitespace around it. */
export function nextWord(text: string): string {
	const leading = /^\s*/.exec(text)?.[0] ?? "";
	const [first] = segmenter.segment(text.slice(leading.length));
	if (!first) return text;
	const end = leading.length + first.segment.length;
	const trailing = /^[ \t]*/.exec(text.slice(end))?.[0] ?? "";
	return text.slice(0, end + trailing.length);
}

export const acceptNextWord = (view: EditorView): Suggestion | null => {
	const suggestion = currentSuggestion(view);
	if (!suggestion) return null;
	const word = nextWord(suggestion.text);
	if (word === suggestion.text) return acceptSuggestion(view);
	const from = view.state.selection.main.head;
	view.dispatch({
		changes: { from, insert: word },
		selection: { anchor: from + word.length },
		userEvent: "input.complete",
		scrollIntoView: true,
	});
	return suggestion;
};

export const showNextSuggestion = (view: EditorView): boolean => {
	const value = view.state.field(suggestionField, false);
	if (!value) return false;
	const index = (value.index + 1) % value.suggestions.length;
	view.dispatch({ effects: setSuggestions.of({ ...value, index }) });
	return true;
};

/** Whether a position is inside a fenced code block. */
export function isInCodeBlock(doc: Text, position: number): boolean {
	const last = doc.lineAt(position).number;
	let fence = "";
	for (let n = 1; n <= last; n++) {
		const marker = /^\s*(?:>\s*)*(`{3,}|~{3,})(.*)$/.exec(doc.line(n).text);
		if (!marker) continue;
		if (!fence) fence = marker[1];
		else if (
			marker[1][0] === fence[0] &&
			marker[1].length >= fence.length &&
			!marker[2].trim()
		) {
			fence = "";
		}
	}
	return fence !== "";
}
