/* eslint-disable @typescript-eslint/no-explicit-any -- messages are untyped JSON */
import { PassThrough } from "stream";
import { join } from "path";
import { expect, it, vi } from "vitest";
import Documents from "../src/copilot/Documents";
import JsonRpc from "../src/copilot/JsonRpc";

function connect() {
	const input = new PassThrough();
	const output = new PassThrough();
	const sent: any[] = [];
	output.on("data", (data: Buffer) =>
		sent.push(JSON.parse(data.toString().split("\r\n\r\n")[1])),
	);
	const frame = (message: object) => {
		const body = Buffer.from(JSON.stringify(message));
		return Buffer.concat([
			Buffer.from(`Content-Length: ${body.length}\r\n\r\n`),
			body,
		]);
	};
	return { rpc: new JsonRpc(input, output), input, sent, frame };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

it("reads answers that are split inside a character or arrive together", async () => {
	const { rpc, input, frame } = connect();
	const answers = Promise.all([rpc.request("a"), rpc.request("b")]);
	const data = Buffer.concat([
		frame({ id: 2, result: "二" }),
		frame({ id: 1, result: "一" }),
	]);
	const cut = data.indexOf(Buffer.from("二")) + 1;
	input.write(data.subarray(0, cut));
	await settle();
	input.write(data.subarray(cut));
	expect(await answers).toEqual(["一", "二"]);
});

it("tells the server about aborted requests", async () => {
	const { rpc, sent } = connect();
	const abort = new AbortController();
	const request = rpc.request("slow", {}, abort.signal);
	abort.abort();
	await expect(request).rejects.toThrow("Aborted");
	await settle();
	expect(sent[1]).toMatchObject({
		method: "$/cancelRequest",
		params: { id: 1 },
	});
});

it("answers requests of the server", async () => {
	const { rpc, input, sent, frame } = connect();
	rpc.on("known", () => "yes");
	input.write(frame({ id: 7, method: "known" }));
	input.write(frame({ id: 8, method: "unknown" }));
	await settle();
	expect(sent.sort((a, b) => a.id - b.id)).toMatchObject([
		{ id: 7, result: "yes" },
		{ id: 8, error: { code: -32601 } },
	]);
});

it("fails open requests when the connection closes", async () => {
	const { rpc } = connect();
	const request = rpc.request("a");
	rpc.close(new Error("gone"));
	await expect(request).rejects.toThrow("gone");
	await expect(rpc.request("b")).rejects.toThrow("closed");
});

it("sends a changed document once and escapes its path", () => {
	const notify = vi.fn();
	const documents = new Documents({ notify } as unknown as JsonRpc);
	const path = join("/vault", "笔记 #1.md");
	expect(documents.sync(path, "a").uri).toMatch(
		/%E7%AC%94%E8%AE%B0%20%231\.md$/,
	);
	expect(documents.sync(path, "a").version).toBe(0);
	expect(documents.sync(path, "b").version).toBe(1);
	documents.close(path);
	documents.close(path);
	expect(notify.mock.calls.map(([method]) => method)).toEqual([
		"textDocument/didOpen",
		"textDocument/didChange",
		"textDocument/didClose",
	]);
});
