import { getLanguage } from "obsidian";
import { en } from "./en";
import { zh } from "./zh";

export type TranslationKey = keyof typeof en;

/** Text in the language Obsidian is set to; English when not translated. */
export function t(
	key: TranslationKey,
	values: Record<string, string> = {},
): string {
	const text = (getLanguage().startsWith("zh") ? zh : en)[key];
	return text.replace(/\{(\w+)\}/g, (match, name) => values[name] ?? match);
}
