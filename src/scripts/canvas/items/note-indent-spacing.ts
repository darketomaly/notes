function styleOf(element: Element): CSSStyleDeclaration {
	const view = element.ownerDocument.defaultView;
	if (!view) throw new Error("Could not measure room for paragraph indentation.");
	return view.getComputedStyle(element);
}

export function getNoteIndentLength(element: Element, property: string): number {
	const style = styleOf(element);
	const value = style.getPropertyValue(property).trim().match(/^(\d+(?:\.\d+)?|\.\d+)(em|px)$/);
	const length = value ? Number(value[1]) * (value[2] === "em" ? Number.parseFloat(style.fontSize) : 1) : NaN;
	if (!Number.isFinite(length) || length <= 0) throw new Error("The paragraph indentation spacing is invalid.");
	return length;
}

export function getNoteContentWidth(element: Element): number {
	const box = styleOf(element);
	let width = Number.parseFloat(box.width);
	if (box.boxSizing === "border-box") {
		width -= Number.parseFloat(box.paddingLeft) + Number.parseFloat(box.paddingRight) +
			Number.parseFloat(box.borderLeftWidth) + Number.parseFloat(box.borderRightWidth);
	}
	if (!Number.isFinite(width)) throw new Error("Could not measure room for paragraph indentation.");
	return width;
}

export function hasNoteListIndentRoom(
	editor: HTMLElement, row: HTMLLIElement, previous: HTMLLIElement,
): boolean {
	const last = previous.lastElementChild;
	const existing = last?.matches("ul, ol") && last.tagName === row.parentElement?.tagName ? last : null;
	const width = Math.min(getNoteContentWidth(editor), getNoteContentWidth(previous),
		existing ? getNoteContentWidth(existing)
			: getNoteContentWidth(previous) - getNoteIndentLength(previous, "--note-list-indent"));
	const reduction = Math.max(0, getNoteContentWidth(row) - width);
	const minimum = getNoteIndentLength(previous, "--note-paragraph-min-width");
	return [row, ...row.querySelectorAll("li, [data-note-indent]:not(:has([data-note-indent-root]))")].every(child =>
		getNoteContentWidth(child) - reduction >= Math.max(minimum,
			getNoteIndentLength(child, "--note-paragraph-min-width")));
}
