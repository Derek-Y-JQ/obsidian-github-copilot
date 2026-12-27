import { App, FileSystemAdapter } from "obsidian";

class Vault {
	public static DEFAULT_TAB_SIZE = 4;

	public static getBasePath(app: App): string {
		if (app.vault.adapter instanceof FileSystemAdapter) {
			return app.vault.adapter.getBasePath();
		}
		throw new Error("Cannot determine base path.");
	}

	public static getPluginPath(app: App): string {
		return `${this.getBasePath(app)}/${app.vault.configDir}/plugins/github-copilot`;
	}

	/** Whether a file is one of the excluded paths or inside one of them. */
	public static isFileExcluded(filePath: string, exclude: string[]): boolean {
		return exclude.some((entry) => {
			const path = entry.replace(/\/+$/, "");
			return (
				path === "" ||
				filePath === path ||
				filePath.startsWith(`${path}/`)
			);
		});
	}

	public static getTabSize(app: App): number {
		return (
			// @ts-expect-error - getConfig is not typed
			(app.vault.getConfig("tabSize") as number) || this.DEFAULT_TAB_SIZE
		);
	}
}

export default Vault;
