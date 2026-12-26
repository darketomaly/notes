import type { CameraControls } from "./interactions/camera-controls";
import { createEditingViewport } from "./interactions/editing-viewport";
import { isInlineInputComposing } from "./items/inline-input";

interface EditingControlsOptions {
	canvas: HTMLElement;
	toolbar: HTMLElement;
	boldAction: HTMLButtonElement;
	colorAction: HTMLButtonElement;
	colorPicker: HTMLElement;
	listControl: HTMLElement;
	listAction: HTMLButtonElement;
	listMenuAction: HTMLButtonElement;
	listMenu: HTMLElement;
	doneAction: HTMLButtonElement;
	camera: CameraControls;
	getScope: () => string | null;
	finishEditing: (editor: HTMLElement) => void;
	onCompositionChange: () => void;
}

export function createEditingControls({
	canvas, toolbar, boldAction, colorAction, colorPicker, listControl, listAction, listMenuAction, listMenu,
	doneAction, camera, getScope, finishEditing, onCompositionChange,
}: EditingControlsOptions) {
	const footer = canvas.querySelector<HTMLElement>(".canvas-chrome-footer");
	const home = toolbar.parentElement;
	if (!footer || !home) throw new Error("Missing inline editing toolbar structure.");
	const next = toolbar.nextSibling;
	const events = new AbortController();
	const mobile = matchMedia("(any-pointer: coarse), (max-width: 760px), (max-height: 500px)");
	let active: HTMLElement | null = null;
	let scope: string | null = null;
	let disposed = false;
	const isEditor = (element: Element | null): element is HTMLElement => element instanceof HTMLElement &&
		canvas.contains(element) && Boolean(element.closest(".item.is-editing")) &&
		(element.matches(".note-editor[contenteditable='true']") ||
			element.matches(".group-item input:enabled, .item-title-header input:enabled"));
	const ownsFocus = (editor: HTMLElement): boolean => document.activeElement === editor ||
		(editor.matches(".note-editor") &&
			(toolbar.contains(document.activeElement) || colorPicker.contains(document.activeElement) || listMenu.contains(document.activeElement)));
	const viewport = createEditingViewport({
		canvas, footer, toolbar, camera,
		getEditor: () => mobile.matches && active?.isConnected && ownsFocus(active) && scope === getScope() ? active : null,
		onDock: docked => {
			canvas.classList.toggle("canvas-editing-docked", docked);
			toolbar.classList.toggle("is-docked", docked);
			if (docked) {
				const actions = footer.querySelector(".canvas-action-toolbar");
				if (toolbar.parentElement !== footer) footer.insertBefore(toolbar, actions?.nextSibling ?? footer.firstChild);
				toolbar.style.maxWidth = "";
				toolbar.style.maxHeight = "";
			} else if (toolbar.parentElement !== home) home.insertBefore(toolbar, next?.parentNode === home ? next : null);
		},
	});
	const reset = (): void => {
		active = null;
		scope = null;
		viewport.reset();
		canvas.classList.remove("canvas-editing-docked");
		toolbar.classList.remove("is-docked");
		if (toolbar.parentElement !== home) home.insertBefore(toolbar, next?.parentNode === home ? next : null);
		toolbar.hidden = true;
		doneAction.hidden = true;
		boldAction.hidden = false;
		boldAction.disabled = false;
		colorAction.hidden = false;
		colorAction.disabled = false;
		listControl.hidden = false;
		listAction.disabled = false;
		listMenuAction.disabled = false;
		onCompositionChange();
	};
	const sync = (): void => {
		if (disposed) return;
		const currentScope = getScope();
		const focused = document.activeElement;
		const editor = isEditor(focused) ? focused : active && ownsFocus(active) ? active : null;
		if (!currentScope || !document.hasFocus() || !isEditor(editor)) {
			if (active) reset();
			return;
		}
		if (scope !== null && scope !== currentScope) {
			reset();
			return;
		}
		if (scope !== currentScope) reset();
		const changed = active !== editor;
		active = editor;
		scope = currentScope;
		const note = editor.matches(".note-editor");
		doneAction.hidden = !mobile.matches;
		doneAction.disabled = isInlineInputComposing(active);
		boldAction.hidden = !note;
		boldAction.disabled = isInlineInputComposing(active);
		colorAction.hidden = !note;
		colorAction.disabled = isInlineInputComposing(active);
		listControl.hidden = !note;
		listAction.disabled = isInlineInputComposing(active);
		listMenuAction.disabled = isInlineInputComposing(active);
		toolbar.hidden = !note && !mobile.matches;
		if (mobile.matches) {
			if (changed) viewport.start();
			viewport.schedule();
		} else {
			viewport.reset();
			canvas.classList.remove("canvas-editing-docked");
			toolbar.classList.remove("is-docked");
			if (toolbar.parentElement !== home) home.insertBefore(toolbar, next?.parentNode === home ? next : null);
		}
	};
	const focusOut = (event: FocusEvent): void => {
		const next = event.relatedTarget;
		if (active?.matches(".note-editor") && next instanceof Node &&
			(active.contains(next) || toolbar.contains(next) || colorPicker.contains(next) || listMenu.contains(next))) return;
		queueMicrotask(sync);
	};
	document.addEventListener("focusin", sync, { signal: events.signal });
	document.addEventListener("focusout", focusOut, { signal: events.signal });
	document.addEventListener("compositionstart", event => {
		if (event.target !== active) return;
		sync();
		onCompositionChange();
	}, { signal: events.signal });
	document.addEventListener("compositionend", event => {
		if (event.target !== active) return;
		sync();
		onCompositionChange();
		viewport.resume();
	}, { signal: events.signal });
	canvas.addEventListener("input", () => viewport.resume(), { signal: events.signal });
	canvas.addEventListener("keyup", () => viewport.resume(), { signal: events.signal });
	canvas.addEventListener("select", () => viewport.resume(), { capture: true, signal: events.signal });
	document.addEventListener("selectionchange", () => viewport.resume(), { capture: true, signal: events.signal });
	toolbar.addEventListener("pointerdown", event => {
		if (event.target instanceof Element && event.target.closest("button")) event.preventDefault();
	}, { signal: events.signal });
	doneAction.addEventListener("click", event => {
		event.preventDefault();
		event.stopPropagation();
		if (active && !isInlineInputComposing(active) && scope === getScope()) finishEditing(active);
	}, { signal: events.signal });
	const resized = (): void => { sync(); viewport.viewportChanged(); };
	window.addEventListener("resize", resized, { signal: events.signal });
	window.visualViewport?.addEventListener("resize", resized, { signal: events.signal });
	window.visualViewport?.addEventListener("scroll", resized, { signal: events.signal });
	window.addEventListener("blur", reset, { signal: events.signal });
	window.addEventListener("focus", sync, { signal: events.signal });
	window.addEventListener("pagehide", reset, { signal: events.signal });
	window.addEventListener("pageshow", sync, { signal: events.signal });
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "visible") sync();
		else reset();
	}, { signal: events.signal });
	return {
		sync,
		reset,
		isComposing: () => isInlineInputComposing(active),
		observeViewportSize: viewport.observeSize,
		suspendReveal: viewport.suspend,
		refreshViewport: () => { if (!disposed && active && mobile.matches) viewport.schedule(); },
		dispose: () => { disposed = true; events.abort(); reset(); },
	};
}
