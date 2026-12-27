/* eslint-disable @typescript-eslint/no-explicit-any -- messages are untyped JSON */
import { Readable, Writable } from "stream";

type Handler = (params: any) => unknown;

interface Pending {
	resolve: (value: any) => void;
	reject: (error: Error) => void;
}

export class RpcError extends Error {
	constructor(
		readonly code: number,
		message: string,
	) {
		super(message);
	}
}

/** Minimal JSON-RPC 2.0 endpoint using the LSP base protocol framing. */
export default class JsonRpc {
	private buffer: Buffer = Buffer.alloc(0);
	private nextId = 1;
	private closed = false;
	private pending = new Map<number, Pending>();
	private handlers = new Map<string, Handler>();

	constructor(
		input: Readable,
		private output: Writable,
		private log: (message: string) => void = () => {},
	) {
		input.on("data", (chunk: Buffer) => this.receive(chunk));
		output.on("error", (error) => this.close(error));
	}

	/** Handle a notification or a request sent by the server. */
	on(method: string, handler: Handler): void {
		this.handlers.set(method, handler);
	}

	notify(method: string, params: unknown = {}): void {
		this.send({ method, params });
	}

	request<T>(
		method: string,
		params: unknown = {},
		signal?: AbortSignal,
	): Promise<T> {
		return new Promise<T>((resolve, reject) => {
			if (this.closed) return reject(new Error("Connection closed"));
			if (signal?.aborted) return reject(new Error("Aborted"));
			const id = this.nextId++;
			const abort = () => {
				this.pending.delete(id);
				this.notify("$/cancelRequest", { id });
				reject(new Error("Aborted"));
			};
			const settle = () => signal?.removeEventListener("abort", abort);
			this.pending.set(id, {
				resolve: (value) => (settle(), resolve(value)),
				reject: (error) => (settle(), reject(error)),
			});
			signal?.addEventListener("abort", abort, { once: true });
			this.send({ id, method, params });
		});
	}

	close(reason: Error = new Error("Connection closed")): void {
		if (this.closed) return;
		this.closed = true;
		for (const { reject } of this.pending.values()) reject(reason);
		this.pending.clear();
	}

	private send(message: object): void {
		if (this.closed) return;
		const body = JSON.stringify({ jsonrpc: "2.0", ...message });
		this.output.write(
			`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
		);
	}

	private receive(chunk: Buffer): void {
		this.buffer = Buffer.concat([this.buffer, chunk]);
		for (;;) {
			const headerEnd = this.buffer.indexOf("\r\n\r\n");
			if (headerEnd < 0) return;
			const header = this.buffer.toString("ascii", 0, headerEnd);
			const length = /Content-Length: *(\d+)/i.exec(header);
			const start = headerEnd + 4;
			if (!length) {
				this.buffer = this.buffer.subarray(start);
				continue;
			}
			const end = start + Number(length[1]);
			if (this.buffer.length < end) return;
			const body = this.buffer.toString("utf8", start, end);
			this.buffer = this.buffer.subarray(end);
			try {
				void this.dispatch(JSON.parse(body));
			} catch (error) {
				this.log(`Invalid message from server: ${error}`);
			}
		}
	}

	private async dispatch(message: any): Promise<void> {
		if (!message.method) {
			const pending = this.pending.get(message.id);
			if (!pending) return;
			this.pending.delete(message.id);
			if (message.error) {
				const { code, message: text } = message.error;
				pending.reject(new RpcError(code, text));
			} else {
				pending.resolve(message.result);
			}
			return;
		}

		const handler = this.handlers.get(message.method);
		const isRequest = message.id !== undefined;
		if (!handler) {
			if (isRequest) {
				this.send({
					id: message.id,
					error: { code: -32601, message: "Method not found" },
				});
			}
			return;
		}
		try {
			const result = await handler(message.params);
			if (isRequest)
				this.send({ id: message.id, result: result ?? null });
		} catch (error) {
			this.log(`Error in ${message.method}: ${error}`);
			if (isRequest) {
				this.send({
					id: message.id,
					error: { code: -32603, message: String(error) },
				});
			}
		}
	}
}
