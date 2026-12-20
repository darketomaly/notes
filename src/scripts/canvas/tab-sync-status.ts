import type { CanvasTabSyncStatus } from "./tab-sync";

export function createCanvasTabSyncStatusController(element: HTMLElement) {
	let status: CanvasTabSyncStatus = "broadcast";
	let readable = false;
	const render = (): void => {
		element.hidden = !readable || status === "broadcast";
		element.dataset.status = status;
		const message = status === "unavailable" ? "Tab sync unavailable" : "Tab sync after saving";
		if (element.textContent !== message) element.textContent = message;
		element.dataset.tooltip = status === "unavailable"
			? "Other tabs may need to be refreshed. Cloud saving is unaffected."
			: "Other tabs update after a save. Cloud saving is unaffected.";
	};
	render();
	return {
		setStatus: (value: CanvasTabSyncStatus) => { status = value; render(); },
		setReadable: (value: boolean) => { readable = value; render(); },
	};
}
