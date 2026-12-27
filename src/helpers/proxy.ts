interface ElectronRemote {
	remote?: {
		session?: {
			defaultSession: { resolveProxy(url: string): Promise<string> };
		};
	};
}

/** First HTTP proxy of a PAC result such as "PROXY host:port; DIRECT". */
export function parsePacResult(result: string): string {
	const first = result.split(";")[0].trim();
	const match = /^(PROXY|HTTPS) (\S+)$/i.exec(first);
	if (!match) return "";
	return `${match[1].toUpperCase() === "HTTPS" ? "https" : "http"}://${match[2]}`;
}

/** Proxies the operating system uses for a URL, as a PAC list. */
export async function resolveSystemProxy(
	url: string,
): Promise<string | undefined> {
	try {
		// eslint-disable-next-line @typescript-eslint/no-require-imports
		const electron = require("electron") as ElectronRemote;
		return await electron.remote?.session?.defaultSession.resolveProxy(url);
	} catch {
		return undefined;
	}
}

/** The HTTP proxy the operating system uses for a URL, or "" for none. */
export const systemProxy = async (url: string): Promise<string> =>
	parsePacResult((await resolveSystemProxy(url)) ?? "");

/** Describe a proxy URL from the settings as a PAC list. */
export function toPacResult(proxy: string): string {
	const { protocol, hostname, port } = new URL(proxy);
	const secure = protocol === "https:";
	return `${secure ? "HTTPS" : "PROXY"} ${hostname}:${port || (secure ? 443 : 80)}`;
}
