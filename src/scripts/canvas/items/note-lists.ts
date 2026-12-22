import { isInlineInputComposing } from "./inline-input";
import { NOTE_PARAGRAPH_TAGS } from "./note-paragraph-selection";

interface ListShortcut {
	command: "insertUnorderedList" | "insertOrderedList";
	style: "dash" | "bullet" | "numbered";
}

const LIST_SHORTCUTS = new Map<string, ListShortcut>([
	["- ", { command: "insertUnorderedList", style: "dash" }],
	["\u2022 ", { command: "insertUnorderedList", style: "bullet" }],
	["1. ", { command: "insertOrderedList", style: "numbered" }],
]);
const MAX_SHORTCUT_LENGTH = Math.max(...Array.from(LIST_SHORTCUTS.keys(), value => value.length));
const EMBEDDED_CONTENT = "img, svg, hr, video, audio, canvas, input, textarea, button, [contenteditable=false]";

function caretElement(node: Node | null): Element | null {
	return node instanceof Element ? node : node?.parentElement ?? null;
}

function listRowAtCaret(caret: Range): HTMLLIElement | null {
	const row = caretElement(caret.startContainer)?.closest<HTMLLIElement>("li");
	if (row) return row;
	if (!(caret.startContainer instanceof Element)) return null;
	const edgeRow = (node: ChildNode | null, first: boolean): HTMLLIElement | null => {
		if (node instanceof HTMLLIElement) return node;
		if (!(node instanceof Element) || !node.matches("ul, ol")) return null;
		const child = first ? node.firstElementChild : node.lastElementChild;
		return child instanceof HTMLLIElement ? child : null;
	};
	// Empty native lists can expose the caret at the list's boundary rather than inside its row.
	return edgeRow(caret.startContainer.childNodes.item(caret.startOffset), true) ??
		edgeRow(caret.startOffset > 0 ? caret.startContainer.childNodes.item(caret.startOffset - 1) : null, false);
}

function isLineBoundary(node: Node): boolean {
	return node instanceof Element && (node.tagName === "BR" || NOTE_PARAGRAPH_TAGS.has(node.tagName));
}

function getShortcut(editor: HTMLElement, caret: Range, input: string): (ListShortcut & { range: Range }) | null {
	const range = caret.cloneRange();
	let node = caret.startContainer;
	let offset = caret.startOffset;
	let prefix = "";
	for (;;) {
		if (node instanceof Element && node.matches(EMBEDDED_CONTENT)) return null;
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
	const shortcut = LIST_SHORTCUTS.get(prefix + input);
	return shortcut ? { range, ...shortcut } : null;
}

export function attachNoteLists(
	editor: HTMLElement,
	{ canEdit, onError }: { canEdit: () => boolean; onError: (error: Error) => void },
): { dispose: () => void } {
	const document = editor.ownerDocument;
	const events = new AbortController();
	editor.addEventListener("beforeinput", event => {
		if (!(event instanceof InputEvent) || event.defaultPrevented || !event.cancelable ||
			event.isComposing || isInlineInputComposing(editor) ||
			document.activeElement !== editor || !editor.isContentEditable || !canEdit()) return;
		const backspace = event.inputType === "deleteContentBackward";
		if (!backspace && (event.inputType !== "insertText" || !event.data?.endsWith(" ") ||
			event.data.length > MAX_SHORTCUT_LENGTH)) return;
		const selection = document.getSelection();
		if (!selection?.rangeCount || !selection.isCollapsed || !editor.contains(selection.anchorNode)) return;
		const caret = selection.getRangeAt(0).cloneRange();
		const element = caretElement(caret.startContainer);
		if (element?.closest("[contenteditable=false]")) return;
		if (backspace) {
			const row = listRowAtCaret(caret);
			if (!row || !editor.contains(row) || row.textContent || row.querySelector(`ul, ol, ${EMBEDDED_CONTENT}`)) return;
			event.preventDefault();
			if (!document.execCommand("insertParagraph")) {
				onError(new Error("Could not remove the empty list row. Please press Enter to leave the list."));
			}
			return;
		}
		if (element?.closest("li, ul, ol, pre, [contenteditable=false]")) return;
		if (!event.data) return;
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
		const row = selection.rangeCount ? listRowAtCaret(selection.getRangeAt(0)) : null;
		if (!row || !editor.contains(row)) {
			selection.collapseToEnd();
			onError(new Error("Could not find the new list row. Your text has been kept."));
			return;
		}
		// Native commands can merge adjacent lists; row styles must not restyle their neighbors.
		row.dataset.noteListStyle = shortcut.style;
		editor.dispatchEvent(new Event("input", { bubbles: true }));
		if (marker && (selection.toString() !== marker || !document.execCommand("delete"))) {
			selection.collapseToEnd();
			onError(new Error("Could not remove the list shortcut. Your text has been kept."));
			return;
		}
		event.preventDefault();
	}, { signal: events.signal });
	return { dispose: () => events.abort() };
}
