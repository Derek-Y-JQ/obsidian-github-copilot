import {
	mkdtempSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	writeFileSync,
} from "fs";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FileSystemAdapter } from "./obsidian-stub";
import ChatStore from "../src/chat/ChatStore";
import type { Question } from "../src/chat/CopilotChatClient";
import {
	createMessage,
	loadHistory,
	saveHistory,
	searchConversations,
} from "../src/chat/conversations";
import { linkQuery, linkTargets } from "../src/chat/linkQuery";
import { noteName } from "../src/chat/noteActions";
import { safeMarkdown } from "../src/chat/safeMarkdown";
import { loadSettings } from "../src/settings/settings";

const client = vi.hoisted(() => ({
	start: vi.fn(async () => {}),
	stop: vi.fn(async () => {}),
	isSignedIn: vi.fn(async () => true),
	listModels: vi.fn(async () => [
		{ id: "one", name: "One", efforts: [] },
		{ id: "auto", name: "Auto", efforts: ["low", "high"] },
	]),
	ask: vi.fn(),
	signOut: vi.fn(),
}));
vi.mock("../src/chat/CopilotChatClient", () => ({
	CopilotChatClient: vi.fn(function () {
		return client;
	}),
}));
vi.mock("../src/runtime/install", async (original) => ({
	...(await original<object>()),
	isInstalled: () => true,
}));
vi.mock("../src/runtime/download", () => ({
	installWithNotice: async () => "/runtime",
}));

let path: string;
let chat: ChatStore;
let settings: ReturnType<typeof loadSettings>;

const createStore = async () => {
	settings = loadSettings(null);
	const store = new ChatStore({
		settings,
		manifest: { version: "2.0.0" },
		saveSettings: async () => {},
		app: {
			vault: {
				configDir: ".obsidian",
				adapter: new FileSystemAdapter(base),
			},
		},
	} as never);
	await store.start();
	return store;
};

let base: string;
beforeEach(async () => {
	vi.clearAllMocks();
	client.ask.mockImplementation(async ({ onText }: Question) => {
		onText("ans");
		return "answer";
	});
	base = mkdtempSync(join(tmpdir(), "vault-"));
	path = join(base, ".obsidian/plugins/github-copilot/conversations.json");
	mkdirSync(dirname(path), { recursive: true });
	chat = await createStore();
});

const texts = () =>
	chat.activeConversation?.messages.map(({ content }) => content);
const asked = (index: number) => client.ask.mock.calls[index][0] as Question;
const saved = () => vi.waitFor(() => JSON.parse(readFileSync(path, "utf8")));

describe("ChatStore", () => {
	it("answers, saves and continues in the same session", async () => {
		expect(chat.getState().status).toBe("ready");
		await chat.send("first");
		await chat.send("second");
		expect(texts()).toEqual(["first", "answer", "second", "answer"]);
		expect(asked(0)).toMatchObject({
			model: "auto",
			prompt: "first",
			fullPrompt: "first",
		});
		expect(asked(1).context).toBe(asked(0).nextContext);
		expect(asked(1).fullPrompt).toContain(
			"<user>\n\nfirst\n\n</user>".replace(/\n\n/g, "\n"),
		);
		await vi.waitFor(async () =>
			expect((await saved()).conversations[0].messages).toHaveLength(4),
		);
	});

	it("sends attachments once and repeats linked notes in a new session", async () => {
		const note = { path: "n.md", filename: "n", content: "NOTE" };
		chat.attach(note);
		chat.attach(note);
		await chat.send("about it", [note]);
		expect(chat.getState().attachments).toEqual([]);
		expect(asked(0).prompt.split("NOTE")).toHaveLength(2);
		settings.chatModel = "one";
		await chat.send("more");
		expect(asked(1).context).not.toBe(asked(0).nextContext);
		expect(asked(1).fullPrompt).toContain("NOTE");
	});

	it("regenerates and edits from the right message", async () => {
		await chat.send("first");
		await chat.send("second");
		await chat.regenerate();
		expect(texts()).toEqual(["first", "answer", "second", "answer"]);
		await chat.editMessage(
			chat.activeConversation!.messages[0].id,
			"changed",
		);
		expect(texts()).toEqual(["changed", "answer"]);
		expect(asked(3).fullPrompt).toBe("changed");
	});

	it("keeps a stopped answer and ignores a second message meanwhile", async () => {
		client.ask.mockImplementation(
			({ onText, signal }: Question) =>
				new Promise((resolve) => {
					onText("half");
					signal.addEventListener("abort", () => resolve("half"));
				}),
		);
		const sending = chat.send("first");
		await chat.send("ignored");
		chat.stop();
		await sending;
		expect(texts()).toEqual(["first", "half"]);
		expect(chat.activeConversation!.messages[1].error).toBeTruthy();
		expect(chat.getState().answer).toBeNull();
	});

	it("shows an error with the partial answer", async () => {
		client.ask.mockImplementation(async ({ onText }: Question) => {
			onText("part");
			throw new Error("limit reached");
		});
		await chat.send("first");
		expect(chat.activeConversation!.messages[1]).toMatchObject({
			content: "part",
			error: "limit reached",
		});
	});

	it("does not bring back a conversation deleted while it is answered", async () => {
		client.ask.mockImplementation(
			({ signal }: Question) =>
				new Promise((resolve) =>
					signal.addEventListener("abort", () => resolve("late")),
				),
		);
		const sending = chat.send("first");
		chat.deleteConversation(chat.getState().activeConversationId!);
		await sending;
		expect(chat.getState().conversations).toEqual([]);
	});

	it("passes on only an effort the model supports", async () => {
		settings.chatEffort = "high";
		expect(chat.effort).toBe("high");
		settings.chatModel = "one";
		expect(chat.effort).toBeUndefined();
	});

	it("reports a failed start and can start again", async () => {
		await chat.close();
		client.start.mockRejectedValueOnce(new Error("broken"));
		await chat.start();
		expect(chat.getState()).toMatchObject({
			status: "error",
			statusMessage: "broken",
		});
		await chat.start();
		expect(chat.getState().status).toBe("ready");
	});
});

