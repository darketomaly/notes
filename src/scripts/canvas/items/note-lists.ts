import { isInlineInputComposing } from "./inline-input";
import { NOTE_PARAGRAPH_TAGS } from "./note-paragraph-selection";

const LIST_SHORTCUTS = new Map([["- ", "insertUnorderedList"]]);
const MAX_SHORTCUT_LENGTH = Math.max(...Array.from(LIST_SHORTCUTS.keys(), value => value.length));

function isLineBoundary(node: Node): boolean {
	return node instanceof Element && (node.tagName === "BR" || NOTE_PARAGRAPH_TAGS.has(node.tagName));
}

function getShortcut(editor: HTMLElement, caret: Range, input: string): { range: Range; command: string } | null {
	const range = caret.cloneRange();
	let node = caret.startContainer;
	let offset = caret.startOffset;
	let prefix = "";
	for (;;) {
		if (node instanceof Element &&
			node.matches("img, svg, hr, video, audio, canvas, input, textarea, button, [contenteditable=false]")) return null;
		if (node.nodeType === Node.TEXT_NODE) {
			const text = (node.textContent ?? "").slice(0, offset);
			const start = Math.max(text.lastIndexOf("\n"), text.lastIndexOf("\r")) + 1;
			prefix = text.slice(start) + prefix;
			if (prefix.length + input.length > MAX_SHORTCUT_LENGTH) return null;
			range.setStart(node, start);
			if (start > 0) break;
		} else if (offset > 0) {
			node = node.childNodes[offset - 1];
			if (isLineBoundary(node)) break;
			offset = node.nodeType === Node.TEXT_NODE ? (node.textContent?.length ?? 0) : node.childNodes.length;
			continue;
		}
		if (node === editor || isLineBoundary(node)) break;
		const previous = node.previousSibling;
		if (previous) {
			if (isLineBoundary(previous)) break;
			node = previous;
			offset = node.nodeType === Node.TEXT_NODE ? (node.textContent?.length ?? 0) : node.childNodes.length;
		} else {
			const parent = node.parentNode;
			if (!parent) return null;
			node = parent;
			offset = 0;
		}
	}
	const command = LIST_SHORTCUTS.get(prefix + input);
	return command ? { range, command } : null;
}

export function attachNoteLists(
	editor: HTMLElement,
	{ canEdit, onError }: { canEdit: () => boolean; onError: (error: Error) => void },
): { dispose: () => void } {
	const document = editor.ownerDocument;
	const events = new AbortController();
	editor.addEventListener("beforeinput", event => {
		if (!(event instanceof InputEvent) || event.defaultPrevented || !event.cancelable ||
			event.inputType !== "insertText" || !event.data?.endsWith(" ") ||
			event.data.length > MAX_SHORTCUT_LENGTH || event.isComposing || isInlineInputComposing(editor) ||
			document.activeElement !== editor || !editor.isContentEditable || !canEdit()) return;
		const selection = document.getSelection();
		if (!selection?.rangeCount || !selection.isCollapsed || !editor.contains(selection.anchorNode)) return;
		const caret = selection.getRangeAt(0).cloneRange();
		const element = caret.startContainer instanceof Element ? caret.startContainer : caret.startContainer.parentElement;
		if (element?.closest("li, ul, ol, pre, [contenteditable=false]")) return;
		const shortcut = getShortcut(editor, caret, event.data);
		if (!shortcut) return;

		const marker = shortcut.range.toString();
		if (marker) {
			selection.removeAllRanges();
			selection.addRange(shortcut.range);
		}
		// Native commands retain rich-text typing styles and the browser's undo stack.
		if (!document.execCommand(shortcut.command)) {
			if (marker) {
				selection.removeAllRanges();
				selection.addRange(caret);
			}
			onError(new Error("Could not start a list. Your text has been kept."));
			return;
		}
		if (marker && (selection.toString() !== marker || !document.execCommand("delete"))) {
			selection.collapseToEnd();
			onError(new Error("Could not remove the list shortcut. Your text has been kept."));
			return;
		}
		event.preventDefault();
	}, { signal: events.signal });
	return { dispose: () => events.abort() };
}
