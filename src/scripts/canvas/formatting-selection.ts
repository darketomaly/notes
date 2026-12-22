export interface FormattingSelection {
	editor: HTMLElement;
	scope: string;
	range: Range;
	backward: boolean;
}

export function captureFormattingSelection(editor: HTMLElement, scope: string): FormattingSelection | null {
	const selection = editor.ownerDocument.getSelection();
	if (!selection?.rangeCount || !editor.contains(selection.anchorNode) || !editor.contains(selection.focusNode)) return null;
	const range = selection.getRangeAt(0).cloneRange();
	return {
		editor, scope, range,
		backward: !range.collapsed && selection.anchorNode === range.endContainer && selection.anchorOffset === range.endOffset,
	};
}

export function hasFormattingSelection(current: FormattingSelection): boolean {
	return current.editor.contains(current.range.startContainer) && current.editor.contains(current.range.endContainer);
}

export function restoreFormattingSelection(current: FormattingSelection): void {
	const selection = current.editor.ownerDocument.getSelection();
	if (!selection) return;
	const { range, backward } = current;
	const anchor = backward ? range.endContainer : range.startContainer;
	const anchorOffset = backward ? range.endOffset : range.startOffset;
	const focus = backward ? range.startContainer : range.endContainer;
	const focusOffset = backward ? range.startOffset : range.endOffset;
	if (selection.anchorNode !== anchor || selection.anchorOffset !== anchorOffset ||
		selection.focusNode !== focus || selection.focusOffset !== focusOffset) {
		selection.setBaseAndExtent(anchor, anchorOffset, focus, focusOffset);
	}
}
