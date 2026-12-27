import { Modal, Notice, Setting } from "obsidian";
import type CopilotPlugin from "../main";
import type { SignInResult } from "../copilot/CopilotAgent";
import { t } from "../i18n";

class AuthModal extends Modal {
	constructor(
		private plugin: CopilotPlugin,
		private signIn: SignInResult,
	) {
		super(plugin.app);
	}

	onOpen() {
		const { contentEl, signIn } = this;
		const code = signIn.userCode ?? "";
		this.setTitle(t("auth.title"));
		contentEl.createEl("p", { text: t("auth.instructions") });
		contentEl.createEl("p", { text: code, cls: "copilot-modal-auth-code" });
		const status = contentEl.createEl("p", {
			cls: "copilot-modal-auth-status",
		});

		new Setting(contentEl).addButton((button) =>
			button
				.setButtonText(t("auth.copyAndOpen"))
				.setCta()
				.onClick(async () => {
					await navigator.clipboard.writeText(code);
					button.setDisabled(true);
					status.setText(t("auth.waiting"));
					try {
						if (
							await this.plugin.copilotAgent.finishSignIn(signIn)
						) {
							new Notice(t("auth.success"));
							this.close();
							return;
						}
						status.setText(
							this.plugin.copilotAgent.stateMessage ||
								t("auth.failed"),
						);
					} catch (error) {
						status.setText(`${t("auth.failed")} ${error.message}`);
					}
					button.setDisabled(false);
				}),
		);
	}

	onClose() {
		this.contentEl.empty();
	}
}

export default AuthModal;
