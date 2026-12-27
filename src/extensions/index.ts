import { Extension, Prec } from "@codemirror/state";
import {
	Decoration,
	DecorationSet,
	EditorView,
	KeyBinding,
	ViewPlugin,
	ViewUpdate,
	WidgetType,
	keymap,
} from "@codemirror/view";
import { editorInfoField } from "obsidian";
import type CopilotPlugin from "../main";
import Logger from "../helpers/Logger";
import {
	acceptNextWord,
	acceptSuggestion,
	clearSuggestion,
	isInCodeBlock,
	nextWord,
	setSuggestions,
	showNextSuggestion,
	Suggestion,
	suggestionField,
	toSuggestion,
} from "./suggestion";

class GhostText extends WidgetType {
	constructor(
		readonly text: string,
		readonly counter: string,
	) {
		super();
	}

	eq(other: GhostText) {
		return other.text === this.text && other.counter === this.counter;
	}

	toDOM(view: EditorView) {
		const span = document.createElement("span");
		span.className = "copilot-inline-suggestion";
		span.textContent = this.text;
		span.addEventListener("mousedown", (event) => {
			event.preventDefault();
			clearSuggestion(view);
		});
		if (this.counter) {
			const box = document.createElement("span");
			box.className = "copilot-inline-suggestion-box";
			box.textContent = this.counter;
			span.appendChild(box);
		}
		return span;
	}
}

function decorate(view: EditorView): DecorationSet {
	const value = view.state.field(suggestionField, false);
	if (!value) return Decoration.none;
	const { text } = value.suggestions[value.index];
	const total = value.suggestions.length;
	return Decoration.set([
		Decoration.widget({
			widget: new GhostText(
				text,
				total > 1 ? `${value.index + 1} / ${total}` : "",
			),
			side: 1,
		}).range(view.state.selection.main.head),
	]);
}

const requester = (plugin: CopilotPlugin) =>
	ViewPlugin.fromClass(
		class {
			decorations: DecorationSet;
			private timer: number | undefined;
			private request: AbortController | null = null;

			constructor(private view: EditorView) {
				this.decorations = decorate(view);
			}

			update(update: ViewUpdate) {
				this.decorations = decorate(update.view);
				if (!update.docChanged && !update.selectionSet) return;
				this.cancel();
				const typed = update.transactions.some(
					(tr) =>
						tr.docChanged &&
						(tr.isUserEvent("input") || tr.isUserEvent("delete")),
				);
				if (typed && !plugin.settings.onlyOnHotkey) this.schedule();
			}

			destroy() {
				this.cancel();
			}

			cancel() {
				window.clearTimeout(this.timer);
				this.request?.abort();
				this.request = null;
			}

			schedule() {
				this.timer = window.setTimeout(() => {
					// An input method is still composing: wait for the final text.
					if (this.view.composing) this.schedule();
					else void this.complete(false);
				}, plugin.settings.suggestionDelay);
			}

			async complete(manual: boolean): Promise<void> {
				const { state } = this.view;
				const file = state.field(editorInfoField, false)?.file;
				const { main, ranges } = state.selection;
				if (
					!plugin.copilotAgent.ready ||
					!file ||
					!plugin.canComplete(file) ||
					!main.empty ||
					ranges.length > 1 ||
					(!manual && state.field(suggestionField, false)) ||
					(!manual &&
						plugin.settings.onlyInCodeBlock &&
						!isInCodeBlock(state.doc, main.head))
				) {
					return;
				}

				this.cancel();
				const request = new AbortController();
				this.request = request;
				const line = state.doc.lineAt(main.head);
				try {
					const items = await plugin.copilotAgent.complete(
						file.path,
						state.doc.toString(),
						{
							line: line.number - 1,
							character: main.head - line.from,
						},
						manual,
						request.signal,
					);
					if (request.signal.aborted) return;
					const suggestions = items
						.map((item) => toSuggestion(state.doc, main.head, item))
						.filter((s): s is Suggestion => s !== null);
					if (suggestions.length === 0) return;
					this.view.dispatch({
						effects: setSuggestions.of({ suggestions, index: 0 }),
					});
					plugin.copilotAgent.didShow(suggestions[0].item);
				} catch (error) {
					if (!request.signal.aborted) {
						Logger.getInstance().error(`Completion: ${error}`);
					}
				}
			}
		},
		{ decorations: (value) => value.decorations },
	);

/** Build the editor extension for the current key bindings. */
export function inlineSuggestions(plugin: CopilotPlugin): Extension {
	const { hotkeys } = plugin.settings;
	const request = requester(plugin);
	const bindings: KeyBinding[] = [
		{
			key: hotkeys.accept,
			run: (view) => {
				const accepted = acceptSuggestion(view);
				if (accepted) plugin.copilotAgent.didAccept(accepted.item);
				return accepted !== null;
			},
		},
		{ key: hotkeys.cancel, run: clearSuggestion },
		{
			key: hotkeys.request,
			run: (view) => {
				void view.plugin(request)?.complete(true);
				return true;
			},
		},
		{
			key: hotkeys.partial,
			run: (view) => {
				const before = acceptNextWord(view);
				if (!before) return false;
				const { item, text } = before;
				const word = nextWord(text);
				if (word === text) plugin.copilotAgent.didAccept(item);
				else {
					plugin.copilotAgent.didPartiallyAccept(
						item,
						item.insertText.length - text.length + word.length,
					);
				}
				return true;
			},
		},
		{ key: hotkeys.next, run: showNextSuggestion },
		{
			key: hotkeys.disable,
			run: () => {
				void plugin.toggleCompletions();
				return true;
			},
		},
	];
	return [
		suggestionField,
		request,
		Prec.highest(keymap.of(bindings.filter(({ key }) => key))),
	];
}