describe("history", () => {
	it("reads version 1.x files and keeps unreadable ones", async () => {
		const messages = [{ ...createMessage("user", "hi"), id: "1" }];
		writeFileSync(
			path,
			JSON.stringify({
				conversations: [
					{
						id: "a",
						title: "A",
						messages,
						createdAt: 1,
						updatedAt: 1,
						model: { value: "x" },
					},
					{ id: "b", title: "New Conversation", messages: [] },
				],
				activeConversationId: "a",
			}),
		);
		expect(await loadHistory(path)).toEqual({
			conversations: [
				{ id: "a", title: "A", messages, createdAt: 1, updatedAt: 1 },
			],
			activeConversationId: "a",
		});
		writeFileSync(path, "{broken");
		await expect(loadHistory(path)).rejects.toThrow();
		expect(
			readdirSync(dirname(path)).some((name) => name.endsWith(".bak")),
		).toBe(true);
	});

	it("keeps the 200 latest conversations and finds text in messages", async () => {
		const conversations = Array.from({ length: 205 }, (_, n) => ({
			id: `${n}`,
			title: `Title ${n}`,
			messages: [createMessage("user", n === 7 ? "量子 Computer" : "x")],
			createdAt: n,
			updatedAt: n,
		}));
		await saveHistory(path, { conversations, activeConversationId: null });
		const loaded = (await loadHistory(path)).conversations;
		expect([loaded.length, loaded[0].id, loaded[199].id]).toEqual([
			200,
			"204",
			"5",
		]);
		expect(
			searchConversations(loaded, "computer 量子").map(({ id }) => id),
		).toEqual(["7"]);
	});
});

it("finds links in the message box", () => {
	expect(linkQuery("see [[no", 8)).toEqual({ start: 4, query: "no" });
	expect(linkQuery("see [[note]] x", 14)).toBeNull();
	expect(linkQuery("see [[no", 5)).toBeNull();
	expect(linkQuery("", 0)).toBeNull();
	expect(linkTargets("[[a/b#h|c]] [[a/b]] [[笔记]]")).toEqual([
		"a/b",
		"笔记",
	]);
});

it("makes valid note names", () => {
	expect(noteName('a/b: "c"?')).toBe("a b c");
	expect(noteName("???")).toBe("Copilot");
});

describe("safeMarkdown", () => {
	it("shows code of other plugins as text", () => {
		for (const start of ["```", "~~~~", "> ```", "- ```", "1. > ``` "]) {
			expect(safeMarkdown(`${start}DataviewJS x`)).toBe(`${start}text`);
		}
		expect(safeMarkdown("```run-python")).toBe("```text");
		expect(safeMarkdown("```chart", (name) => name === "chart")).toBe(
			"```text",
		);
		expect(safeMarkdown("```mermaid", () => true)).toBe("```mermaid");
		expect(safeMarkdown("```js\nlet a = `$b`;")).toBe(
			"```js\nlet a = `$b`;",
		);
		expect(safeMarkdown("`$= dv`")).not.toContain("`$=");
	});
	it("loads nothing from the network", () => {
		expect(safeMarkdown("![a](https://x/y.png)")).toBe(
			"[a](https://x/y.png)",
		);
		expect(safeMarkdown("![[local.png]]")).toBe("![[local.png]]");
		expect(safeMarkdown('<IMG src="https://x">')).toBe(
			'&lt;IMG src="https://x">',
		);
	});
});
