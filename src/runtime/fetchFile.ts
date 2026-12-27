import { existsSync } from "fs";
import { open, stat, writeFile } from "fs/promises";

export interface Progress {
	/** Bytes on disk, and bytes in total (0 while unknown). */
	received: number;
	total: number;
	/** Bytes per second over the last few seconds. */
	speed: number;
	/** Number of the current attempt to reconnect; 0 while data arrives. */
	retry: number;
}

export interface FetchOptions {
	onProgress?: (progress: Progress) => void;
	/** Reconnect when no data has arrived for this long. */
	stallTimeout?: number;
	/** Wait before the first retry; it doubles with every further one. */
	retryDelay?: number;
	/** Give up after this many attempts in a row that brought no data. */
	maxRetries?: number;
}

const REPORT_INTERVAL = 250;
const SPEED_WINDOW = 3000;

class HttpError extends Error {}

/**
 * Download a file and report the progress. A connection that breaks or stalls
 * is opened again, and the download continues where it stopped, also when the
 * file is left over from an earlier attempt.
 */
export async function fetchFile(
	url: string,
	path: string,
	{
		onProgress = () => {},
		stallTimeout = 20_000,
		retryDelay = 1000,
		maxRetries = 5,
	}: FetchOptions = {},
): Promise<void> {
	if (!existsSync(path)) await writeFile(path, "");
	const progress: Progress = {
		received: (await stat(path)).size,
		total: 0,
		speed: 0,
		retry: 0,
	};
	const report = () => onProgress({ ...progress });
	report();

	for (;;) {
		const before = progress.received;
		try {
			await receive(url, path, progress, report, stallTimeout);
			report();
			return;
		} catch (error) {
			// Asking again does not change the answer of the server.
			if (error instanceof HttpError) throw error;
			progress.retry =
				progress.received > before ? 1 : progress.retry + 1;
			progress.speed = 0;
			if (progress.retry > maxRetries) throw error;
			report();
			const delay = retryDelay * 2 ** (progress.retry - 1);
			await new Promise((resolve) => setTimeout(resolve, delay));
		}
	}
}

/** Receive the rest of the file over one connection. */
async function receive(
	url: string,
	path: string,
	progress: Progress,
	report: () => void,
	stallTimeout: number,
): Promise<void> {
	const abort = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const expectData = () => {
		clearTimeout(timer);
		timer = setTimeout(
			() => abort.abort(new Error("The server stopped sending data")),
			stallTimeout,
		);
	};
	const file = await open(path, "r+");
	try {
		expectData();
		const response = await fetch(url, {
			signal: abort.signal,
			cache: "no-store",
			headers: progress.received
				? { Range: `bytes=${progress.received}-` }
				: {},
		});
		// There is nothing left to send: the file was already complete.
		if (response.status === 416) return;
		if (response.status >= 500 || response.status === 429) {
			throw new Error(`HTTP ${response.status}`);
		}
		if (!response.ok || !response.body) {
			throw new HttpError(`HTTP ${response.status}`);
		}
		if (response.status !== 206) {
			await file.truncate(0);
			progress.received = 0;
		}
		const length = Number(response.headers.get("content-length"));
		progress.total = length ? progress.received + length : 0;

		const samples = [{ time: Date.now(), received: progress.received }];
		let reported = 0;
		const reader = response.body.getReader();
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			expectData();
			await file.write(value, 0, value.length, progress.received);
			progress.received += value.length;
			progress.retry = 0;

			const now = Date.now();
			if (now - reported < REPORT_INTERVAL) continue;
			reported = now;
			samples.push({ time: now, received: progress.received });
			while (samples.length > 2 && now - samples[0].time > SPEED_WINDOW) {
				samples.shift();
			}
			const [oldest] = samples;
			progress.speed =
				((progress.received - oldest.received) * 1000) /
				Math.max(1, now - oldest.time);
			report();
		}
		if (progress.received < progress.total) {
			throw new Error("The connection was closed too early");
		}
	} finally {
		clearTimeout(timer);
		abort.abort();
		await file.close();
	}
}
