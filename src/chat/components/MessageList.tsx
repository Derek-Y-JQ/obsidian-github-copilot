import { useLayoutEffect, useRef } from "react";
import { t } from "../../i18n";
import { useChatState, usePlugin } from "../context";
import Markdown from "./Markdown";
import Message from "./Message";

const MessageList = () => {
	const { chat, settings } = usePlugin();
	const { answer } = useChatState();
	const conversation = chat.activeConversation;
	const container = useRef<HTMLDivElement>(null);
	const content = useRef<HTMLDivElement>(null);
	const messages = conversation?.messages ?? [];

	// Follow the end of the list until the user scrolls away from it.
	useLayoutEffect(() => {
		const list = container.current!;
		let following = true;
		const onScroll = () => {
			following =
				list.scrollHeight - list.scrollTop - list.clientHeight < 40;
		};
		const observer = new ResizeObserver(() => {
			if (following) list.scrollTop = list.scrollHeight;
		});
		list.scrollTop = list.scrollHeight;
		observer.observe(content.current!);
		list.addEventListener("scroll", onScroll);
		return () => {
			observer.disconnect();
			list.removeEventListener("scroll", onScroll);
		};
	}, [conversation?.id]);

	const writing =
		answer && answer.conversationId === conversation?.id ? answer : null;

	return (
		<div className="copilot-chat-messages" ref={container}>
			<div ref={content}>
				{!conversation && (
					<div className="copilot-chat-empty">{t("chat.empty")}</div>
				)}
				{messages.map((message, index) => (
					<Message
						key={message.id}
						message={message}
						title={conversation!.title}
						busy={!!answer}
						isLast={!writing && index === messages.length - 1}
					/>
				))}
				{writing && (
					<div
						className="copilot-chat-message mod-assistant"
						aria-busy="true"
					>
						{!writing.text ? (
							<div className="copilot-chat-thinking">
								{t("chat.thinking")}
							</div>
						) : settings.enableMarkdownRendering ? (
							<Markdown text={writing.text} />
						) : (
							<div className="copilot-chat-plain">
								{writing.text}
							</div>
						)}
					</div>
				)}
			</div>
		</div>
	);
};

export default MessageList;
