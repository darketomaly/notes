import type { Point } from "../model";

export interface EditingBounds {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

let titleMeasurements: CanvasRenderingContext2D | null | undefined;

function getTitleCaretBounds(editor: HTMLInputElement, rect: DOMRect): EditingBounds {
	if (titleMeasurements === undefined) {
		titleMeasurements = document.createElement("canvas").getContext("2d");
		if (!titleMeasurements) console.warn("Title caret measurement is unavailable; keeping native input bounds.");
	}
	if (!titleMeasurements || editor.offsetWidth === 0) return rect;
	const styles = getComputedStyle(editor);
	titleMeasurements.font = `${styles.fontStyle} ${styles.fontVariant} ${styles.fontWeight} ${styles.fontSize} ${styles.fontFamily}`;
	const spacing = parseFloat(styles.letterSpacing) || 0;
	if ("letterSpacing" in titleMeasurements) titleMeasurements.letterSpacing = `${spacing}px`;
	const offset = editor.selectionDirection === "backward" ? editor.selectionStart : editor.selectionEnd;
	const prefix = editor.value.slice(0, offset ?? editor.value.length);
	let advance = titleMeasurements.measureText(prefix).width;
	if (!("letterSpacing" in titleMeasurements)) advance += Math.max(0, Array.from(prefix).length - 1) * spacing;
	const inset = parseFloat(styles.paddingLeft) + parseFloat(styles.borderLeftWidth);
	const scale = rect.width / editor.offsetWidth;
	const left = Math.max(rect.left, Math.min(rect.right, rect.left + (inset + advance - editor.scrollLeft) * scale));
	return { left, right: left, top: rect.top, bottom: rect.bottom };
}

export function getEditingCaretBounds(editor: HTMLElement): EditingBounds {
	const editorRect = editor.getBoundingClientRect();
	if (editor instanceof HTMLInputElement) return getTitleCaretBounds(editor, editorRect);
	const selection = window.getSelection();
	if (!selection?.focusNode || !editor.contains(selection.focusNode)) return editorRect;
	const range = document.createRange();
	range.setStart(selection.focusNode, selection.focusOffset);
	range.collapse(true);
	let caret = range.getBoundingClientRect();
	const nativeCaret = caret.height > 0;
	if (caret.height === 0) {
		const node = selection.focusNode instanceof Element ? selection.focusNode : selection.focusNode.parentElement;
		const child = node === editor ? editor.childNodes[Math.max(0, selection.focusOffset - 1)] : node;
		caret = (child instanceof HTMLElement ? child : editor).getBoundingClientRect();
	}
	const lineHeight = parseFloat(getComputedStyle(editor).lineHeight);
	const scale = editor.offsetWidth ? editorRect.width / editor.offsetWidth : 1;
	const height = nativeCaret ? caret.height : Math.min(caret.height || editorRect.height,
		Number.isFinite(lineHeight) ? lineHeight * scale : editorRect.height);
	// An intentionally scrolled note must not pan the canvas back to its offscreen selection.
	const top = Math.max(editorRect.top, Math.min(caret.top, editorRect.bottom - height));
	const left = Math.max(editorRect.left, Math.min(caret.left, editorRect.right));
	return { left, right: left, top, bottom: top + height };
}

export function getEditingRevealOffset(
	anchor: EditingBounds,
	bounds: EditingBounds,
	currentOffset: Point,
	padding: number,
): Point {
	const reveal = (start: number, end: number, minimum: number, maximum: number, offset: number): number => {
		const margin = Math.min(padding, Math.max(0, (maximum - minimum - (end - start)) / 2));
		const originalStart = start - offset;
		const originalEnd = end - offset;
		if (originalStart < minimum + margin) return minimum + margin - originalStart;
		if (originalEnd > maximum - margin) return maximum - margin - originalEnd;
		return 0;
	};
	return {
		x: reveal(anchor.left, anchor.right, bounds.left, bounds.right, currentOffset.x),
		y: reveal(anchor.top, anchor.bottom, bounds.top, bounds.bottom, currentOffset.y),
	};
}
