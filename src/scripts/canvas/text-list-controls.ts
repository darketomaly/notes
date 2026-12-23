import { isInlineInputComposing } from "./items/inline-input";
import { applyNoteListStyle, getNoteListStyle, NOTE_LIST_FORMATS, type NoteListStyle } from "./items/note-list-format";
import {
	captureFormattingSelection, hasFormattingSelection, restoreFormattingSelection, type FormattingSelection,
} from "./formatting-selection";
import { positionCanvasOverlay } from "./overlay-position";

export function createTextListControls({
	canvas, toolbar, action, menuAction, menu, getEditor, getScope, canFormat, onError, onActivate,
}: {
	canvas: HTMLElement;
	toolbar: HTMLElement;
	action: HTMLButtonElement;
	menuAction: HTMLButtonElement;
	menu: HTMLElement;
	getEditor: () => HTMLElement | null;
	getScope: () => string | null;
	canFormat: () => boolean;
	onError: (error: Error) => void;
	onActivate: () => void;
}) {
	const events = new AbortController();
	const buttons = Array.from(menu.querySelectorAll<HTMLButtonElement>("button[data-note-list-style]"));
	if (buttons.length !== NOTE_LIST_FORMATS.length) throw new Error("Missing list style choices.");
	let session: FormattingSelection | null = null;
	let preferred: NoteListStyle = "dash";
	const containsTarget = (target: EventTarget | null): boolean => target instanceof Node && menu.contains(target);
	const isCurrent = (editor: HTMLElement): boolean => editor === getEditor() && editor.isConnected &&
		editor.isContentEditable && canFormat() && !isInlineInputComposing(editor);
	const close = (restore = false): void => {
		const current = session;
		session = null;
		menu.hidden = true;
		menuAction.setAttribute("aria-expanded", "false");
		if (restore && current && isCurrent(current.editor) && current.scope === getScope() && hasFormattingSelection(current)) {
			current.editor.focus({ preventScroll: true });
			restoreFormattingSelection(current);
		}
	};
	const position = (): void => {
		if (!session) return;
		if (!isCurrent(session.editor) || session.scope !== getScope() || toolbar.hidden || menuAction.hidden) {
			close();
			return;
		}
		const canvasRect = canvas.getBoundingClientRect();
		const anchor = menuAction.getBoundingClientRect();
		positionCanvasOverlay(canvas, menu, {
			x: anchor.right - canvasRect.left - menu.offsetWidth,
			y: toolbar.classList.contains("is-docked")
				? anchor.top - canvasRect.top - menu.offsetHeight - 8
				: anchor.bottom - canvasRect.top + 8,
		});
	};
	const refresh = (): void => {
		const editor = getEditor();
		if (!editor || !isCurrent(editor)) { close(); return; }
		if (session && session.scope !== getScope()) close();
		const current = getNoteListStyle(editor);
		if (current) preferred = current;
		const format = NOTE_LIST_FORMATS.find(format => format.style === preferred);
		if (!format) throw new Error("Unknown selected list style.");
		action.classList.toggle("is-active", current !== null);
		action.setAttribute("aria-pressed", String(current !== null));
		const label = format.style === "checklist" ? format.label : `${format.label} list`;
		action.setAttribute("aria-label", `Toggle ${label.toLowerCase()}`);
		action.dataset.tooltip = label;
		for (const button of buttons) button.setAttribute("aria-checked", String(button.dataset.noteListStyle === preferred));
	};
	const capture = (): FormattingSelection | null => {
		const editor = getEditor();
		const scope = getScope();
		if (!editor || !scope || !isCurrent(editor)) return null;
		const current = captureFormattingSelection(editor, scope);
		if (!current) onError(new Error("Select text or place the caret in a note before changing its list."));
		return current;
	};
	const open = (keyboard: boolean): void => {
		if (session) { close(true); return; }
		const current = capture();
		if (!current) return;
		onActivate();
		session = current;
		menu.hidden = false;
		menuAction.setAttribute("aria-expanded", "true");
		refresh();
		position();
		const active = buttons.find(button => button.getAttribute("aria-checked") === "true") ?? buttons[0];
		for (const button of buttons) button.tabIndex = button === active ? 0 : -1;
		if (keyboard) active.focus({ preventScroll: true });
	};
	const apply = (current: FormattingSelection, style: NoteListStyle, toggle: boolean): void => {
		if (!isCurrent(current.editor) || current.scope !== getScope()) { close(); return; }
		if (!hasFormattingSelection(current)) {
			close();
			onError(new Error("The selected text is no longer available. Please select it again."));
			return;
		}
		onActivate();
		current.editor.focus({ preventScroll: true });
		restoreFormattingSelection(current);
		if (!applyNoteListStyle(current.editor, style, { toggle, onError })) {
			if (session) session = captureFormattingSelection(current.editor, current.scope);
			return;
		}
		preferred = style;
		close();
		refresh();
	};
	for (const surface of [action, menuAction, menu]) {
		for (const name of ["pointerdown", "mousedown"] as const) {
			surface.addEventListener(name, event => {
				if (event.target instanceof Element && event.target.closest("button")) event.preventDefault();
			}, { signal: events.signal });
		}
	}
	action.addEventListener("click", event => {
		event.preventDefault();
		event.stopPropagation();
		if (action.disabled) return;
		const current = session ?? capture();
		if (current) apply(current, preferred, true);
	}, { signal: events.signal });
	menuAction.addEventListener("click", event => {
		event.preventDefault();
		event.stopPropagation();
		if (!menuAction.disabled) open(event.detail === 0);
	}, { signal: events.signal });
	menuAction.addEventListener("keydown", event => {
		if (event.key !== "ArrowDown" || menuAction.disabled) return;
		event.preventDefault();
		event.stopPropagation();
		if (!session) open(true);
	}, { signal: events.signal });
	menu.addEventListener("click", event => {
		event.preventDefault();
		event.stopPropagation();
		const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button[data-note-list-style]") : null;
		const format = button && menu.contains(button) ? NOTE_LIST_FORMATS.find(format => format.style === button.dataset.noteListStyle) : null;
		if (session && format) apply(session, format.style, false);
	}, { signal: events.signal });
	for (const name of ["pointerdown", "mousedown", "click", "dblclick", "contextmenu", "wheel"]) {
		menu.addEventListener(name, event => event.stopPropagation(), { signal: events.signal });
	}
	document.addEventListener("pointerdown", event => {
		if (session && event.target instanceof Node && !menu.contains(event.target) &&
			!menuAction.contains(event.target) && !action.contains(event.target)) close();
	}, { signal: events.signal });
	document.addEventListener("keydown", event => {
		if (!session || event.isComposing || isInlineInputComposing(session.editor)) return;
		if (!(event.target instanceof Node) ||
			!(session.editor.contains(event.target) || toolbar.contains(event.target) || menu.contains(event.target))) return;
		if (event.key === "Escape" || event.key === "Tab") {
			event.preventDefault();
			event.stopImmediatePropagation();
			close(true);
			return;
		}
		if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
			event.preventDefault();
			event.stopImmediatePropagation();
			const index = Math.max(0, buttons.findIndex(button => button === document.activeElement));
			const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
				: (index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length;
			for (const [index, button] of buttons.entries()) button.tabIndex = index === next ? 0 : -1;
			buttons[next].focus({ preventScroll: true });
		} else if (session.editor.contains(event.target)) close();
	}, { capture: true, signal: events.signal });
	document.addEventListener("compositionstart", () => close(), { signal: events.signal });
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState !== "visible") close();
	}, { signal: events.signal });
	window.addEventListener("blur", () => close(), { signal: events.signal });
	window.addEventListener("pagehide", () => close(), { signal: events.signal });
	return {
		close, refresh, position, containsTarget,
		reset: (): void => {
			close();
			preferred = "dash";
			action.classList.remove("is-active");
			action.setAttribute("aria-pressed", "false");
		},
		dispose: (): void => { close(); events.abort(); },
	};
}
