export interface NativePackage {
	/** npm package name without the platform suffix. */
	name: string;
	version: string;
	/** Files to unpack, as a path prefix inside the package. */
	prefix: (platform: string) => string;
	executable: (platform: string) => string;
	/** `npm view <name>-<platform>@<version> dist.integrity` */
	integrity: Record<string, string>;
}

const exe = (platform: string) => (platform.startsWith("win32") ? ".exe" : "");

export const LANGUAGE_SERVER: NativePackage = {
	name: "@github/copilot-language-server",
	version: "1.583.0",
	prefix: (platform) => `copilot-language-server${exe(platform)}`,
	executable: (platform) => `copilot-language-server${exe(platform)}`,
	integrity: {
		"darwin-arm64":
			"sha512-COD9rSrXhZgptukFQXiK2LdjfGY2pFW2NtRSZb6FQxFAppBEN9MypLm8J78xc4R5woLI0UVVD7yx5bb0ISjq8A==",
		"darwin-x64":
			"sha512-brenum0z7TJX7PUGN36vyvGhGO2ZM/CI9mqi8PLFDPJUvQb6mY5RljmZeBWQQLOxa3e7c6CUllklebqxtFeXAQ==",
		"win32-x64":
			"sha512-8wqKhJxJqTfw3U0aYbEFXJtGUz8uHAIolBYZpQMejiDSvIBNR4vWoJWLDRyf+TRZIEKm6M9pVJckFZKxkb4/4A==",
		"win32-arm64":
			"sha512-14gAdkfwXmZCcQQxX1tLnr6900cOIWiD6wKHkNPV7CrSKTNKLOjXgYPTxS4Hw6NFh5ARQmSAyPVZw9aX04Kmdg==",
		"linux-x64":
			"sha512-QwEe3mLQcKEgeD+9tjEQxuD+yQAEHiOqMf6LNOBcZGdpw1GONxSiYRFBT3AzoCtQgWx26dN2mptoxJUkxlaO8Q==",
		"linux-arm64":
			"sha512-5J9tfgLXL8NJpC/c952kcoU3gDX5l51gCqQTuHI4kCjBwByybt42XP+YBEfvlw5uFmb8TlSaImTbDvcd0j+/uA==",
	},
};

/** Keep the version equal to @microsoft/copilot-sdk in package.json. */
export const CHAT_RUNTIME: NativePackage = {
	name: "@microsoft/copilot-sdk",
	version: "2.0.16",
	prefix: (platform) => `prebuilds/${platform}/`,
	executable: (platform) => `copilot-runtime${exe(platform)}`,
	integrity: {
		"darwin-arm64":
			"sha512-u4HI+WyZCZh80S/hYpiTzsBZ0yzkjFEz2vhLcCJIYHVZDcJ8QkMmEFlCFnBT5byGc0VctrPBr9wzc3pGBpv4nQ==",
		"darwin-x64":
			"sha512-yStb+HwFXHv8p9zAQVKC0wd4syI/7MeKbwxqYUeDffP1wTIN95Q7STb7nJoD3YMsqwPKH+tvEpSIr1H2PrDssQ==",
		"win32-x64":
			"sha512-ulFSaRYoaG9iyr80msxvPCkKej4k70KT1eIhuwKYMxiX9RDHI4RaK/M4Wb+JGJVAXOiSZItGe01/+1qYnMevsw==",
		"win32-arm64":
			"sha512-eS8Zv77URHDB0FncokuCX55U6VKfYxI+QtSS6GDN4Gn53vk43wwGMKlsbaFRRNv3jr7porKR6wM5K8kaHoEiXg==",
		"linux-x64":
			"sha512-GOMrPzcwbcKgehRsRuCJXEU1YnMLvYC2RWq9ZYOFnXg2kur0cAkv2uH8a6jRvnOy9Ot3qXiima+gkloNUDARXw==",
		"linux-arm64":
			"sha512-PziGp6fVYlRs9Ab76Ct8zP41QsIdu6IQK+0CVMKEahCSVMG5zwnGgDIFv5RkvzTiWfkk2w3UjGQ6OZBZ9lufgw==",
	},
};
