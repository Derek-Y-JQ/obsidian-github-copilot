import { t } from "../../i18n";
import { useChatState, usePlugin } from "../context";

const SignIn = () => {
	const { chat } = usePlugin();
	const { signInStep: step } = useChatState();
	return (
		<>
			{step.kind === "waiting" && <p>{t("chat.signIn.waiting")}</p>}
			{step.kind === "browser" && (
				<>
					<p>{t("chat.signIn.browser")}</p>
					<a href={step.url}>{t("chat.signIn.openAgain")}</a>
				</>
			)}
			{step.kind === "code" && (
				<>
					<p>{t("auth.instructions")}</p>
					<div className="copilot-modal-auth-code">{step.code}</div>
					<button
						type="button"
						className="mod-cta"
						onClick={async () => {
							await navigator.clipboard.writeText(step.code);
							window.open(step.url);
						}}
					>
						{t("auth.copyAndOpen")}
					</button>
				</>
			)}
			{step.kind === "plaintext" && (
				<>
					<p>{t("chat.signIn.plaintext")}</p>
					<button
						type="button"
						className="mod-cta"
						onClick={() => step.answer(true)}
					>
						{t("chat.signIn.allowPlaintext")}
					</button>
				</>
			)}
			<button type="button" onClick={() => chat.cancelSignIn()}>
				{t("chat.cancel")}
			</button>
		</>
	);
};

/** Everything that comes before the chat can be used. */
const Account = () => {
	const { chat } = usePlugin();
	const { status, statusMessage, download } = useChatState();
	return (
		<div className="copilot-chat-account">
			<h4>GitHub Copilot Chat</h4>
			{statusMessage && (
				<div className="copilot-chat-error">{statusMessage}</div>
			)}
			{status === "setup" && (
				<>
					<p>{t("chat.setup")}</p>
					<button
						type="button"
						className="mod-cta"
						onClick={() => chat.start()}
					>
						{t("chat.setup.start")}
					</button>
				</>
			)}
			{status === "starting" &&
				(download ? (
					<>
						<p>{t("chat.downloading")}</p>
						<progress
							className="copilot-progress"
							aria-label={t("chat.downloading")}
							value={download.fraction}
						/>
						<p>{download.text}</p>
						<small>{t("download.hint")}</small>
					</>
				) : (
					<p>{t("chat.starting")}</p>
				))}
			{status === "error" && (
				<button
					type="button"
					className="mod-cta"
					onClick={() => chat.start()}
				>
					{t("chat.retry")}
				</button>
			)}
			{status === "signedOut" && (
				<>
					<p>{t("chat.signIn")}</p>
					<button
						type="button"
						className="mod-cta"
						onClick={() => chat.signIn()}
					>
						{t("chat.signIn.start")}
					</button>
					<button type="button" onClick={() => chat.signIn(true)}>
						{t("chat.signIn.useCode")}
					</button>
				</>
			)}
			{status === "signingIn" && <SignIn />}
		</div>
	);
};

export default Account;
