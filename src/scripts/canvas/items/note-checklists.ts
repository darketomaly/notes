import { isInlineInputComposing } from "./inline-input";
import { getNoteListRowTextNodes } from "./note-list-format";

const CHECKLIST_ROWS = 'li[data-note-list-style="checklist"]';

interface NoteChecklistControls {
	refresh: () => void;
	syncAccess: () => void;
	resetHistoryCheckpoint: () => void;
	dispose: () => void;
}

const controllers = new WeakMap<HTMLElement, NoteChecklistControls>();
const activeControllers = new Set<NoteChecklistControls>();

export function refreshNoteChecklists(note: HTMLElement): void {
	controllers.get(note)?.refresh();
}

export function syncNoteChecklistAccess(): void {
	for (const controller of activeControllers) controller.syncAccess();
}

export function attachNoteChecklists(
	note: HTMLElement,
	editor: HTMLElement,
	{ canEdit, canToggle, hasPendingEdit, onToggle, undo, redo }: {
		canEdit: () => boolean;
		canToggle: () => boolean;
		hasPendingEdit: () => boolean;
		onToggle: (row: HTMLLIElement, checked: boolean) => void;
		undo: () => boolean;
		redo: () => boolean;
	},
): NoteChecklistControls {
	const events = new AbortController();
	const controls = new Map<HTMLLIElement, HTMLInputElement>();
	const rowsByControl = new WeakMap<HTMLInputElement, HTMLLIElement>();
	const surface = document.createElement("div");
	surface.className = "note-checklist-controls";
	let frame: number | null = null;
	let observer: ResizeObserver | null = null;
	let paragraphRows: Set<Element> | null = null;
	let renderedRows: HTMLLIElement[] = [];
	let hasFocusedToggleCheckpoint = false;
	const allowed = (): boolean => editor.isConnected && canToggle() && !isInlineInputComposing(editor);
	const syncAccess = (): void => {
		const disabled = !allowed();
		const readOnly = !canEdit();
		if (disabled) hasFocusedToggleCheckpoint = false;
		for (const control of controls.values()) {
			control.disabled = disabled;
			control.classList.toggle("is-readonly", readOnly);
		}
	};
	const render = (): void => {
		frame = null;
		const nextRows = [...editor.querySelectorAll<HTMLLIElement>(CHECKLIST_ROWS)];
		const rows = new Set(nextRows);
		// History replaces row HTML; retain same-position controls instead of replaying every checked animation.
		if (nextRows.length === renderedRows.length) {
			for (const [index, row] of nextRows.entries()) {
				const previousRow = renderedRows[index];
				if (!previousRow || rows.has(previousRow) || controls.has(row)) continue;
				const control = controls.get(previousRow);
				if (!control) continue;
				controls.delete(previousRow);
				controls.set(row, control);
				rowsByControl.set(control, row);
			}
		}
		renderedRows = nextRows;
		for (const [row, control] of controls) {
			if (rows.has(row)) continue;
			control.remove();
			controls.delete(row);
		}
		if (!rows.size) {
			observer?.disconnect();
			observer = null;
			surface.remove();
			activeControllers.delete(controller);
			return;
		}
		activeControllers.add(controller);
		if (surface.parentElement !== note) note.appendChild(surface);
		if (!observer) {
			observer = new ResizeObserver(refresh);
			observer.observe(note);
			observer.observe(editor);
		}
		const bounds = editor.getBoundingClientRect();
		const scale = bounds.width / editor.offsetWidth;
		if (!(scale > 0)) return;
		surface.style.left = `${editor.offsetLeft}px`;
		surface.style.top = `${editor.offsetTop}px`;
		surface.style.width = `${editor.clientWidth}px`;
		surface.style.height = `${editor.clientHeight}px`;
		for (const row of rows) {
			let control = controls.get(row);
			if (!control) {
				control = document.createElement("input");
				control.type = "checkbox";
				control.className = "note-checklist-checkbox";
				controls.set(row, control);
				rowsByControl.set(control, row);
				surface.appendChild(control);
			}
			control.checked = row.dataset.noteChecked === "true";
			const texts = getNoteListRowTextNodes(row);
			control.setAttribute("aria-label", texts.map(text => text.textContent).join("").trim() || "Checklist item");
			const rect = row.getBoundingClientRect();
			const styles = getComputedStyle(row);
			const fontSize = parseFloat(styles.fontSize);
			const indent = parseFloat(getComputedStyle(row.parentElement ?? editor).paddingInlineStart);
			const text = texts[0];
			const line = document.createRange();
			if (text) {
				line.setStart(text, 0);
				line.setEnd(text, Math.min(1, text.textContent?.length ?? 0));
			} else {
				const placeholder = Array.from(row.querySelectorAll("br")).find(br => br.closest("li") === row);
				if (placeholder) line.selectNode(placeholder);
				else {
					line.setStart(row, 0);
					line.collapse(true);
				}
			}
			const height = parseFloat(styles.lineHeight) * scale;
			const firstLine = line.getClientRects()[0] ?? { top: rect.top, bottom: rect.top + height, height };
			control.style.fontSize = `${fontSize}px`;
			control.style.left = `${(rect.left - bounds.left) / scale - indent}px`;
			control.style.top = `${(firstLine.top - bounds.top) / scale + (firstLine.height / scale - fontSize) / 2}px`;
			control.hidden = firstLine.bottom <= bounds.top || firstLine.top >= bounds.bottom;
		}
		syncAccess();
	};
	const refresh = (): void => {
		if (frame === null && (controls.size || editor.querySelector(CHECKLIST_ROWS))) frame = requestAnimationFrame(render);
	};
	// Controls are outside the editor: native list continuation, empty-row exit and text undo stay native.
	editor.addEventListener("beforeinput", event => {
		paragraphRows = event instanceof InputEvent && event.inputType === "insertParagraph" &&
			!event.isComposing && allowed() ? new Set(editor.querySelectorAll(CHECKLIST_ROWS)) : null;
	}, { capture: true, signal: events.signal });
	editor.addEventListener("input", event => {
		if (paragraphRows && event instanceof InputEvent && event.inputType === "insertParagraph") {
			for (const row of editor.querySelectorAll<HTMLElement>(CHECKLIST_ROWS)) {
				if (!paragraphRows.has(row)) row.removeAttribute("data-note-checked");
			}
		}
		paragraphRows = null;
		refresh();
	}, { capture: true, signal: events.signal });
	editor.addEventListener("scroll", refresh, { passive: true, signal: events.signal });
	for (const name of ["compositionstart", "compositionend"] as const) {
		editor.addEventListener(name, () => {
			hasFocusedToggleCheckpoint = false;
			syncAccess();
			refresh();
		}, { signal: events.signal });
	}
	for (const name of ["pointerdown", "mousedown"] as const) {
		surface.addEventListener(name, event => {
			event.stopPropagation();
			if (!allowed() || editor.ownerDocument.activeElement === editor) event.preventDefault();
		}, { signal: events.signal });
	}
	const handleHistoryKey = (event: KeyboardEvent): void => {
		if (!allowed() || event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey)) return;
		const key = event.key.toLowerCase();
		const action = key === "z" ? (event.shiftKey ? redo : undo)
			: key === "y" && event.ctrlKey && !event.metaKey && !event.shiftKey ? redo : null;
		if (!action) return;
		event.preventDefault();
		event.stopPropagation();
		hasFocusedToggleCheckpoint = false;
		action();
	};
	editor.addEventListener("keydown", event => {
		if (hasFocusedToggleCheckpoint && !hasPendingEdit() && !event.shiftKey && event.key.toLowerCase() === "z") {
			handleHistoryKey(event);
		}
	}, { signal: events.signal });
	surface.addEventListener("keydown", event => {
		event.stopPropagation();
		handleHistoryKey(event);
	}, { signal: events.signal });
	for (const name of ["click", "dblclick", "contextmenu", "keyup"]) {
		surface.addEventListener(name, event => event.stopPropagation(), { signal: events.signal });
	}
	surface.addEventListener("change", event => {
		const control = event.target;
		if (!(control instanceof HTMLInputElement)) return;
		const row = rowsByControl.get(control);
		if (!row || !editor.contains(row) || !row.matches(CHECKLIST_ROWS)) return;
		if (!allowed()) {
			control.checked = row.dataset.noteChecked === "true";
			syncAccess();
			return;
		}
		const checked = control.checked;
		const previousChecked = row.dataset.noteChecked === "true";
		onToggle(row, checked);
		hasFocusedToggleCheckpoint = checked !== previousChecked && (row.dataset.noteChecked === "true") === checked &&
			editor.ownerDocument.activeElement === editor && editor.isContentEditable;
		refresh();
	}, { signal: events.signal });
	const controller = {
		refresh, syncAccess,
		resetHistoryCheckpoint: (): void => { hasFocusedToggleCheckpoint = false; },
		dispose: (): void => {
			events.abort();
			observer?.disconnect();
			if (frame !== null) cancelAnimationFrame(frame);
			surface.remove();
			controllers.delete(note);
			activeControllers.delete(controller);
		},
	};
	controllers.set(note, controller);
	refresh();
	return controller;
}
