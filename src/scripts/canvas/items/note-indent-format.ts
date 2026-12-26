const INDENT_SELECTOR = "[data-note-indent]";
const ROOT_ATTRIBUTE = "data-note-indent-root";
const PARAGRAPH_CLASS = "note-paragraph";
const LEVEL_PROPERTY = "--note-indent-level";

function moveBoundaryBreaks(fragment: DocumentFragment, start: boolean): void {
	const breaks = fragment.ownerDocument.createDocumentFragment();
	const removeEmpty = (node: Node | null): void => {
		while (node && node !== fragment && !node.hasChildNodes()) {
			const parent = node.parentNode;
			parent?.removeChild(node);
			node = parent;
		}
	};
	for (;;) {
		let node = start ? fragment.firstChild : fragment.lastChild;
		while (node?.hasChildNodes()) node = start ? node.firstChild : node.lastChild;
		if (!node) break;
		const parent = node.parentNode;
		let separator: Node;
		if (node.nodeName === "BR") {
			separator = node;
			parent?.removeChild(node);
		} else if (node.nodeType === Node.TEXT_NODE) {
			const text = node.textContent ?? "";
			const boundary = text.match(start ? /^(?:\r\n|[\r\n])+/ : /(?:\r\n|[\r\n])+$/)?.[0];
			if (!boundary) break;
			separator = fragment.ownerDocument.createTextNode(boundary);
			node.textContent = start ? text.slice(boundary.length) : text.slice(0, -boundary.length);
			if (!node.textContent) parent?.removeChild(node);
		} else if (node instanceof Element && node.matches(`${INDENT_SELECTOR}, .${PARAGRAPH_CLASS}`)) {
			parent?.removeChild(node);
			removeEmpty(parent);
			continue;
		} else break;
		removeEmpty(parent);
		if (start) breaks.append(separator);
		else breaks.prepend(separator);
	}
	if (start) fragment.prepend(breaks);
	else fragment.append(breaks);
}

function indentLevel(element: Element): number {
	const value = element instanceof HTMLElement ? element.style.getPropertyValue(LEVEL_PROPERTY) : "";
	const level = value ? Number(value) : 1;
	if (!Number.isSafeInteger(level) || level < 1) throw new Error("The paragraph has an invalid indentation level.");
	return level;
}

export function getNoteIndentLevel(paragraph: Range): number {
	const depth = (node: Node): { level: number; absolute: boolean } => {
		const children = Array.from(node.childNodes, depth);
		const level = Math.max(0, ...children.map(child => child.level));
		// Native empty-paragraph insertion can retain old wrappers outside the authoritative level.
		if (children.some(child => child.absolute)) return { level, absolute: true };
		const own = node instanceof Element && node.matches(INDENT_SELECTOR) ? indentLevel(node) : 0;
		return { level: own + level, absolute: node instanceof Element && node.hasAttribute(ROOT_ATTRIBUTE) };
	};
	const result = depth(paragraph.cloneContents());
	for (let node: Node | null = paragraph.commonAncestorContainer; node && !result.absolute; node = node.parentNode) {
		if (node instanceof Element && node.matches(INDENT_SELECTOR)) result.level += indentLevel(node);
		if (node instanceof Element && node.hasAttribute(ROOT_ATTRIBUTE)) result.absolute = true;
	}
	return result.level;
}

