import { getNoteListParentRow, getPreviousNoteListRow, listRowAtCaret } from "./note-list-format";
import { hasNoteListIndentRoom } from "./note-indent-spacing";
import {
	captureNativeTextPosition, restoreNativeTextPosition, captureNativeTypingFormat, restoreNativeTypingFormat,
} from "./native-edit-selection";

type ListElement = HTMLUListElement | HTMLOListElement;
const isList = (element: Element | null): element is ListElement =>
	element instanceof HTMLUListElement || element instanceof HTMLOListElement;
const hasRows = (list: Element): boolean => Array.from(list.children).some(child => child instanceof HTMLLIElement);

function normalizeNestedLists(list: ListElement): void {
	for (const child of Array.from(list.children)) {
		if (isList(child) && child.previousElementSibling instanceof HTMLLIElement) {
			child.previousElementSibling.append(child);
		}
	}
	const visit = (element: Element): void => {
		for (const child of Array.from(element.children)) {
			if (isList(child)) normalizeNestedLists(child);
			else visit(child);
		}
	};
	visit(list);
}

function appendNestedList(row: HTMLLIElement, list: ListElement): void {
	const last = row.lastElementChild;
	if (isList(last) && last.tagName === list.tagName && !list.hasAttribute("start") && !list.hasAttribute("type")) {
		last.append(...Array.from(list.childNodes));
	} else row.append(list);
}

