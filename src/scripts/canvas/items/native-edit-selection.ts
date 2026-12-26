export interface NativeTextPosition {
	offset: number;
	next: boolean;
}

export function captureNativeTextPosition(range: Range, node: Node, offset: number): NativeTextPosition {
	const prefix = range.cloneRange();
	prefix.setEnd(node, offset);
	return { offset: prefix.toString().length, next: node.nodeType === Node.TEXT_NODE && offset === 0 };
}

export function restoreNativeTextPosition(root: Element, position: NativeTextPosition): Range {
	const document = root.ownerDocument;
	const range = document.createRange();
	let offset = position.offset;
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
}

export function captureNativeTypingFormat(document: Document) {
	return { bold: document.queryCommandState("bold"), color: document.queryCommandValue("foreColor") };
}

export function restoreNativeTypingFormat(
	document: Document,
	format: ReturnType<typeof captureNativeTypingFormat>,
): boolean {
	return (document.queryCommandState("bold") === format.bold || document.execCommand("bold")) &&
		(document.queryCommandValue("foreColor") === format.color || document.execCommand("foreColor", false, format.color));
}
