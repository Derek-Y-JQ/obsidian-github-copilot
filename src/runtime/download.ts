import { Notice, requestUrl } from "obsidian";
import { installPackage } from "./install";
import type { NativePackage } from "./packages";

/** Install a package while a notice tells the user what is going on. */
export async function installWithNotice(
	pkg: NativePackage,
	message: string,
): Promise<string> {
	let notice: Notice | undefined;
	try {
		return await installPackage(
			pkg,
			async (url) => (await requestUrl({ url })).arrayBuffer,
			() => (notice = new Notice(message, 0)),
		);
	} finally {
		notice?.hide();
	}
}
