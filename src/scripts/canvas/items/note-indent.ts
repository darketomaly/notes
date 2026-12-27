import { isInlineInputComposing } from "./inline-input";
import { listRowAtCaret } from "./note-list-format";
import { getNoteParagraphRange, NOTE_PARAGRAPH_TAGS } from "./note-paragraph-selection";
import { applyNoteIndent, getNoteIndentLevel } from "./note-indent-format";
import { getNoteContentWidth, getNoteIndentLength } from "./note-indent-spacing";
import { changeNoteListIndent } from "./note-list-indent";
import { attachNativeListEdit } from "./native-list-edit";

function hasIndentRoom(editor: HTMLElement, paragraph: Range, level: number): boolean {
	const start = paragraph.startContainer;
	const context = start instanceof Element ? start : start.parentElement;
	let container = paragraph.commonAncestorContainer instanceof Element
		? paragraph.commonAncestorContainer : paragraph.commonAncestorContainer.parentElement;
	while (container && container !== editor && !NOTE_PARAGRAPH_TAGS.has(container.tagName)) {
		container = container.parentElement;
	}
	const width = Math.min(getNoteContentWidth(editor), getNoteContentWidth(container ?? editor));
	return width - getNoteIndentLength(context ?? editor, "--note-paragraph-indent") * level >=
		getNoteIndentLength(context ?? editor, "--note-paragraph-min-width");
}

export function attachNoteIndent(
	editor: HTMLElement,
	{ canEdit, onError }: { canEdit: () => boolean; onError: (error: Error) => void },
): { dispose: () => void } {
	const document = editor.ownerDocument;
	const events = new AbortController();
	const nativeEdit = attachNativeListEdit(editor, { canEdit, onError });
	const changeIndent = (
		event: KeyboardEvent | InputEvent, outdent: boolean, backspace = false, emptyEnter = false,
	): void => {
		if (event.defaultPrevented || !event.cancelable || event.isComposing || isInlineInputComposing(editor) ||
			document.activeElement !== editor || !editor.isContentEditable || !canEdit()) return;
		const selection = document.getSelection();
		if (!selection?.rangeCount || !selection.anchorNode || !selection.focusNode ||
			!editor.contains(selection.anchorNode) || !editor.contains(selection.focusNode)) return;
		const caret = document.createRange();
		caret.setStart(selection.focusNode, selection.focusOffset);
		caret.collapse(true);
		const row = listRowAtCaret(caret);
		if (row) {
			changeNoteListIndent(editor, row, caret, event, { outdent, backspace, emptyEnter, nativeEdit, onError });
			return;
		}
		if (emptyEnter) return;
		const paragraph = getNoteParagraphRange(editor, caret);
		if (!paragraph) {
			onError(new Error("Could not find the paragraph to indent or outdent. Your text has been kept."));
			return;
		}
		if (backspace) {
			const prefix = paragraph.cloneRange();
			prefix.setEnd(caret.startContainer, caret.startOffset);
			if (!selection.isCollapsed || prefix.toString() || prefix.cloneContents().querySelector("br, img, svg, hr, input")) return;
		}
		let level: number;
		try {
			level = getNoteIndentLevel(paragraph);
		} catch (error) {
			onError(error instanceof Error ? error : new Error("Could not read the paragraph indentation."));
			return;
		}
		if (outdent && level === 0 && backspace) return;
		event.preventDefault();
		event.stopPropagation();
		if (outdent && level === 0) return;
		if (!outdent) {
			try {
				if (!hasIndentRoom(editor, paragraph, level + 1)) return;
			} catch (error) {
				onError(error instanceof Error ? error : new Error("Could not measure room for paragraph indentation."));
				return;
			}
		}
		applyNoteIndent(editor, paragraph, level + (outdent ? -1 : 1), onError);
	};
	editor.addEventListener("keydown", event => {
		if (event.key === "Tab" && !event.ctrlKey && !event.metaKey && !event.altKey) {
			changeIndent(event, event.shiftKey);
		}
	}, { signal: events.signal });
	editor.addEventListener("beforeinput", event => {
		if (!(event instanceof InputEvent)) return;
		if (event.inputType === "deleteContentBackward") changeIndent(event, true, true);
		else if (event.inputType === "insertParagraph") changeIndent(event, true, false, true);
	}, { signal: events.signal });
	return { dispose: () => { events.abort(); nativeEdit.dispose(); } };
}
