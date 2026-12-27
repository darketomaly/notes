import { isInlineInputComposing } from "./inline-input";

interface NativeSelection {
	anchor: Node;
	anchorOffset: number;
	focus: Node;
	focusOffset: number;
}

interface NativeEditSelection {
	selection: NativeSelection;
	counterpart: WeakRef<Element>;
}

function captureSelection(selection: Selection): NativeSelection {
	if (!selection.anchorNode || !selection.focusNode) throw new Error("The native list selection is unavailable.");
	return {
		anchor: selection.anchorNode, anchorOffset: selection.anchorOffset,
		focus: selection.focusNode, focusOffset: selection.focusOffset,
	};
}

function replacementRoot(editor: HTMLElement, list: HTMLElement): HTMLElement {
	let root = list;
	for (let parent = root.parentElement; parent && parent !== editor; parent = root.parentElement) {
		if (!["inline", "inline-block", "contents"].includes(getComputedStyle(parent).display)) break;
		root = parent;
	}
	return root;
}

export function attachNativeListEdit(
	editor: HTMLElement,
	{ canEdit, onError }: { canEdit: () => boolean; onError: (error: Error) => void },
) {
	const document = editor.ownerDocument;
	const events = new AbortController();
	const undoSelections = new WeakMap<Element, NativeEditSelection>();
	const redoSelections = new WeakMap<Element, NativeEditSelection>();
	let present = new WeakSet<Element>();
	editor.addEventListener("input", event => {
		if (!(event instanceof InputEvent) || !["historyUndo", "historyRedo"].includes(event.inputType)) return;
		const elements = Array.from(editor.querySelectorAll("*"));
		const selections = event.inputType === "historyUndo" ? undoSelections : redoSelections;
		const restored = elements.find(element => {
			const counterpart = selections.get(element)?.counterpart.deref();
			return !present.has(element) && counterpart && present.has(counterpart) && !editor.contains(counterpart);
		});
		present = new WeakSet(elements);
		if (!restored || document.activeElement !== editor || !canEdit() || isInlineInputComposing(editor)) return;
		const point = selections.get(restored)?.selection;
		const selection = document.getSelection();
		if (!point || !selection || !editor.contains(point.anchor) || !editor.contains(point.focus)) {
			onError(new Error("The list history changed, but its native selection could not be restored."));
			return;
		}
		selection.setBaseAndExtent(point.anchor, point.anchorOffset, point.focus, point.focusOffset);
	}, { capture: true, signal: events.signal });

	const replace = (list: HTMLElement, copy: HTMLElement) => {
		const selection = document.getSelection();
		if (!selection) throw new Error("The native list selection is unavailable.");
		const before = captureSelection(selection);
		const source = replacementRoot(editor, list);
		const parent = source.parentElement;
		if (!parent) throw new Error("The list replacement boundary is unavailable.");
		let payload = copy;
		if (source !== list) {
			const context = source.cloneNode(true);
			if (!(context instanceof HTMLElement)) throw new Error("The list formatting context could not be retained.");
			payload = context;
			const index = Array.from(source.querySelectorAll("ul, ol")).indexOf(list);
			const target = payload.querySelectorAll("ul, ol")[index];
			if (!target) throw new Error("The list formatting context could not be retained.");
			target.replaceWith(copy);
		}
		const siblings = new Set(parent.children);
		const attributes = new Map<HTMLElement, { editability: string | null; style: string | null }>();
		const protect = (element: HTMLElement) => {
			attributes.set(element, {
				editability: element.getAttribute("contenteditable"), style: element.getAttribute("style"),
			});
			element.contentEditable = "false";
			element.style.display = "inline-block";
		};
		// Keep the outer list block-level; only its rows need atomic native deletion.
		for (const row of Array.from(list.children)) {
			if (row instanceof HTMLElement) protect(row);
		}
		const changed = document.createRange();
		changed.selectNode(source);
		// An interior end prevents native deletion from consuming the following blank line.
		changed.setEnd(source, source.childNodes.length);
		const suppressInput = (event: Event) => event.stopImmediatePropagation();
		editor.addEventListener("input", suppressInput, true);
		let inserted = false;
		try {
			selection.removeAllRanges();
			selection.addRange(changed);
			inserted = document.execCommand("insertHTML", false, payload.outerHTML);
		} finally {
			for (const [element, saved] of attributes) {
				if (saved.editability === null) element.removeAttribute("contenteditable");
				else element.setAttribute("contenteditable", saved.editability);
				if (saved.style === null) element.removeAttribute("style");
				else element.setAttribute("style", saved.style);
			}
			editor.removeEventListener("input", suppressInput, true);
		}
		if (!inserted) throw new Error("The native list insertion was rejected.");
		const replacement = Array.from(parent.children).find(element => !siblings.has(element));
		if (!replacement || source.isConnected) {
			onError(new Error("The list changed, but its native replacement did not retain the original boundary."));
			editor.dispatchEvent(new Event("input", { bubbles: true }));
			return null;
		}
		return { source, replacement, before };
	};

	const remember = (change: NonNullable<ReturnType<typeof replace>>) => {
		const selection = document.getSelection();
		if (!selection) throw new Error("The native list selection is unavailable.");
		undoSelections.set(change.source, { selection: change.before, counterpart: new WeakRef(change.replacement) });
		redoSelections.set(change.replacement, {
			selection: captureSelection(selection), counterpart: new WeakRef(change.source),
		});
		present = new WeakSet(editor.querySelectorAll("*"));
	};
	return { replace, remember, dispose: () => events.abort() };
}
