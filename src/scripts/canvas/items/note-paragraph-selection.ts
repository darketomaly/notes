import { getNoteCaretRangeFromPoint } from "./note-selection";

export const NOTE_PARAGRAPH_TAGS = new Set(["DIV", "P", "LI", "UL", "OL", "BLOCKQUOTE", "PRE", "H1", "H2", "H3", "H4", "H5", "H6"]);
let warnedUnavailable = false;

export function getNoteParagraphRangeFromPoint(editor: HTMLElement, x: number, y: number): Range | null {
	const caret = getNoteCaretRangeFromPoint(editor, x, y);
	const paragraph = caret ? getNoteParagraphRange(editor, caret) : null;
	if (!paragraph && !warnedUnavailable) {
		warnedUnavailable = true;
		console.warn("Note paragraph selection measurement is unavailable; keeping native selection.");
	}
	return paragraph;
}

export function getNoteParagraphRange(editor: HTMLElement, caret: Range): Range | null {
	let paragraph: Range | null = null;
	if (editor.contains(caret.startContainer)) {
		const range = editor.ownerDocument.createRange();
		range.setStart(editor, 0);
		range.collapse(true);
		const boundary = (node: Node, offset: number, nextNode: Node, nextOffset: number): void => {
			range.setEnd(node, offset);
			if (range.comparePoint(caret.startContainer, caret.startOffset) === 0) {
				paragraph = range.cloneRange();
			} else {
				range.setStart(nextNode, nextOffset);
				range.collapse(true);
			}
		};
		const visit = (parent: Node): void => {
			for (let index = 0; index < parent.childNodes.length && !paragraph; index++) {
				const child = parent.childNodes[index];
				if (child.nodeType === Node.TEXT_NODE) {
					for (const match of (child.textContent ?? "").matchAll(/\r\n|[\r\n]/g)) {
						boundary(child, match.index, child, match.index + match[0].length);
						if (paragraph) break;
					}
				} else if (child.nodeType === Node.ELEMENT_NODE) {
					if (child.nodeName === "BR") {
						boundary(parent, index, parent, index + 1);
						continue;
					}
					// Inline formatting stays within a paragraph; block elements delimit it.
					const block = NOTE_PARAGRAPH_TAGS.has(child.nodeName);
					if (block) boundary(parent, index, child, 0);
					if (!paragraph) visit(child);
					if (block && !paragraph) boundary(child, child.childNodes.length, parent, index + 1);
				}
			}
		};
		visit(editor);
		if (!paragraph) boundary(editor, editor.childNodes.length, editor, editor.childNodes.length);
	}
	return paragraph;
}
