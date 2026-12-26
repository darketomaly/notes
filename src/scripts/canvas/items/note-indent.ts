import { isInlineInputComposing } from "./inline-input";
import { listRowAtCaret } from "./note-list-format";
import { getNoteParagraphRange, NOTE_PARAGRAPH_TAGS } from "./note-paragraph-selection";
import { applyNoteIndent, getNoteIndentLevel } from "./note-indent-format";

function hasIndentRoom(editor: HTMLElement, paragraph: Range, level: number): boolean {
	const view = editor.ownerDocument.defaultView;
	if (!view) throw new Error("Could not measure room for paragraph indentation.");
	const start = paragraph.startContainer;
	const context = start instanceof Element ? start : start.parentElement;
	let container = paragraph.commonAncestorContainer instanceof Element
		? paragraph.commonAncestorContainer : paragraph.commonAncestorContainer.parentElement;
	while (container && container !== editor && !NOTE_PARAGRAPH_TAGS.has(container.tagName)) {
		container = container.parentElement;
	}
	const style = view.getComputedStyle(context ?? editor);
	const fontSize = Number.parseFloat(style.fontSize);
	const pixels = (property: string): number => {
		const value = style.getPropertyValue(property).trim().match(/^(\d+(?:\.\d+)?|\.\d+)(em|px)$/);
		const length = value ? Number(value[1]) * (value[2] === "em" ? fontSize : 1) : NaN;
		if (!Number.isFinite(length) || length <= 0) throw new Error("The paragraph indentation spacing is invalid.");
		return length;
	};
	const contentWidth = (element: Element): number => {
		const box = view.getComputedStyle(element);
		let width = Number.parseFloat(box.width);
		if (box.boxSizing === "border-box") {
			width -= Number.parseFloat(box.paddingLeft) + Number.parseFloat(box.paddingRight) +
				Number.parseFloat(box.borderLeftWidth) + Number.parseFloat(box.borderRightWidth);
		}
		return width;
	};
	const width = Math.min(contentWidth(editor), contentWidth(container ?? editor));
	if (!Number.isFinite(width)) throw new Error("Could not measure room for paragraph indentation.");
	return width - pixels("--note-paragraph-indent") * level >= pixels("--note-paragraph-min-width");
}

export function attachNoteIndent(
	editor: HTMLElement,
	{ canEdit, onError }: { canEdit: () => boolean; onError: (error: Error) => void },
): { dispose: () => void } {
	const document = editor.ownerDocument;
	const events = new AbortController();
	const changeIndent = (event: KeyboardEvent | InputEvent, outdent: boolean, backspace = false): void => {
		if (event.defaultPrevented || !event.cancelable || event.isComposing || isInlineInputComposing(editor) ||
			document.activeElement !== editor || !editor.isContentEditable || !canEdit()) return;
		const selection = document.getSelection();
		if (!selection?.rangeCount || !selection.anchorNode || !selection.focusNode ||
			!editor.contains(selection.anchorNode) || !editor.contains(selection.focusNode)) return;
		const caret = document.createRange();
		caret.setStart(selection.focusNode, selection.focusOffset);
		caret.collapse(true);
		// List hierarchy and marker indentation belong to the subsequent list feature.
		if (listRowAtCaret(caret)) return;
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
		if (event instanceof InputEvent && event.inputType === "deleteContentBackward") {
			changeIndent(event, true, true);
		}
	}, { signal: events.signal });
	return { dispose: () => events.abort() };
}
