import { isInlineInputComposing } from "./inline-input";

export const NOTE_LIST_FORMATS = [
	{ style: "dash", label: "Dash", marker: "-", shortcut: "- ", command: "insertUnorderedList" },
	{ style: "bullet", label: "Bullet", marker: "\u2022", shortcut: "\u2022 ", command: "insertUnorderedList" },
	{ style: "numbered", label: "Numbered", marker: "1.", shortcut: "1. ", command: "insertOrderedList" },
	{ style: "checklist", label: "Checklist", marker: "\u2610", shortcut: null, command: "insertUnorderedList" },
] as const;

export type NoteListFormat = typeof NOTE_LIST_FORMATS[number];
export type NoteListStyle = NoteListFormat["style"];

export function caretElement(node: Node | null): Element | null {
	return node instanceof Element ? node : node?.parentElement ?? null;
}

export function listRowAtCaret(caret: Range): HTMLLIElement | null {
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

export function getNoteListParentRow(row: HTMLLIElement): HTMLLIElement | null {
	const list = row.parentElement;
	const parent = list?.parentElement?.closest<HTMLLIElement>("li");
	if (parent) return parent;
	if (!list?.parentElement?.matches("ul, ol")) return null;
	for (let sibling = list.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
		if (sibling instanceof HTMLLIElement) return sibling;
	}
	return null;
}

export function getPreviousNoteListRow(row: HTMLLIElement): HTMLLIElement | null {
	for (let sibling = row.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
		if (sibling instanceof HTMLLIElement) return sibling;
		if (!sibling.matches("ul, ol")) break;
	}
	return null;
}

export function getNoteListRowTextNodes(row: HTMLLIElement): Text[] {
	const walker = row.ownerDocument.createTreeWalker(row, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
		acceptNode: node => node instanceof Element
			? (node.matches("ul, ol") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP)
			: NodeFilter.FILTER_ACCEPT,
	});
	const texts: Text[] = [];
	for (let node = walker.nextNode(); node; node = walker.nextNode()) {
		if (node instanceof Text) texts.push(node);
	}
	return texts;
}

export function getNoteListStyle(editor: HTMLElement): NoteListStyle | null {
	const selection = editor.ownerDocument.getSelection();
	if (!selection?.rangeCount || !editor.contains(selection.anchorNode) || !editor.contains(selection.focusNode)) return null;
	const range = selection.getRangeAt(0);
	const row = listRowAtCaret(range);
	if (!row || !editor.contains(row)) return null;
	const styleOf = (row: HTMLLIElement): NoteListStyle => {
		const format = NOTE_LIST_FORMATS.find(format => format.style === row.dataset.noteListStyle);
		return format?.style ?? (row.parentElement?.tagName === "OL" ? "numbered" : "dash");
	};
	const style = styleOf(row);
	if (range.collapsed) return style;
	const document = editor.ownerDocument;
	if (!document.queryCommandState("insertOrderedList") && !document.queryCommandState("insertUnorderedList")) return null;
	const rows = Array.from(editor.querySelectorAll<HTMLLIElement>("li")).filter(row => range.intersectsNode(row));
	return rows.every(row => styleOf(row) === style) ? style : null;
}

export function applyNoteListStyle(
	editor: HTMLElement,
	style: NoteListStyle,
	{ toggle = false, onError }: { toggle?: boolean; onError: (error: Error) => void },
): boolean {
	const document = editor.ownerDocument;
	const selection = document.getSelection();
	if (!editor.isConnected || !editor.isContentEditable || isInlineInputComposing(editor) ||
		!selection?.rangeCount || !editor.contains(selection.anchorNode) || !editor.contains(selection.focusNode)) {
		onError(new Error("Select text or place the caret in a note before changing its list."));
		return false;
	}
	const format = NOTE_LIST_FORMATS.find(format => format.style === style);
	if (!format) {
		onError(new Error("That list style is unavailable."));
		return false;
	}
	const current = getNoteListStyle(editor);
	if (!toggle && current === style) return true;
	const run = (command: string): boolean => {
		if (document.execCommand(command)) return true;
		onError(new Error("Could not change the list. Your text has been kept."));
		return false;
	};
	if (toggle && current === style) {
		if (!run(format.command)) return false;
		editor.dispatchEvent(new Event("input", { bubbles: true }));
		return true;
	}

	const rowsBefore = new Set(editor.querySelectorAll<HTMLLIElement>("li"));
	const ordered = document.queryCommandState("insertOrderedList");
	const unordered = document.queryCommandState("insertUnorderedList");
	// Recreate only the native command's affected rows so undo retains their old marker attributes.
	if (ordered || unordered) {
		if (!run(ordered ? "insertOrderedList" : "insertUnorderedList")) return false;
	} else if (Array.from(rowsBefore).some(row => selection.getRangeAt(0).intersectsNode(row))) {
		if (!run("insertUnorderedList") || !run("insertUnorderedList")) return false;
	}
	if (!run(format.command)) return false;
	const rows = Array.from(editor.querySelectorAll<HTMLLIElement>("li")).filter(row => !rowsBefore.has(row));
	if (rows.length === 0) {
		onError(new Error("Could not find the new list rows. Your text has been kept."));
		return false;
	}
	for (const row of rows) row.dataset.noteListStyle = style;
	editor.dispatchEvent(new Event("input", { bubbles: true }));
	return true;
}
