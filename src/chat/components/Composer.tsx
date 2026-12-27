import { TFile, prepareFuzzySearch } from "obsidian";
import { KeyboardEvent, RefObject, useLayoutEffect, useState } from "react";
import { t } from "../../i18n";
import { useChatState, usePlugin } from "../context";
import { linkQuery } from "../linkQuery";
import { currentNote, currentSelection, linkedNotes } from "../noteActions";
import IconButton from "./IconButton";

const MAX_SUGGESTIONS = 20;

interface ComposerProps {
	inputRef: RefObject<HTMLTextAreaElement>;
	modelRef: RefObject<HTMLSelectElement>;
}

const Composer = ({ inputRef, modelRef }: ComposerProps) => {
	const { app, chat, settings } = usePlugin();
	const { attachments, answer, models } = useChatState();
	const [text, setText] = useState("");
	const [cursor, setCursor] = useState(0);
	const [selected, setSelected] = useState(0);
	const [closedAt, setClosedAt] = useState(-1);

	const link = linkQuery(text, cursor);
	const suggestions =
		link && link.start !== closedAt ? findNotes(link.query) : [];

	function findNotes(query: string): TFile[] {
		const files = app.vault.getMarkdownFiles();
		if (!query.trim()) {
			return files
				.sort((a, b) => b.stat.mtime - a.stat.mtime)
				.slice(0, MAX_SUGGESTIONS);
		}
		const search = prepareFuzzySearch(query);
		return files
			.map((file) => ({ file, score: search(file.path)?.score }))
			.filter(({ score }) => score !== undefined)
			.sort((a, b) => b.score! - a.score!)
			.slice(0, MAX_SUGGESTIONS)
			.map(({ file }) => file);
	}

	useLayoutEffect(() => {
		const input = inputRef.current!;
		input.style.height = "auto";
		input.style.height = `${input.scrollHeight + 2}px`;
	}, [text, inputRef]);

	const complete = (file: TFile) => {
		const input = inputRef.current!;
		const target = app.metadataCache.fileToLinktext(file, "");
		const start = `${text.slice(0, link!.start)}[[${target}]]`;
		const rest = text.slice(cursor).replace(/^\]\]/, "");
		setText(start + rest);
		setCursor(start.length);
		requestAnimationFrame(() => {
			input.focus();
			input.setSelectionRange(start.length, start.length);
		});
	};

	const send = async () => {
		if (!text.trim() || answer) return;
		const notes = await linkedNotes(app, text);
		setText("");
		setCursor(0);
		await chat.send(text, notes);
	};

	const onKeyDown = (event: KeyboardEvent) => {
		// Enter and the arrow keys belong to the input method while composing.
		if (event.nativeEvent.isComposing || event.keyCode === 229) return;
		if (suggestions.length) {
			const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
			if (step) {
				event.preventDefault();
				const { length } = suggestions;
				setSelected((selected + step + length) % length);
				return;
			}
			if (event.key === "Enter" || event.key === "Tab") {
				event.preventDefault();
				complete(suggestions[selected] ?? suggestions[0]);
				return;
			}
			if (event.key === "Escape") {
				event.preventDefault();
				event.stopPropagation();
				setClosedAt(link!.start);
				return;
			}
		}
		if (
			event.key === "Enter" &&
			event.shiftKey === settings.invertEnterSendBehavior
		) {
			event.preventDefault();
			void send();
		}
	};

	const update = (input: HTMLTextAreaElement) => {
		setText(input.value);
		setCursor(input.selectionStart);
		setSelected(0);
		if (linkQuery(input.value, input.selectionStart)?.start !== closedAt) {
			setClosedAt(-1);
		}
	};

	const { model, effort } = chat;

	return (
		<div className="copilot-chat-composer">
			{suggestions.length > 0 && (
				<div className="copilot-chat-suggestions" role="listbox">
					{suggestions.map((file, index) => (
						<div
							key={file.path}
							role="option"
							aria-selected={index === selected}
							className={`suggestion-item ${index === selected ? "is-selected" : ""}`}
							ref={(element) => {
								if (index === selected) {
									element?.scrollIntoView({
										block: "nearest",
									});
								}
							}}
							onMouseDown={(event) => event.preventDefault()}
							onClick={() => complete(file)}
						>
							{file.path.replace(/\.md$/, "")}
						</div>
					))}
				</div>
			)}
			{attachments.length > 0 && (
				<div className="copilot-chat-chips">
					{attachments.map((note) => (
						<span
							key={`${note.path}\n${note.filename}`}
							className="copilot-chat-chip"
						>
							{note.filename}
							<IconButton
								icon="x"
								label={t("chat.detach")}
								onClick={() => chat.detach(note)}
							/>
						</span>
					))}
				</div>
			)}
			<textarea
				ref={inputRef}
				rows={2}
				value={text}
				aria-label={t("chat.message")}
				placeholder={t("chat.placeholder")}
				onChange={(event) => update(event.target)}
				onSelect={(event) =>
					setCursor(event.currentTarget.selectionStart)
				}
				onKeyDown={onKeyDown}
			/>
			<div className="copilot-chat-toolbar">
				<IconButton
					icon="file-text"
					label={t("chat.attachNote")}
					onClick={async () => {
						const note = await currentNote(app);
						if (note) chat.attach(note);
					}}
				/>
				<IconButton
					icon="text-select"
					label={t("chat.attachSelection")}
					onClick={() => {
						const note = currentSelection(app);
						if (note) chat.attach(note);
					}}
				/>
				<select
					ref={modelRef}
					className="dropdown"
					aria-label={t("chat.model")}
					value={model?.id ?? ""}
					onChange={(event) => chat.setModel(event.target.value)}
				>
					{models.map(({ id, name }) => (
						<option key={id} value={id}>
							{name}
						</option>
					))}
				</select>
				{!!model?.efforts.length && (
					<select
						className="dropdown"
						aria-label={t("chat.effort")}
						value={effort ?? ""}
						onChange={(event) => chat.setEffort(event.target.value)}
					>
						<option value="">{t("chat.effort.default")}</option>
						{model.efforts.map((value) => (
							<option key={value} value={value}>
								{value}
							</option>
						))}
					</select>
				)}
				{answer ? (
					<button
						type="button"
						className="copilot-chat-send"
						onClick={() => chat.stop()}
					>
						{t("chat.stop")}
					</button>
				) : (
					<button
						type="button"
						className="copilot-chat-send mod-cta"
						disabled={!text.trim()}
						onClick={send}
					>
						{t("chat.send")}
					</button>
				)}
			</div>
		</div>
	);
};

export default Composer;
