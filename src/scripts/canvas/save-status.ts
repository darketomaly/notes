import type { CanvasAutosaveState } from "./autosave";
import { CanvasCloudConflictError } from "./cloud-persistence";

interface SaveStatusOptions {
	element: HTMLElement;
	isDirty: () => boolean;
	onRetry: () => Promise<void>;
	onRecover: () => void;
	onActionError: (error: unknown, action: "retry" | "recovery") => void;
}

export function createCanvasSaveStatusController({
	element, isDirty, onRetry, onRecover, onActionError,
}: SaveStatusOptions) {
	const label = element.querySelector(".canvas-save-status-label");
	const retry = element.querySelector(".canvas-save-retry");
	const recover = element.querySelector(".canvas-save-recover");
	if (!(label instanceof HTMLElement) || !(retry instanceof HTMLButtonElement) ||
		!(recover instanceof HTMLButtonElement)) {
		throw new Error("Canvas save status controls are missing.");
	}
	let state: CanvasAutosaveState = { phase: "idle", dirty: false, revision: null, acknowledgedRevision: null, error: null };
	let visible = false;
	let canAct = false;
	let development = false;
	let busy = false;
	let recoveryError: unknown = null;
	const render = (): void => {
		element.hidden = !visible || state.phase === "idle";
		element.dataset.phase = state.phase;
		const conflict = state.error instanceof CanvasCloudConflictError;
		const message = state.phase === "idle" ? "" : recoveryError !== null ? "Recovery failed"
			: state.phase === "saved" ? (development ? "Saved locally" : "Saved")
			: state.phase === "unsaved" ? "Unsaved changes"
			: state.phase === "saving" ? "Saving... | Do not close"
			: state.phase === "retrying" ? "Retrying..."
			: state.phase === "disconnected" ? "Offline - unsaved"
			: conflict ? "Save conflict" : "Save failed";
		if (label.textContent !== message) label.textContent = message;
		const error = recoveryError ?? state.error;
		element.dataset.tooltip = state.phase === "idle" ? "" : error instanceof Error ? error.message
			: state.dirty ? "Pending changes remain in this page. Refreshing or closing it can lose them."
			: development ? "Saved to the development store, not the cloud." : "Your changes were acknowledged by the cloud.";
		retry.hidden = !["failed", "disconnected"].includes(state.phase) || conflict;
		retry.disabled = !canAct || busy || state.phase === "disconnected";
		recover.hidden = !state.dirty || !["failed", "disconnected"].includes(state.phase);
		recover.disabled = !canAct || busy;
	};
	const handleRetry = async (): Promise<void> => {
		if (!canAct || busy || retry.disabled) return;
		busy = true;
		recoveryError = null;
		render();
		try {
			await onRetry();
		} catch (error) {
			onActionError(error, "retry");
		} finally {
			busy = false;
			render();
		}
	};
	const handleRecover = (): void => {
		if (!canAct || busy) return;
		try {
			onRecover();
			recoveryError = null;
		} catch (error) {
			recoveryError = error;
			onActionError(error, "recovery");
		}
		render();
	};
	const stopPointer = (event: PointerEvent): void => {
		event.stopPropagation();
		if (event.target instanceof Element && event.target.closest("button")) event.preventDefault();
	};
	const stopClick = (event: Event): void => { event.stopPropagation(); };
	const stopContextMenu = (event: Event): void => { event.preventDefault(); event.stopPropagation(); };
	const warnBeforeUnload = (event: BeforeUnloadEvent): void => {
		if (!isDirty()) return;
		event.preventDefault();
		event.returnValue = "";
	};
	retry.addEventListener("click", handleRetry);
	recover.addEventListener("click", handleRecover);
	element.addEventListener("pointerdown", stopPointer);
	element.addEventListener("click", stopClick);
	element.addEventListener("dblclick", stopClick);
	element.addEventListener("contextmenu", stopContextMenu);
	window.addEventListener("beforeunload", warnBeforeUnload);
	render();
	return {
		setState: (value: CanvasAutosaveState) => {
			if (!value.dirty || value.revision !== state.revision) recoveryError = null;
			state = value;
			render();
		},
		setAccess: (access: { visible: boolean; canAct: boolean; development: boolean }) => {
			({ visible, canAct, development } = access);
			render();
		},
		dispose: () => {
			window.removeEventListener("beforeunload", warnBeforeUnload);
			retry.removeEventListener("click", handleRetry);
			recover.removeEventListener("click", handleRecover);
			element.removeEventListener("pointerdown", stopPointer);
			element.removeEventListener("click", stopClick);
			element.removeEventListener("dblclick", stopClick);
			element.removeEventListener("contextmenu", stopContextMenu);
		},
	};
}