export function changeNoteListIndent(
	editor: HTMLElement,
	row: HTMLLIElement,
	caret: Range,
	event: KeyboardEvent | InputEvent,
	{ outdent, backspace, emptyEnter, onError }: {
		outdent: boolean; backspace: boolean; emptyEnter: boolean; onError: (error: Error) => void;
	},
): void {
	const document = editor.ownerDocument;
	const selection = document.getSelection();
	if (!selection?.anchorNode || !selection.focusNode || !editor.contains(row)) return;
	const parent = getNoteListParentRow(row);
	if (backspace || emptyEnter) {
		const empty = !row.textContent && row.querySelectorAll("br").length <= 1 &&
			!row.querySelector("ul, ol, img, svg, hr, input, video, audio");
		if (emptyEnter && (!parent || !selection.isCollapsed || !empty)) return;
		const prefix = document.createRange();
		prefix.selectNodeContents(row);
		prefix.setEnd(caret.startContainer, caret.startOffset);
		if (!selection.isCollapsed || (!empty &&
			(prefix.toString() || prefix.cloneContents().querySelector("br, img, svg, hr, input")))) return;
	}
	if (outdent && !parent && backspace) return;
	event.preventDefault();
	event.stopPropagation();
	const previous = getPreviousNoteListRow(row);
	if (outdent ? !parent : !previous) return;
	if (!isList(row.parentElement)) {
		onError(new Error("Could not find the list to indent or outdent. Your text has been kept."));
		return;
	}
	if (!outdent && previous) {
		try {
			if (!hasNoteListIndentRoom(editor, row, previous)) return;
		} catch (error) {
			onError(error instanceof Error ? error : new Error("Could not measure room for list indentation."));
			return;
		}
	}
	let list = row.parentElement;
	for (let node = list.parentElement; node && node !== editor; node = node.parentElement) {
		if (isList(node)) list = node;
	}
	const rows = Array.from(editor.querySelectorAll<HTMLLIElement>("li"));
	const listRows = Array.from(list.querySelectorAll<HTMLLIElement>("li"));
	const copy = list.cloneNode(true);
	if (!(copy instanceof Element) || !isList(copy)) {
		onError(new Error("Could not retain the list structure. Your text has been kept."));
		return;
	}
	normalizeNestedLists(copy);
	const nextRow = copy.querySelectorAll<HTMLLIElement>("li")[listRows.indexOf(row)];
	const nextList = nextRow?.parentElement;
	if (!nextRow || !isList(nextList)) {
		onError(new Error("Could not find the list row to change. Your text has been kept."));
		return;
	}
	if (outdent) {
		const nextParent = getNoteListParentRow(nextRow);
		if (!nextParent || !isList(nextParent.parentElement)) {
			onError(new Error("Could not find the parent list row. Your text has been kept."));
			return;
		}
		// Following siblings become this row's children, keeping document text order unchanged.
		const tail = document.createRange();
		tail.setStartAfter(nextRow);
		tail.setEnd(nextParent, nextParent.childNodes.length);
		const following = tail.extractContents();
		for (const child of Array.from(following.querySelectorAll("ul, ol")).reverse()) {
			if (!hasRows(child)) child.remove();
		}
		for (const child of Array.from(following.childNodes)) {
			if (child instanceof Element && isList(child)) appendNestedList(nextRow, child);
			else nextRow.append(child);
		}
		nextParent.parentElement.insertBefore(nextRow, nextParent.nextSibling);
	} else {
		const nextPrevious = getPreviousNoteListRow(nextRow);
		if (!nextPrevious) {
			onError(new Error("Could not find the preceding list row. Your text has been kept."));
			return;
		}
		const nested = document.createElement(nextList instanceof HTMLOListElement ? "ol" : "ul");
		nested.append(nextRow);
		appendNestedList(nextPrevious, nested);
	}
	if (!hasRows(nextList)) nextList.remove();

	const capturePoint = (node: Node, offset: number) => {
		const range = document.createRange();
		range.setStart(node, offset);
		range.collapse(true);
		const pointRow = listRowAtCaret(range);
		if (!pointRow || !editor.contains(pointRow)) return { range, position: null };
		const bounds = document.createRange();
		bounds.selectNodeContents(pointRow);
		const side = bounds.comparePoint(node, offset);
		const position = side === 0 ? captureNativeTextPosition(bounds, node, offset)
			: { offset: side < 0 ? 0 : (pointRow.textContent?.length ?? 0), next: side < 0 };
		return { range, position: { row: rows.indexOf(pointRow), ...position } };
	};
	const anchor = capturePoint(selection.anchorNode, selection.anchorOffset);
	const focus = capturePoint(selection.focusNode, selection.focusOffset);
	const collapsed = selection.isCollapsed;
	const typingFormat = captureNativeTypingFormat(document);
	const changed = document.createRange();
	changed.selectNode(list);
	const editability = list.getAttribute("contenteditable");
	const style = list.getAttribute("style");
	let inserted = false;
	let insertionError: unknown;
	// An atomic inline boundary prevents native deletion from retaining an empty ancestor list item.
	list.contentEditable = "false";
	list.style.display = "inline-block";
	try {
		selection.removeAllRanges();
		selection.addRange(changed);
		inserted = document.execCommand("insertHTML", false, copy.outerHTML);
	} catch (error) {
		insertionError = error;
	} finally {
		if (editability === null) list.removeAttribute("contenteditable");
		else list.setAttribute("contenteditable", editability);
		if (style === null) list.removeAttribute("style");
		else list.setAttribute("style", style);
	}
	if (!inserted) {
		selection.setBaseAndExtent(anchor.range.startContainer, anchor.range.startOffset,
			focus.range.startContainer, focus.range.startOffset);
		onError(new Error("Could not change the list indentation. Your text has been kept.", { cause: insertionError }));
		return;
	}
	const nextRows = Array.from(editor.querySelectorAll<HTMLLIElement>("li"));
	if (nextRows.length !== rows.length ||
		[anchor, focus].some(point => point.position && !nextRows[point.position.row])) {
		onError(new Error("The list changed, but its native selection could not be restored."));
		return;
	}
	const restorePoint = (point: ReturnType<typeof capturePoint>) => point.position
		? restoreNativeTextPosition(nextRows[point.position.row], point.position) : point.range;
	const restoredAnchor = restorePoint(anchor);
	const restoredFocus = restorePoint(focus);
	selection.setBaseAndExtent(restoredAnchor.startContainer, restoredAnchor.startOffset,
		restoredFocus.startContainer, restoredFocus.startOffset);
	if (collapsed && !restoreNativeTypingFormat(document, typingFormat)) {
		onError(new Error("The list indentation changed, but its typing format could not be restored."));
	}
	editor.dispatchEvent(new Event("input", { bubbles: true }));
}