export function applyNoteIndent(
	editor: HTMLElement,
	paragraph: Range,
	level: number,
	onError: (error: Error) => void,
): void {
	const document = editor.ownerDocument;
	const selection = document.getSelection();
	if (!selection?.anchorNode || !selection.focusNode) return;
	const selectionParagraph = paragraph.cloneRange();
	const roots = new Set<Element>();
	for (const boundary of [paragraph.startContainer, paragraph.endContainer]) {
		for (let node: Node | null = boundary; node && node !== editor; node = node.parentNode) {
			if (node instanceof Element && node.matches(INDENT_SELECTOR)) roots.add(node);
		}
	}
	paragraph = paragraph.cloneRange();
	// A lone BR inside an empty wrapper is its native caret placeholder, not another paragraph.
	if (!paragraph.toString()) {
		const empty = Array.from(roots).reverse().find(root => !root.textContent && root.querySelectorAll("br").length === 1 &&
			!root.querySelector("img, svg, hr, input, video, audio"));
		if (empty) paragraph.selectNodeContents(empty);
	}
	const changed = paragraph.cloneRange();
	for (const root of roots) {
		const bounds = document.createRange();
		bounds.selectNode(root);
		if (bounds.compareBoundaryPoints(Range.START_TO_START, changed) < 0) {
			changed.setStart(bounds.startContainer, bounds.startOffset);
		}
		if (bounds.compareBoundaryPoints(Range.END_TO_END, changed) > 0) {
			changed.setEnd(bounds.endContainer, bounds.endOffset);
		}
	}
	const before = changed.cloneRange();
	before.setEnd(paragraph.startContainer, paragraph.startOffset);
	const after = changed.cloneRange();
	after.setStart(paragraph.endContainer, paragraph.endOffset);
	const prefix = before.cloneContents();
	const suffix = after.cloneContents();
	if (roots.size) {
		moveBoundaryBreaks(prefix, false);
		moveBoundaryBreaks(suffix, true);
	}
	const content = paragraph.cloneContents();
	for (const element of Array.from(content.querySelectorAll(`${INDENT_SELECTOR}, [${ROOT_ATTRIBUTE}], .${PARAGRAPH_CLASS}`))) {
		element.replaceWith(...Array.from(element.childNodes));
	}
	const wrapper = document.createElement("span");
	wrapper.className = PARAGRAPH_CLASS;
	wrapper.setAttribute(ROOT_ATTRIBUTE, "");
	if (level > 0) {
		wrapper.setAttribute("data-note-indent", "");
		wrapper.style.setProperty(LEVEL_PROPERTY, String(level));
	}
	wrapper.append(content);
	if (!wrapper.hasChildNodes()) wrapper.append(document.createElement("br"));
	const prefixParagraphs = Array.from(prefix.querySelectorAll(`.${PARAGRAPH_CLASS}`))
		.filter(element => !element.querySelector(`.${PARAGRAPH_CLASS}`)).length;
	const html = document.createElement("div");
	html.append(prefix, wrapper, suffix);

	const capturePoint = (node: Node, offset: number) => {
		const range = document.createRange();
		range.setStart(node, offset);
		range.collapse(true);
		if (changed.comparePoint(node, offset) !== 0) return { range, position: null };
		const original = selectionParagraph.comparePoint(node, offset) === 0;
		const local = original || paragraph.comparePoint(node, offset) === 0;
		const prefix = local ? (original ? selectionParagraph : paragraph).cloneRange() : document.createRange();
		if (!local) prefix.setStart(editor, 0);
		prefix.setEnd(node, offset);
		return { range, position: { local, offset: prefix.toString().length, next: node.nodeType === Node.TEXT_NODE && offset === 0 } };
	};
	const anchor = capturePoint(selection.anchorNode, selection.anchorOffset);
	const focus = capturePoint(selection.focusNode, selection.focusOffset);
	const collapsed = selection.isCollapsed;
	const bold = document.queryCommandState("bold");
	const color = document.queryCommandValue("foreColor");
	const previous = new Set(editor.querySelectorAll(`.${PARAGRAPH_CLASS}`));
	selection.removeAllRanges();
	selection.addRange(changed);

	// One native insertion retains undo, including legacy nested wrappers and shared soft-break paragraphs.
	if (!document.execCommand("insertHTML", false, html.innerHTML)) {
		selection.setBaseAndExtent(anchor.range.startContainer, anchor.range.startOffset,
			focus.range.startContainer, focus.range.startOffset);
		onError(new Error("Could not change the paragraph indentation. Your text has been kept."));
		return;
	}
	const inserted = Array.from(editor.querySelectorAll(`.${PARAGRAPH_CLASS}`))
		.filter(element => !previous.has(element) && !element.querySelector(`.${PARAGRAPH_CLASS}`))[prefixParagraphs];
	if (!inserted) {
		onError(new Error("Could not restore the selection after changing the paragraph indentation."));
		return;
	}
	const restorePoint = ({ range, position }: ReturnType<typeof capturePoint>): Range => {
		if (!position) return range;
		let offset = position.offset;
		const root = position.local ? inserted : editor;
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		let last: Node | null = null;
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const length = node.textContent?.length ?? 0;
			last = node;
			if (offset < length || (offset === length && !position.next)) {
				range.setStart(node, offset);
				range.collapse(true);
				return range;
			}
			offset -= length;
		}
		range.setStart(last ?? root, last?.textContent?.length ?? 0);
		range.collapse(true);
		return range;
	};
	const restoredAnchor = restorePoint(anchor);
	const restoredFocus = restorePoint(focus);
	selection.setBaseAndExtent(restoredAnchor.startContainer, restoredAnchor.startOffset,
		restoredFocus.startContainer, restoredFocus.startOffset);
	if (collapsed &&
		((document.queryCommandState("bold") !== bold && !document.execCommand("bold")) ||
			(document.queryCommandValue("foreColor") !== color && !document.execCommand("foreColor", false, color)))) {
		onError(new Error("The indentation changed, but the paragraph's typing format could not be restored."));
	}
	editor.dispatchEvent(new Event("input", { bubbles: true }));
}

