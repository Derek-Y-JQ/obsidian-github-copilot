/**
 * Stands in for the "async_hooks" module of Node.js in the Copilot SDK.
 *
 * Since Node.js 24, AsyncLocalStorage shares a slot in V8 with the task
 * attribution of Chromium. In the window of Obsidian both write to it, and
 * reading a store can then crash the whole window ("null prototype chain
 * root"). The value here is only available until the callback first waits. The
 * SDK needs it for longer only in workflows and to detect callbacks that start
 * another session, and the plugin uses neither.
 */
export class AsyncLocalStorage<T> {
	private store: T | undefined;

	getStore(): T | undefined {
		return this.store;
	}

	run<R, A extends unknown[]>(
		store: T,
		callback: (...args: A) => R,
		...args: A
	): R {
		const previous = this.store;
		this.store = store;
		try {
			return callback(...args);
		} finally {
			this.store = previous;
		}
	}
}
