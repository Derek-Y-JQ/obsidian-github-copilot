import { ConfirmationModal } from "obsidian";
import { useState } from "react";
import { t } from "../../i18n";
import { useChatState, usePlugin } from "../context";
import { searchConversations } from "../conversations";
import IconButton from "./IconButton";

const HistoryList = ({ onClose }: { onClose: () => void }) => {
	const { app, chat } = usePlugin();
	const { conversations, activeConversationId } = useChatState();
	const [query, setQuery] = useState("");
	const found = searchConversations(conversations, query);

	const deleteAll = () => {
		const modal = new ConfirmationModal(app);
		modal.setTitle(t("chat.deleteAll"));
		modal.setContent(
			t("chat.deleteAll.confirm", { count: `${conversations.length}` }),
		);
		modal.addButton((button) =>
			button
				.setButtonText(t("chat.deleteAll"))
				.setDestructive()
				.onClick(() => chat.deleteAllConversations()),
		);
		modal.addCancelButton(t("chat.cancel"));
		modal.open();
	};

	return (
		<div className="copilot-chat-history">
			<input
				type="search"
				autoFocus
				value={query}
				aria-label={t("chat.search")}
				placeholder={t("chat.search")}
				onChange={(event) => setQuery(event.target.value)}
				onKeyDown={(event) => {
					if (event.key === "Escape") onClose();
				}}
			/>
			<div className="copilot-chat-history-list">
				{found.map(({ id, title, updatedAt }) => (
					<div
						key={id}
						className={`copilot-chat-history-item ${id === activeConversationId ? "is-active" : ""}`}
					>
						<button
							type="button"
							className="copilot-chat-history-open"
							onClick={() => {
								chat.selectConversation(id);
								onClose();
							}}
						>
							<span>{title}</span>
							<small>
								{new Date(updatedAt).toLocaleString()}
							</small>
						</button>
						<IconButton
							icon="trash-2"
							label={t("chat.delete")}
							onClick={() => chat.deleteConversation(id)}
						/>
					</div>
				))}
				{!found.length && (
					<div className="copilot-chat-empty">
						{t(query ? "chat.search.none" : "chat.history.none")}
					</div>
				)}
			</div>
			{conversations.length > 0 && (
				<button type="button" onClick={deleteAll}>
					{t("chat.deleteAll")}
				</button>
			)}
		</div>
	);
};

export default HistoryList;
