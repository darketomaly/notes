interface ChromeControlsOptions {
	canvas: HTMLElement;
	getState: () => { readable: boolean; editable: boolean; canUndo: boolean; canRedo: boolean; hasSelection: boolean; selecting: boolean; canSelect: boolean };
	finishEditing: () => void;
	add: () => void;
	actions: () => void;
	undo: () => boolean;
	redo: () => boolean;
	select: () => void;
}

export function createCanvasChromeControls({ canvas, getState, finishEditing, add, actions, undo, redo, select }: ChromeControlsOptions) {
	const toolbar = canvas.querySelector<HTMLElement>(".canvas-action-toolbar");
	const buttons = Array.from(canvas.querySelectorAll<HTMLButtonElement>("[data-canvas-action]"));
	if (!toolbar || buttons.length !== 5) throw new Error("Canvas action controls are missing.");
	const events = new AbortController();
	const refresh = (): void => {
		const state = getState();
		toolbar.hidden = !state.readable;
		for (const button of buttons) {
			const action = button.dataset.canvasAction;
			button.disabled = !state.readable || (action === "select" ? !state.canSelect : !state.editable) || (action === "undo" && !state.canUndo) ||
				(action === "redo" && !state.canRedo) || (action === "actions" && !state.hasSelection);
			if (action === "select") button.setAttribute("aria-pressed", String(state.selecting));
		}
	};
	toolbar.addEventListener("pointerdown", event => {
		if (event.target instanceof Element && event.target.closest("button")) event.preventDefault();
	}, { signal: events.signal });
	toolbar.addEventListener("click", event => {
		const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button[data-canvas-action]") : null;
		const state = getState();
		if (!button || button.disabled || !state.readable || (button.dataset.canvasAction !== "select" && !state.editable)) return;
		finishEditing();
		switch (button.dataset.canvasAction) {
			case "add": add(); break;
			case "actions": actions(); break;
			case "undo": undo(); break;
			case "redo": redo(); break;
			case "select": select(); break;
		}
		refresh();
	}, { signal: events.signal });
	for (const name of ["pointerdown", "mousedown", "click", "dblclick", "contextmenu", "wheel"]) {
		toolbar.addEventListener(name, event => event.stopPropagation(), { signal: events.signal });
	}
	refresh();
	return { refresh, dispose: (): void => events.abort() };
}
