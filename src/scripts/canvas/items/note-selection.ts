import { isInlineInputComposing } from "./inline-input";

let warnedUnavailable = false;

export function getNoteCaretRangeFromPoint(editor: HTMLElement, x: number, y: number): Range | null {
	const document = editor.ownerDocument;
	const caretDocument = document as Document & {
		caretRangeFromPoint?: (x: number, y: number) => Range | null;
	};
	if (caretDocument.caretRangeFromPoint) {
		const range = caretDocument.caretRangeFromPoint(x, y);
		return range && editor.contains(range.startContainer) ? range : null;
	}
	const caret = document.caretPositionFromPoint?.(x, y);
	if (!caret || !editor.contains(caret.offsetNode)) return null;
	const range = document.createRange();
	range.setStart(caret.offsetNode, caret.offset);
	range.collapse(true);
	return range;
}

export function attachNoteSelection(editor: HTMLElement): { dispose: () => void } {
	const document = editor.ownerDocument;
	const window = document.defaultView;
	if (!window) throw new Error("A note editor requires a window.");
	const events = new AbortController();
	let drag: AbortController | null = null;
	let mouseStart = false;
	let frame: number | null = null;
	let point: { x: number; y: number } | null = null;
	const stop = (): void => {
		drag?.abort();
		drag = null;
		mouseStart = false;
		if (frame !== null) window.cancelAnimationFrame(frame);
		frame = null;
		point = null;
	};
	const project = (): void => {
		frame = null;
		const current = point;
		if (!drag) point = null;
		if (!current || !editor.isConnected || document.activeElement !== editor ||
			!editor.isContentEditable || isInlineInputComposing(editor)) {
			stop();
			return;
		}
		const bounds = editor.getBoundingClientRect();
		const above = current.y < bounds.top;
		const below = current.y >= bounds.bottom;
		if ((!above && !below && current.x >= bounds.left && current.x < bounds.right) ||
			bounds.width <= 2 || bounds.height <= 2) return;
		const selection = window.getSelection();
		if (!selection?.anchorNode || !editor.contains(selection.anchorNode)) return;
		let caret: Range | null;
		if ((above && editor.scrollTop <= 0) ||
			(below && editor.scrollTop + editor.clientHeight >= editor.scrollHeight - 1)) {
			caret = document.createRange();
			caret.selectNodeContents(editor);
			caret.collapse(above);
		} else {
			let x = Math.max(bounds.left + 1, Math.min(current.x, bounds.right - 1));
			const anchor = document.createRange();
			anchor.setStart(selection.anchorNode, selection.anchorOffset);
			anchor.collapse(true);
			const anchorBounds = anchor.getBoundingClientRect();
			// Beyond the sides, vertical selection includes the pointed row in either direction.
			if (below || (anchorBounds.height > 0 && current.y >= anchorBounds.bottom)) x = bounds.right - 1;
			else if (above || (anchorBounds.height > 0 && current.y < anchorBounds.top)) x = bounds.left + 1;
			const y = Math.max(bounds.top + 1, Math.min(current.y, bounds.bottom - 1));
			caret = getNoteCaretRangeFromPoint(editor, x, y);
		}
		if (!caret) {
			if (!warnedUnavailable) {
				warnedUnavailable = true;
				console.warn("Note selection boundary measurement is unavailable; keeping native selection.");
			}
			return;
		}
		selection.extend(caret.startContainer, caret.startOffset);
	};
	const schedule = (event: MouseEvent): void => {
		point = { x: event.clientX, y: event.clientY };
		// Native drag selection updates after mouse dispatch; correct it before the next paint.
		if (frame === null) frame = window.requestAnimationFrame(project);
	};
	const scrolled = (): void => {
		if (drag && point && frame === null) frame = window.requestAnimationFrame(project);
	};
	const move = (event: MouseEvent): void => {
		if (!(event.buttons & 1)) stop();
		else schedule(event);
	};
	const release = (event: MouseEvent): void => {
		if (event.button !== 0) return;
		schedule(event);
		drag?.abort();
		drag = null;
	};
	editor.addEventListener("pointerdown", event => {
		stop();
		mouseStart = event.pointerType === "mouse" && event.button === 0;
	}, { signal: events.signal });
	editor.addEventListener("mousedown", event => {
		const mouse = mouseStart;
		stop();
		if (!mouse || event.button !== 0 || event.detail !== 1 || !editor.isContentEditable ||
			isInlineInputComposing(editor)) return;
		drag = new AbortController();
		const signal = drag.signal;
		editor.addEventListener("scroll", scrolled, { signal });
		window.addEventListener("mousemove", move, { signal });
		window.addEventListener("mouseup", release, { signal });
		window.addEventListener("pointercancel", stop, { signal });
		window.addEventListener("blur", stop, { signal });
		window.addEventListener("pagehide", stop, { signal });
		document.addEventListener("visibilitychange", () => {
			if (document.visibilityState === "hidden") stop();
		}, { signal });
	}, { signal: events.signal });
	editor.addEventListener("blur", stop, { signal: events.signal });
	editor.addEventListener("compositionstart", stop, { signal: events.signal });
	editor.addEventListener("dragstart", stop, { signal: events.signal });
	return { dispose: () => { stop(); events.abort(); } };
}
