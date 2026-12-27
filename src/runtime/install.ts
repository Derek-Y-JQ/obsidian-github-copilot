import { createHash } from "crypto";
import { existsSync, readdirSync } from "fs";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "fs/promises";
import { homedir } from "os";
import { basename, dirname, join } from "path";
import { promisify } from "util";
import { gunzip } from "zlib";
import type { NativePackage } from "./packages";

/** Download a URL to a file, continuing a file that is already there. */
export type Download = (url: string, path: string) => Promise<void>;

/** Per-user folder outside the vault, so that sync services skip it. */
export function dataFolder(): string {
	const home = homedir();
	const base =
		process.platform === "win32"
			? process.env.LOCALAPPDATA || join(home, "AppData", "Local")
			: process.platform === "darwin"
				? join(home, "Library", "Application Support")
				: process.env.XDG_DATA_HOME || join(home, ".local", "share");
	return join(base, "obsidian-github-copilot");
}

/** Read the files of an uncompressed tar archive whose path has a prefix. */
export function readTar(tar: Buffer, prefix: string): Map<string, Buffer> {
	const files = new Map<string, Buffer>();
	const field = (start: number, length: number) =>
		tar
			.toString("utf8", start, start + length)
			.split("\0")[0]
			.trim();
	for (let offset = 0; offset + 512 <= tar.length; ) {
		const path = field(offset, 100);
		if (!path) break;
		const size = parseInt(field(offset + 124, 12), 8) || 0;
		const type = tar.toString("utf8", offset + 156, offset + 157);
		const start = offset + 512;
		if (start + size > tar.length) throw new Error("Truncated archive");
		if ((type === "0" || type === "\0") && path.startsWith(prefix)) {
			files.set(path, tar.subarray(start, start + size));
		}
		offset = start + Math.ceil(size / 512) * 512;
	}
	return files;
}

const currentPlatform = () => `${process.platform}-${process.arch}`;

const executablePath = (pkg: NativePackage, root: string, platform: string) =>
	join(
		root,
		`${basename(pkg.name)}-${pkg.version}-${platform}`,
		pkg.executable(platform),
	);

export const isInstalled = (pkg: NativePackage): boolean =>
	existsSync(executablePath(pkg, dataFolder(), currentPlatform()));

const running = new Map<string, Promise<string>>();

/**
 * Make sure a native package is installed below `root` and return the path of
 * its executable. The folder only gets its final name once it is complete, so
 * an interrupted download is retried the next time.
 */
export function installPackage(
	pkg: NativePackage,
	download: Download,
	root = dataFolder(),
	platform = currentPlatform(),
): Promise<string> {
	const id = basename(pkg.name);
	const executable = executablePath(pkg, root, platform);
	const target = dirname(executable);
	if (existsSync(executable)) return Promise.resolve(executable);

	const install = async () => {
		const integrity = pkg.integrity[platform];
		if (!integrity) throw new Error(`Unsupported platform: ${platform}`);
		const file = `${id}-${platform}-${pkg.version}.tgz`;
		const downloaded = `${target}.download`;
		await mkdir(root, { recursive: true });
		await download(
			`https://registry.npmjs.org/${pkg.name}-${platform}/-/${file}`,
			downloaded,
		);
		const archive = await readFile(downloaded);
		const digest = createHash("sha512").update(archive).digest("base64");
		if (`sha512-${digest}` !== integrity) {
			await rm(downloaded, { force: true });
			throw new Error(`${file} failed verification`);
		}
		const files = readTar(
			await promisify(gunzip)(archive),
			`package/${pkg.prefix(platform)}`,
		);

		const partial = `${target}.partial-${process.pid}`;
		await rm(partial, { recursive: true, force: true });
		await mkdir(partial, { recursive: true });
		for (const [path, content] of files) {
			await writeFile(join(partial, basename(path)), content);
		}
		await chmod(join(partial, pkg.executable(platform)), 0o755);
		await rm(target, { recursive: true, force: true });
		await rename(partial, target);
		await rm(downloaded, { force: true });
		await removeOldVersions(root, id, pkg.version);
		return executable;
	};

	const current = running.get(target);
	if (current) return current;
	const started = install().finally(() => running.delete(target));
	running.set(target, started);
	return started;
}

/** Remove other versions of a package; one that is in use is skipped. */
async function removeOldVersions(
	root: string,
	id: string,
	version: string,
): Promise<void> {
	const old = readdirSync(root).filter(
		(name) =>
			name.startsWith(`${id}-`) &&
			/^\d/.test(name.slice(id.length + 1)) &&
			!name.startsWith(`${id}-${version}-`),
	);
	for (const name of old) {
		await rm(join(root, name), { recursive: true, force: true }).catch(
			() => {},
		);
	}
}

/** Remove the language server and the old login that version 1.x kept. */
export async function removeLegacyFiles(pluginDir: string): Promise<void> {
	for (const name of readdirSync(pluginDir)) {
		if (
			name === "secure-credentials.dat" ||
			/^copilot-\d+\.\d+\.\d+(\.zip)?$/.test(name)
		) {
			await rm(join(pluginDir, name), { recursive: true, force: true });
		}
	}
}
