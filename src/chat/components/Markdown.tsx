import {
	App,
	Component,
	Keymap,
	MarkdownPreviewRenderer,
	MarkdownRenderer,
} from "obsidian";
import { MouseEvent, useEffect, useRef } from "react";
import { usePlugin } from "../context";
import { safeMarkdown } from "../safeMarkdown";

/** Milliseconds between two renderings of an answer that is being written. */
const INTERVAL = 150;

/** Whether a plugin turns code blocks of a language into something else. */
function hasProcessor(language: string): boolean {
	const { codeBlockPostProcessors } = MarkdownPreviewRenderer as unknown as {
		codeBlockPostProcessors?: Record<string, unknown>;
	};
	return !!codeBlockPostProcessors?.[language];
}

/** Renders the latest text into an element, one rendering at a time. */
class Renderer {
	private component: Component | null = null;
	private text = "";
	private rendered: string | null = null;
	private busy = false;
	private closed = false;

	constructor(
		private app: App,
		private container: HTMLElement,
	) {}

	update(text: string): void {
		this.text = text;
		if (!this.busy) void this.run();
	}

	close(): void {
		this.closed = true;
		this.component?.unload();
	}

	private async run(): Promise<void> {
		this.busy = true;
		while (!this.closed && this.rendered !== this.text) {
			const text = this.text;
			const component = new Component();
			component.load();
			const target = createDiv();
			try {
				await MarkdownRenderer.render(
					this.app,
					safeMarkdown(text, hasProcessor),
					target,
					this.app.workspace.getActiveFile()?.path ?? "",
					component,
				);
			} catch {
				target.setText(text);
			}
			this.rendered = text;
			if (this.closed) {
				component.unload();
				break;
			}
			this.component?.unload();
			this.component = component;
			this.container.replaceChildren(...Array.from(target.childNodes));
			await sleep(INTERVAL);
		}
		this.busy = false;
	}
}

const Markdown = ({ text }: { text: string }) => {
	const { app } = usePlugin();
	const container = useRef<HTMLDivElement>(null);
	const renderer = useRef<Renderer | null>(null);

	useEffect(() => {
		const created = new Renderer(app, container.current!);
		renderer.current = created;
		return () => created.close();
	}, [app]);
	useEffect(() => renderer.current?.update(text), [app, text]);

	const openLink = (event: MouseEvent) => {
		const link = (event.target as HTMLElement).closest("a.internal-link");
		const target = link?.getAttribute("data-href");
		if (!target) return;
		event.preventDefault();
		void app.workspace.openLinkText(
			target,
			"",
			Keymap.isModEvent(event.nativeEvent),
		);
	};

	return (
		<div
			ref={container}
			className="markdown-rendered copilot-chat-markdown"
			onClick={openLink}
		/>
	);
};

export default Markdown;
