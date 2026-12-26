import { isInlineInputComposing } from "./items/inline-input";
import { positionCanvasOverlay } from "./overlay-position";
import {
	captureFormattingSelection, hasFormattingSelection, restoreFormattingSelection, type FormattingSelection,
} from "./formatting-selection";

export const TEXT_COLOR_PALETTE = [
	{ name: "Gray", value: "#cbd5e1" },
	{ name: "Red", value: "#f87171" },
	{ name: "Orange", value: "#fb923c" },
	{ name: "Amber", value: "#fbbf24" },
	{ name: "Yellow", value: "#fde047" },
	{ name: "Lime", value: "#a3e635" },
	{ name: "Green", value: "#4ade80" },
	{ name: "Teal", value: "#2dd4bf" },
	{ name: "Cyan", value: "#22d3ee" },
	{ name: "Blue", value: "#60a5fa" },
	{ name: "Purple", value: "#a78bfa" },
	{ name: "Pink", value: "#f472b6" },
] as const;

function normalizeColor(value: string): string | null {
	if (/^#[\da-f]{6}$/i.test(value)) return value.toLowerCase();
	const rgb = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/.exec(value);
	if (!rgb) return null;
	const channels = rgb.slice(1).map(Number);
	if (channels.some(channel => channel > 255)) return null;
	return `#${channels.map(channel => channel.toString(16).padStart(2, "0")).join("")}`;
}

export function createTextColorControls({
	canvas, toolbar, action, picker, getEditor, getScope, canFormat, onError, onOpen,
}: {
	canvas: HTMLElement;
	toolbar: HTMLElement;
	action: HTMLButtonElement;
	picker: HTMLElement;
	getEditor: () => HTMLElement | null;
	getScope: () => string | null;
	canFormat: () => boolean;
	onError: (error: Error) => void;
	onOpen?: () => void;
}) {
	const events = new AbortController();
	const buttons = Array.from(picker.querySelectorAll<HTMLButtonElement>("button[data-text-color]"));
	if (buttons.length !== TEXT_COLOR_PALETTE.length + 1) throw new Error("Missing text color choices.");
	let session: FormattingSelection | null = null;
	let caretEditor: HTMLElement | null = null;

	const clearCaretColor = (): void => {
		caretEditor?.style.removeProperty("--note-caret-color");
		caretEditor = null;
	};
	const containsTarget = (target: EventTarget | null): boolean =>
		target instanceof Node && picker.contains(target);
	const isCurrent = (editor: HTMLElement): boolean => editor === getEditor() && editor.isConnected &&
		editor.isContentEditable && canFormat() && !isInlineInputComposing(editor);
	const close = (restore = false): void => {
		const current = session;
		session = null;
		picker.hidden = true;
		action.setAttribute("aria-expanded", "false");
		if (restore && current && isCurrent(current.editor) && current.scope === getScope() &&
			hasFormattingSelection(current)) {
			current.editor.focus({ preventScroll: true });
			restoreFormattingSelection(current);
		}
	};
	const position = (): void => {
		if (!session) return;
		if (!isCurrent(session.editor) || session.scope !== getScope() || toolbar.hidden || action.hidden) {
			close();
			return;
		}
		const canvasRect = canvas.getBoundingClientRect();
		const anchor = action.getBoundingClientRect();
		positionCanvasOverlay(canvas, picker, {
			x: anchor.left - canvasRect.left + anchor.width / 2 - picker.offsetWidth / 2,
			y: toolbar.classList.contains("is-docked")
				? anchor.top - canvasRect.top - picker.offsetHeight - 8
				: anchor.bottom - canvasRect.top + 8,
		});
	};
	const refresh = (): void => {
		const editor = getEditor();
		if (!editor || !isCurrent(editor)) {
			clearCaretColor();
			close();
			return;
		}
		const selection = window.getSelection();
		if (!selection?.rangeCount || !editor.contains(selection.anchorNode) || !editor.contains(selection.focusNode)) {
			clearCaretColor();
			return;
		}
		const color = normalizeColor(document.queryCommandValue("foreColor"));
		const defaultColor = normalizeColor(getComputedStyle(editor).color);
		if (caretEditor !== editor) clearCaretColor();
		caretEditor = editor;
		if (color) editor.style.setProperty("--note-caret-color", color);
		else clearCaretColor();
		action.style.setProperty("--text-color-current", color ?? "currentColor");
		if (!session) return;
		for (const button of buttons) {
			const selected = color !== null && (button.dataset.textColor === "default"
				? color === defaultColor : color === button.dataset.textColor);
			button.setAttribute("aria-checked", String(selected));
		}
	};
	const open = (keyboard: boolean): void => {
		if (session) { close(true); return; }
		const editor = getEditor();
		const scope = getScope();
		if (!editor || !scope || !isCurrent(editor)) return;
		const captured = captureFormattingSelection(editor, scope);
		if (!captured) {
			onError(new Error("Select text or place the caret in a note before choosing a color."));
			return;
		}
		onOpen?.();
		session = captured;
		picker.hidden = false;
		action.setAttribute("aria-expanded", "true");
		refresh();
		position();
		const active = buttons.find(button => button.getAttribute("aria-checked") === "true") ?? buttons[0];
		for (const button of buttons) button.tabIndex = button === active ? 0 : -1;
		if (keyboard) active.focus({ preventScroll: true });
	};
	const apply = (button: HTMLButtonElement): void => {
		const current = session;
		if (!current || !isCurrent(current.editor) || current.scope !== getScope()) { close(); return; }
		if (!hasFormattingSelection(current)) {
			close();
			onError(new Error("The selected text is no longer available. Please select it again."));
			return;
		}
		const color = button.dataset.textColor === "default" ? getComputedStyle(current.editor).color
			: TEXT_COLOR_PALETTE.find(candidate => candidate.value === button.dataset.textColor)?.value;
		if (!color) {
			onError(new Error("That text color is unavailable."));
			return;
		}
		current.editor.focus({ preventScroll: true });
		restoreFormattingSelection(current);
		if (!document.execCommand("foreColor", false, color)) {
			onError(new Error("Could not change text color. Please select text and try again."));
			return;
		}
		close();
		current.editor.dispatchEvent(new Event("input", { bubbles: true }));
		refresh();
	};

	for (const surface of [action, picker]) {
		for (const name of ["pointerdown", "mousedown"] as const) {
			surface.addEventListener(name, event => {
				if (event.target instanceof Element && event.target.closest("button")) event.preventDefault();
			}, { signal: events.signal });
		}
	}
	action.addEventListener("click", event => {
		event.preventDefault();
		event.stopPropagation();
		if (!action.disabled) open(event.detail === 0);
	}, { signal: events.signal });
	picker.addEventListener("click", event => {
		event.preventDefault();
		event.stopPropagation();
		const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button[data-text-color]") : null;
		if (button && picker.contains(button)) apply(button);
	}, { signal: events.signal });
	for (const name of ["pointerdown", "mousedown", "click", "dblclick", "contextmenu", "wheel"]) {
		picker.addEventListener(name, event => event.stopPropagation(), { signal: events.signal });
	}
	document.addEventListener("keydown", event => {
		if (!session || event.isComposing || isInlineInputComposing(session.editor)) return;
		if (!(event.target instanceof Node) ||
			!(session.editor.contains(event.target) || toolbar.contains(event.target) || picker.contains(event.target))) return;
		if (event.key === "Escape" || event.key === "Tab") {
			event.preventDefault();
			event.stopImmediatePropagation();
			close(true);
			return;
		}
		const forward = event.key === "ArrowRight" || event.key === "ArrowDown";
		const backward = event.key === "ArrowLeft" || event.key === "ArrowUp";
		if (forward || backward || event.key === "Home" || event.key === "End") {
			event.preventDefault();
			event.stopImmediatePropagation();
			const active = document.activeElement;
			const index = Math.max(0, buttons.findIndex(button => button === active));
			const nextIndex = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
				: (index + (forward ? 1 : -1) + buttons.length) % buttons.length;
			for (const [index, button] of buttons.entries()) button.tabIndex = index === nextIndex ? 0 : -1;
			buttons[nextIndex].focus({ preventScroll: true });
		} else if (session.editor.contains(event.target)) close();
	}, { capture: true, signal: events.signal });
	document.addEventListener("compositionstart", () => close(), { signal: events.signal });
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState !== "visible") close();
	}, { signal: events.signal });
	window.addEventListener("blur", () => close(), { signal: events.signal });
	window.addEventListener("pagehide", () => close(), { signal: events.signal });
	const reset = (): void => {
		close();
		clearCaretColor();
		action.style.removeProperty("--text-color-current");
	};
	return {
		close,
		reset,
		refresh,
		position,
		containsTarget,
		dispose: (): void => { reset(); events.abort(); },
	};
}
