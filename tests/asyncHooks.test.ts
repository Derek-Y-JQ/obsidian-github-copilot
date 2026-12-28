import { expect, it } from "vitest";
import { AsyncLocalStorage } from "../src/runtime/asyncHooks";

it("keeps nested stores apart and restores them after errors", () => {
	const storage = new AsyncLocalStorage<number>();
	const result = storage.run(
		1,
		(text: string) => {
			expect(() =>
				storage.run(2, () => {
					expect(storage.getStore()).toBe(2);
					throw new Error("inner");
				}),
			).toThrow("inner");
			return `${text}${storage.getStore()}`;
		},
		"a",
	);
	expect(result).toBe("a1");
	expect(storage.getStore()).toBeUndefined();
});
