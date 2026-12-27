/** The unfinished [[link before the cursor, if there is one. */
export function linkQuery(
	text: string,
	cursor: number,
): { start: number; query: string } | null {
	const start = text.lastIndexOf("[[", cursor - 1);
	if (start < 0 || start + 2 > cursor) return null;
	const query = text.slice(start + 2, cursor);
	return /[\]\n|#]/.test(query) ? null : { start, query };
}

/** Targets of the [[links]] in a text, without headings and aliases. */
export function linkTargets(text: string): string[] {
	const targets = [...text.matchAll(/\[\[([^\]\n]+)\]\]/g)].map((match) =>
		match[1].split(/[#|]/)[0].trim(),
	);
	return [...new Set(targets.filter(Boolean))];
}
