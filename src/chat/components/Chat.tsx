import { useEffect, useRef, useState } from "react";
import { t } from "../../i18n";
import { matchesHotkey } from "../../settings/hotkeys";
import { useChatState, usePlugin } from "../context";
import Account from "./Account";
import Composer from "./Composer";
import HistoryList from "./HistoryList";
import IconButton from "./IconButton";
import MessageList from "./MessageList";

const Chat = () => {
	const { chat, settings } = usePlugin();
	const { status, activeConversationId } = useChatState();
	const [showHistory, setShowHistory] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	const input = useRef<HTMLTextAreaElement>(null);
	const model = useRef<HTMLSelectElement>(null);

	const newConversation = () => {
		chat.newConversation();
		setShowHistory(false);
		requestAnimationFrame(() => input.current?.focus());
	};

	useEffect(() => {
		const element = root.current!;
		const onKeyDown = (event: KeyboardEvent) => {
			const { chatHotkeys } = settings;
			const actions: Record<keyof typeof chatHotkeys, () => void> = {
				newConversation,
				conversationHistory: () => setShowHistory((shown) => !shown),
				deleteConversation: () => {
					if (activeConversationId) {
						chat.deleteConversation(activeConversationId);
					}
				},
				focusInput: () => input.current?.focus(),
				focusModelSelector: () => model.current?.focus(),
			};
			for (const name of Object.keys(
				actions,
			) as (keyof typeof actions)[]) {
				if (matchesHotkey(event, chatHotkeys[name])) {
					event.preventDefault();
					event.stopPropagation();
					actions[name]();
					return;
				}
			}
		};
		element.addEventListener("keydown", onKeyDown);
		return () => element.removeEventListener("keydown", onKeyDown);
	});

	return (
		<div className="copilot-chat-root" ref={root} tabIndex={-1}>
			{status !== "ready" ? (
				<Account />
			) : (
				<>
					<div className="copilot-chat-header">
						<span className="copilot-chat-title">
							{chat.activeConversation?.title ??
								t("chat.newConversation")}
						</span>
						<IconButton
							icon="history"
							label={t("chat.history")}
							onClick={() => setShowHistory(!showHistory)}
						/>
						<IconButton
							icon="square-pen"
							label={t("chat.newConversation")}
							onClick={newConversation}
						/>
					</div>
					{showHistory ? (
						<HistoryList onClose={() => setShowHistory(false)} />
					) : (
						<MessageList />
					)}
					<Composer inputRef={input} modelRef={model} />
				</>
			)}
		</div>
	);
};

export default Chat;
