import { existsSync } from "fs";
import { copyFile, readFile, rename, writeFile } from "fs/promises";

export interface LinkedNote {
	path: string;
	filename: string;
	content: string;
}

export interface ChatMessage {
	id: string;
	role: "user" | "assistant";
	content: string;
	timestamp: number;
	linkedNotes?: LinkedNote[];
	/** Why an answer is missing or incomplete. */
	error?: string;
}

export interface Conversation {
	id: string;
	title: string;
	messages: ChatMessage[];
	createdAt: number;
	updatedAt: number;
}

export interface History {
	conversations: Conversation[];
	activeConversationId: string | null;
}

export const MAX_CONVERSATIONS = 200;

const TITLE_LENGTH = 40;

export function createMessage(
	role: ChatMessage["role"],
	content: string,
	linkedNotes: LinkedNote[] = [],
): ChatMessage {
	return {
		id: crypto.randomUUID(),
		role,
		content,
		timestamp: Date.now(),
		...(linkedNotes.length ? { linkedNotes } : {}),
	};
}

export function createConversation(firstMessage: string): Conversation {
	const line = firstMessage.trim().split("\n")[0];
	const characters = Array.from(line);
	const now = Date.now();
	return {
		id: crypto.randomUUID(),
		title:
			characters.length > TITLE_LENGTH
				? `${characters.slice(0, TITLE_LENGTH).join("")}…`
				: line,
		messages: [],
		createdAt: now,
		updatedAt: now,
	};
}

/** Conversations whose title or messages contain every word of the query. */
export function searchConversations(
	conversations: Conversation[],
	query: string,
): Conversation[] {
	const words = query.toLowerCase().split(/\s+/).filter(Boolean);
	return conversations
		.filter(({ title, messages }) => {
			const text = [title, ...messages.map(({ content }) => content)]
				.join("\n")
				.toLowerCase();
			return words.every((word) => text.includes(word));
		})
		.sort((a, b) => b.updatedAt - a.updatedAt);
}

/** The text the model gets for a message, including the linked notes. */
export function promptText({ content, linkedNotes = [] }: ChatMessage): string {
	const notes = linkedNotes.map(
		(note) =>
			`<note path=${JSON.stringify(note.path)}>\n${note.content}\n</note>`,
	);
	return [content, ...notes].join("\n\n");
}

/** A prompt that repeats earlier messages, for a session without them. */
export function promptWithHistory(
	history: ChatMessage[],
	message: ChatMessage,
): string {
	const earlier = history.filter(({ content }) => content);
	if (!earlier.length) return promptText(message);
	return [
		"This continues an earlier conversation. Its messages so far:",
		"<conversation>",
		...earlier.map(
			(item) => `<${item.role}>\n${promptText(item)}\n</${item.role}>`,
		),
		"</conversation>",
		"Reply to the next message:",
		promptText(message),
	].join("\n\n");
}

/** Read the saved conversations. An unreadable file is kept as a copy. */
export async function loadHistory(path: string): Promise<History> {
	const empty: History = { conversations: [], activeConversationId: null };
	if (!existsSync(path)) return empty;
	try {
		const data = JSON.parse(await readFile(path, "utf8")) as History;
		if (!Array.isArray(data.conversations)) return empty;
		return {
			// Version 1.x also stored conversations without messages.
			conversations: data.conversations
				.filter(({ messages }) => messages?.length)
				.map(({ id, title, messages, createdAt, updatedAt }) => ({
					id,
					title,
					messages,
					createdAt,
					updatedAt,
				})),
			activeConversationId: data.activeConversationId ?? null,
		};
	} catch (error) {
		await copyFile(path, `${path}.${Date.now()}.bak`);
		throw error;
	}
}

export async function saveHistory(
	path: string,
	history: History,
): Promise<void> {
	const conversations = [...history.conversations]
		.sort((a, b) => b.updatedAt - a.updatedAt)
		.slice(0, MAX_CONVERSATIONS);
	// Replace the file in one step, so that a crash cannot truncate it.
	const temporary = `${path}.tmp`;
	await writeFile(
		temporary,
		JSON.stringify({ ...history, conversations }, null, 2),
	);
	await rename(temporary, path);
}
