import { mkdtempSync, readFileSync, writeFileSync } from "fs";
import { createServer, RequestListener, Server } from "http";
import { AddressInfo } from "net";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { describeProgress } from "../src/runtime/download";
import { fetchFile, Progress } from "../src/runtime/fetchFile";

const content = Buffer.from("0123456789".repeat(1000));
let server: Server;
let path: string;
let ranges: (string | undefined)[];
let reports: Progress[];

beforeEach(() => {
	path = join(mkdtempSync(join(tmpdir(), "copilot-")), "file");
	ranges = [];
	reports = [];
});
afterEach(() => {
	server.closeAllConnections();
	server.close();
});

/** Download from a server whose n-th answer is sent by `answers[n]`. */
async function download(...answers: RequestListener[]) {
	server = createServer((request, response) => {
		ranges.push(request.headers.range);
		const index = Math.min(ranges.length, answers.length) - 1;
		answers[index](request, response);
	});
	await new Promise<void>((resolve) => server.listen(0, resolve));
	await fetchFile(
		`http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
		path,
		{
			onProgress: (progress) => reports.push(progress),
			stallTimeout: 100,
			retryDelay: 1,
			maxRetries: 2,
		},
	);
}

/** Send the requested part, or only its first bytes and then nothing. */
const send =
	(
		limit = Infinity,
		then: "end" | "stall" | "break" = "end",
	): RequestListener =>
	(request, response) => {
		const start = Number(/\d+/.exec(request.headers.range ?? "")?.[0] ?? 0);
		const rest = content.subarray(start);
		response.writeHead(start ? 206 : 200, {
			"content-length": rest.length,
		});
		response.write(rest.subarray(0, limit), () => {
			if (then === "end") response.end();
			if (then === "break") setTimeout(() => response.destroy(), 20);
		});
	};

it("reports the progress", async () => {
	await download(send());
	expect(readFileSync(path).equals(content)).toBe(true);
	expect(reports[0]).toMatchObject({ received: 0, total: 0 });
	expect(reports.at(-1)).toMatchObject({
		received: 10000,
		total: 10000,
		retry: 0,
	});
});

it("continues after a stall and after a broken connection", async () => {
	await download(send(3000, "stall"), send(2000, "break"), send());
	expect(ranges).toEqual([undefined, "bytes=3000-", "bytes=5000-"]);
	expect(readFileSync(path).equals(content)).toBe(true);
	expect(
		reports.some(({ retry, received }) => retry === 1 && received === 3000),
	).toBe(true);
});

it("continues a file from an earlier start", async () => {
	writeFileSync(path, content.subarray(0, 4000));
	await download(send());
	expect(ranges).toEqual(["bytes=4000-"]);
	expect(readFileSync(path).equals(content)).toBe(true);
});

it("accepts a file that is already complete", async () => {
	writeFileSync(path, content);
	await download((_request, response) => response.writeHead(416).end());
	expect(readFileSync(path).equals(content)).toBe(true);
});

it("starts again when the server cannot continue", async () => {
	writeFileSync(path, "x".repeat(20000));
	await download((_request, response) => response.end(content));
	expect(readFileSync(path).equals(content)).toBe(true);
});

it("gives up when nothing arrives, but keeps what is there", async () => {
	await expect(
		download(send(3000, "stall"), send(0, "stall")),
	).rejects.toThrow();
	expect(ranges).toHaveLength(3);
	expect(readFileSync(path)).toHaveLength(3000);
});

it("does not repeat a request the server refuses", async () => {
	await expect(
		download((_request, response) => response.writeHead(403).end()),
	).rejects.toThrow("HTTP 403");
	expect(ranges).toHaveLength(1);
});

it("describes the progress", () => {
	const progress = {
		received: 58_900_000,
		total: 140_300_000,
		speed: 3_210_000,
		retry: 0,
	};
	expect(describeProgress(progress).text).toBe("41%，59 / 140 MB，3.2 MB/s");
	expect(describeProgress({ ...progress, retry: 2 }).text).toContain(
		"第 2 次",
	);
	expect(
		describeProgress({ ...progress, total: 0 }).fraction,
	).toBeUndefined();
});
