import {
	copilotDisabledIcon,
	copilotIcon,
	copilotLoadingIcon,
} from "../assets/copilot";
import { t } from "../i18n";
import type CopilotPlugin from "../main";

class StatusBar {
	private el: HTMLElement;
	private busy = 0;

	constructor(private plugin: CopilotPlugin) {
		this.el = plugin.addStatusBarItem();
		this.el.addClasses(["mod-clickable", "copilot-status-bar-item"]);
		this.el.setAttribute("data-tooltip-position", "top");
		plugin.registerDomEvent(this.el, "click", () => {
			const { state } = plugin.copilotAgent;
			if (state === "signedOut") void plugin.copilotAgent.signIn();
			else if (state === "error") void plugin.copilotAgent.refresh(true);
			else void plugin.toggleCompletions();
		});
		this.update();
	}

	setBusy(busy: boolean): void {
		this.busy += busy ? 1 : -1;
		this.update();
	}

	update(): void {
		const agent = this.plugin.copilotAgent;
		const loading = this.busy > 0 || agent.state === "starting";
		const icon = loading
			? copilotLoadingIcon
			: agent.state === "ready"
				? copilotIcon
				: copilotDisabledIcon;
		const svg = new DOMParser().parseFromString(icon, "image/svg+xml");
		svg.documentElement.classList.toggle(
			"copilot-status-bar-loading-item",
			loading,
		);
		this.el.replaceChildren(svg.documentElement);
		const label = t(`status.${agent.state}`);
		this.el.setAttribute(
			"aria-label",
			agent.stateMessage ? `${label}\n${agent.stateMessage}` : label,
		);
	}
}

export default StatusBar;
