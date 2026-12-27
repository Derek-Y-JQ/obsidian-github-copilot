import { Notice } from "obsidian";
import { useState } from "react";
import { t } from "../../i18n";
import { usePlugin } from "../context";
import type { ChatMessage } from "../conversations";
import { insertAtCursor, saveAsNote } from "../noteActions";
import IconButton from "./IconButton";
import Markdown from "./Markdown";

interface MessageProps {
	message: ChatMessage;
	/** Title for a note made from the message. */
	title: string;
	busy: boolean;
	isLast: boolean;
}

const Editor = ({
	message,
	onClose,
}: {
	message: ChatMessage;
	onClose: () => void;
}) => {
	const { chat } = usePlugin();
	const [text, setText] = useState(message.content);
	const send = () => {
		if (!text.trim()) return;
		onClose();
		void chat.editMessage(message.id, text);
	};
	return (
		<div className="copilot-chat-editor">
			<textarea
				autoFocus
				aria-label={t("chat.edit")}
				rows={Math.min(10, text.split("\n").length + 1)}
				value={text}
				onChange={(event) => setText(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === "Escape") onClose();
				}}
			/>
			<div className="copilot-chat-editor-buttons">
				<button type="button" onClick={onClose}>
					{t("chat.cancel")}
				</button>
				<button type="button" className="mod-cta" onClick={send}>
					{t("chat.resend")}
				</button>
			</div>
		</div>
	);
};

const Message = ({ message, title, busy, isLast }: MessageProps) => {
	const { app, chat, settings } = usePlugin();
	const [editing, setEditing] = useState(false);
	const { role, content, linkedNotes = [], error } = message;

	if (editing) {
		return <Editor message={message} onClose={() => setEditing(false)} />;
	}

	const copy = async () => {
		await navigator.clipboard.writeText(content);
		new Notice(t("chat.copied"));
	};

	return (
		<div className={`copilot-chat-message mod-${role}`}>
			{content &&
				(role === "assistant" && settings.enableMarkdownRendering ? (
					<Markdown text={content} />
				) : (
					<div className="copilot-chat-plain">{content}</div>
				))}
			{linkedNotes.length > 0 && (
				<div className="copilot-chat-chips">
					{linkedNotes.map((note) => (
						<button
							type="button"
							key={`${note.path}\n${note.filename}`}
							className="copilot-chat-chip"
							onClick={() =>
								app.workspace.openLinkText(note.path, "")
							}
						>
							{note.filename}
						</button>
					))}
				</div>
			)}
			{error && <div className="copilot-chat-error">{error}</div>}
			<div className="copilot-chat-message-actions">
				{content && (
					<IconButton
						icon="copy"
						label={t("chat.copy")}
						onClick={copy}
					/>
				)}
				{role === "assistant" && content && (
					<>
						<IconButton
							icon="text-cursor-input"
							label={t("chat.insert")}
							onClick={() => insertAtCursor(app, content)}
						/>
						<IconButton
							icon="file-plus"
							label={t("chat.saveAsNote")}
							onClick={() => saveAsNote(app, title, content)}
						/>
					</>
				)}
				{role === "user" && (
					<IconButton
						icon="pencil"
						label={t("chat.edit")}
						disabled={busy}
						onClick={() => setEditing(true)}
					/>
				)}
				{isLast && (
					<IconButton
						icon="refresh-cw"
						label={t("chat.regenerate")}
						disabled={busy}
						onClick={() => chat.regenerate()}
					/>
				)}
			</div>
		</div>
	);
};

export default Message;
