import { createHash } from "crypto";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	statSync,
	writeFileSync,
} from "fs";
import { writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { gzipSync } from "zlib";
import { beforeEach, expect, it, vi } from "vitest";
import {
	Download,
	installPackage,
	readTar,
	removeLegacyFiles,
} from "../src/runtime/install";
import type { NativePackage } from "../src/runtime/packages";

function tar(files: Record<string, string>): Buffer {
	const blocks = Object.entries(files).flatMap(([path, content]) => {
		const header = Buffer.alloc(512);
		header.write(path, 0);
		header.write(content.length.toString(8).padStart(11, "0"), 124);
		header.write("0", 156);
		const body = Buffer.alloc(Math.ceil(content.length / 512) * 512);
		body.write(content);
		return [header, body];
	});
	return Buffer.concat([...blocks, Buffer.alloc(1024)]);
}

const archive = gzipSync(
	tar({
		"package/package.json": "{}",
		"package/bin/tool": "program",
		"package/bin/lib": "x".repeat(700),
	}),
);
const pkg: NativePackage = {
	name: "@scope/tool",
	version: "2.0.0",
	prefix: () => "bin/",
	executable: () => "tool",
	integrity: {
		"linux-x64": `sha512-${createHash("sha512").update(archive).digest("base64")}`,
	},
};
const save = (content: Buffer) => (_url: string, path: string) =>
	writeFile(path, content);

let root: string;
beforeEach(() => (root = mkdtempSync(join(tmpdir(), "copilot-"))));

const install = (download: Download, platform = "linux-x64") =>
	installPackage(pkg, download, root, platform);

it("installs the files once and removes older versions", async () => {
	mkdirSync(join(root, "tool-1.0.0-linux-x64"));
	mkdirSync(join(root, "chat"));
	const download = vi.fn(save(archive));
	const [first, second] = await Promise.all([
		install(download),
		install(download),
	]);
	expect(first).toBe(second);
	expect(await install(download)).toBe(first);
	expect(download.mock.calls.map(([url]) => url)).toEqual([
		"https://registry.npmjs.org/@scope/tool-linux-x64/-/tool-linux-x64-2.0.0.tgz",
	]);
	expect(readFileSync(first, "utf8")).toBe("program");
	if (process.platform !== "win32")
		expect(statSync(first).mode & 0o111).toBeTruthy();
	expect(readdirSync(root).sort()).toEqual(["chat", "tool-2.0.0-linux-x64"]);
	expect(readdirSync(join(root, "tool-2.0.0-linux-x64")).sort()).toEqual([
		"lib",
		"tool",
	]);
});

it("rejects a changed archive and can be tried again", async () => {
	await expect(install(save(gzipSync(tar({}))))).rejects.toThrow(
		"verification",
	);
	await expect(
		install(() => Promise.reject(new Error("offline"))),
	).rejects.toThrow("offline");
	expect(existsSync(await install(save(archive)))).toBe(true);
});

it("names an unsupported platform", async () => {
	await expect(install(save(archive), "sunos-x64")).rejects.toThrow(
		"sunos-x64",
	);
});

it("notices a truncated archive", () => {
	expect(() =>
		readTar(tar({ a: "x".repeat(600) }).subarray(0, 700), ""),
	).toThrow("Truncated");
});

it("removes only the leftovers of version 1.x", async () => {
	mkdirSync(join(root, "copilot-1.2.4"));
	for (const name of [
		"copilot-1.2.4.zip",
		"secure-credentials.dat",
		"data.json",
		"conversations.json",
		"copilot-notes",
	]) {
		writeFileSync(join(root, name), "");
	}
	await removeLegacyFiles(root);
	expect(readdirSync(root).sort()).toEqual([
		"conversations.json",
		"copilot-notes",
		"data.json",
	]);
});
