import { Notice } from "obsidian";
import { t } from "../i18n";
import { Progress, fetchFile } from "./fetchFile";
import { installPackage } from "./install";
import type { NativePackage } from "./packages";

export interface InstallStatus {
	/** What is going on, for example "42%, 59 / 140 MB, 3.1 MB/s". */
	text: string;
	/** Between 0 and 1; undefined while it cannot be told. */
	fraction?: number;
}

const megabytes = (bytes: number, digits = 0) =>
	(bytes / 1_000_000).toFixed(digits);

export function describeProgress(progress: Progress): InstallStatus {
	const { received, total, speed, retry } = progress;
	const fraction = total ? received / total : undefined;
	if (retry) {
		return {
			text: t("download.reconnecting", {
				retry: `${retry}`,
				received: megabytes(received),
			}),
			fraction,
		};
	}
	if (!total) return { text: t("download.connecting") };
	return {
		text: t("download.progress", {
			percent: `${Math.floor((received / total) * 100)}`,
			received: megabytes(received),
			total: megabytes(total),
			speed: megabytes(speed, 1),
		}),
		fraction,
	};
}

/**
 * Install a package. A notice shows the progress, and `onStatus` gets it for
 * other places; it is called with null in the end.
 */
export async function installWithNotice(
	pkg: NativePackage,
	title: string,
	onStatus: (status: InstallStatus | null) => void = () => {},
): Promise<string> {
	let notice: Notice | undefined;
	let text: HTMLElement;
	let bar: HTMLProgressElement;
	const show = (status: InstallStatus) => {
		if (!notice) {
			notice = new Notice("", 0);
			const { messageEl } = notice;
			messageEl.createDiv({ text: title });
			bar = messageEl.createEl("progress", { cls: "copilot-progress" });
			text = messageEl.createDiv();
		}
		text.setText(status.text);
		if (status.fraction === undefined) bar.removeAttribute("value");
		else bar.value = status.fraction;
		onStatus(status);
	};
	try {
		return await installPackage(pkg, async (url, path) => {
			await fetchFile(url, path, {
				onProgress: (progress) => show(describeProgress(progress)),
			}).catch((error) => {
				throw new Error(
					t("download.failed", { message: error.message }),
				);
			});
			show({ text: t("download.installing") });
		});
	} finally {
		notice?.hide();
		onStatus(null);
	}
}
