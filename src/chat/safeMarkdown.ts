/** Code blocks that Obsidian or common plugins execute instead of show. */
const EXECUTED = new Set([
	"base",
	"button",
	"dataview",
	"dataviewjs",
	"js-engine",
	"meta-bind",
	"meta-bind-button",
	"meta-bind-js-view",
	"query",
	"tasks",
	"templater",
]);

const FENCE =
	/^((?:[\s>]|[-*+]\s|\d+[.)]\s)*(?:`{3,}|~{3,})[ \t]*)([^\s`]+)(.*)$/;

const LOADING_TAG =
	/<(?=\/?(?:img|picture|source|video|audio|track|iframe|embed|object|svg|link|style|base|form)\b)/gi;

/**
 * Make an answer safe to render. Its content can be influenced by the notes
 * and pages it is about, so it may neither run code through other plugins nor
 * load anything from the network.
 */
export function safeMarkdown(
	markdown: string,
	isExecuted: (language: string) => boolean = () => false,
): string {
	return markdown
		.split("\n")
		.map((line) => {
			const fence = FENCE.exec(line);
			if (!fence) return safeLine(line);
			const language = fence[2].toLowerCase();
			return language !== "mermaid" &&
				(EXECUTED.has(language) ||
					language.startsWith("run-") ||
					isExecuted(language))
				? `${fence[1]}text`
				: line;
		})
		.join("\n");
}

function safeLine(line: string): string {
	return (
		line
			// Dataview runs inline code that starts with "$=".
			.replace(/(`\s*)\$=/g, "$1\u2060$=")
			// Show images as links; ![[embeds]] only read the vault.
			.replace(/!\[(?!\[)/g, "[")
			.replace(LOADING_TAG, "&lt;")
	);
}
