import { createContext, useContext, useSyncExternalStore } from "react";
import type CopilotPlugin from "../main";
import type { ChatState } from "./ChatStore";

export const PluginContext = createContext<CopilotPlugin | null>(null);

export function usePlugin(): CopilotPlugin {
	const plugin = useContext(PluginContext);
	if (!plugin) throw new Error("Chat rendered without the plugin");
	return plugin;
}

export function useChatState(): ChatState {
	const { chat } = usePlugin();
	return useSyncExternalStore(chat.subscribe, chat.getState);
}
