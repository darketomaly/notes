import { type NoteItem } from "./model";
import { positionCanvasOverlay } from "./overlay-position";

interface CreateTextToolbarControllerOptions {
	canvas: HTMLElement;
	textToolbar: HTMLElement;
	boldAction: HTMLButtonElement;
}

const LINE_CONTAINER_TAGS = new Set(["DIV", "P", "LI"]);

export interface TextToolbarController {
	hide: () => void;
	repositionActive: () => void;
	hasActiveEditor: () => boolean;
	blurActiveEditor: () => void;
	isTargetInsideActiveEditor: (target: EventTarget | null) => boolean;
	normalizeRichEditorContent: (editor: HTMLElement) => void;
	positionToolbar: (editor: HTMLElement) => void;
	refreshBoldButtonState: () => void;
	showFor: (editor: HTMLElement, note: NoteItem) => void;
	placeCaretNearPoint: (editor: HTMLElement, clientX: number, clientY: number) => void;
	syncEditorTypingBold: (desiredBold: boolean) => void;
	handleBoldMouseDown: (event: MouseEvent) => void;
	handleBoldClick: (event: MouseEvent) => void;
	handleSelectionChange: () => void;
	handleDocumentPointerDown: (target: EventTarget | null) => void;
}

export function createTextToolbarController({
	canvas,
	textToolbar,
	boldAction,
}: CreateTextToolbarControllerOptions): TextToolbarController {
	let activeRichEditor: HTMLElement | null = null;
	let activeRichNote: NoteItem | null = null;

	const isSelectionInsideEditor = (editor: HTMLElement): boolean => {
		const selection = window.getSelection();
		if (!selection || selection.rangeCount === 0) {
			return false;
		}

		const range = selection.getRangeAt(0);
		const startNode = range.startContainer;
		const endNode = range.endContainer;
		return editor.contains(startNode) && editor.contains(endNode);
	};

	const positionToolbar = (editor: HTMLElement): void => {
		if (textToolbar.classList.contains("is-docked")) return;
		const canvasRect = canvas.getBoundingClientRect();
		const editorRect = editor.getBoundingClientRect();
		const hidden = textToolbar.hidden;
		textToolbar.hidden = false;
		positionCanvasOverlay(canvas, textToolbar, {
			x: editorRect.left - canvasRect.left + editorRect.width / 2 - textToolbar.offsetWidth / 2,
			y: editorRect.top - canvasRect.top - textToolbar.offsetHeight - 18,
		});
		textToolbar.hidden = hidden;
	};

	const refreshBoldButtonState = (): void => {
		if (!activeRichEditor || !isSelectionInsideEditor(activeRichEditor)) {
			boldAction.classList.remove("is-active");
			return;
		}
		const isBold = document.queryCommandState("bold");
		boldAction.classList.toggle("is-active", Boolean(isBold));
	};

	const hasTextSelectionInEditor = (editor: HTMLElement): boolean => {
		const selection = window.getSelection();
		if (!selection || selection.rangeCount === 0) {
			return false;
		}

		const range = selection.getRangeAt(0);
		return !range.collapsed && editor.contains(range.commonAncestorContainer);
	};

	const isCaretInsideTextNode = (editor: HTMLElement): boolean => {
		const selection = window.getSelection();
		if (!selection || selection.rangeCount === 0) {
			return false;
		}

		const range = selection.getRangeAt(0);
		if (!range.collapsed) {
			return false;
		}

		const startNode = range.startContainer;
		return (
			startNode.nodeType === Node.TEXT_NODE &&
			editor.contains(startNode) &&
			Boolean(startNode.textContent)
		);
	};

	const syncEditorTypingBold = (desiredBold: boolean): void => {
		if (!activeRichEditor) {
			return;
		}
		if (!isSelectionInsideEditor(activeRichEditor)) {
			return;
		}
		if (isCaretInsideTextNode(activeRichEditor)) {
			refreshBoldButtonState();
			return;
		}
		const current = Boolean(document.queryCommandState("bold"));
		if (current !== desiredBold) {
			document.execCommand("bold");
		}
		refreshBoldButtonState();
	};

	const hide = (): void => {
		textToolbar.hidden = true;
		activeRichEditor = null;
		activeRichNote = null;
		boldAction.classList.remove("is-active");
	};

	const showFor = (editor: HTMLElement, note: NoteItem): void => {
		activeRichEditor = editor;
		activeRichNote = note;
		textToolbar.hidden = false;
		positionToolbar(editor);
		refreshBoldButtonState();
	};

	const placeCaretNearPoint = (editor: HTMLElement, clientX: number, clientY: number): void => {
		const selection = window.getSelection();
		if (!selection) {
			return;
		}

		const caretDocument = document as Document & {
			caretRangeFromPoint?: (x: number, y: number) => Range | null;
			caretPositionFromPoint?: (
				x: number,
				y: number,
			) => { offsetNode: Node; offset: number } | null;
		};

		let range: Range | null = null;
		if (typeof caretDocument.caretRangeFromPoint === "function") {
			range = caretDocument.caretRangeFromPoint(clientX, clientY);
		} else if (typeof caretDocument.caretPositionFromPoint === "function") {
			const caretPosition = caretDocument.caretPositionFromPoint(clientX, clientY);
			if (caretPosition) {
				range = document.createRange();
				range.setStart(caretPosition.offsetNode, caretPosition.offset);
				range.collapse(true);
			}
		}

		if (range && editor.contains(range.startContainer)) {
			selection.removeAllRanges();
			selection.addRange(range);
			return;
		}

		const fallbackRange = document.createRange();
		fallbackRange.selectNodeContents(editor);
		fallbackRange.collapse(false);
		selection.removeAllRanges();
		selection.addRange(fallbackRange);
	};

	const getVisualEmptyLineCount = (root: HTMLElement): number => {
		const countNodeLines = (node: Node): number => {
			if (node.nodeType === Node.TEXT_NODE) {
				return 0;
			}
			if (!(node instanceof HTMLElement)) {
				let nonElementLines = 0;
				for (const child of Array.from(node.childNodes)) {
					nonElementLines += countNodeLines(child);
				}
				return nonElementLines;
			}
			if (node.tagName === "BR") {
				return 1;
			}

			let childLines = 0;
			for (const child of Array.from(node.childNodes)) {
				childLines += countNodeLines(child);
			}

			if (LINE_CONTAINER_TAGS.has(node.tagName)) {
				return Math.max(1, childLines);
			}

			return childLines;
		};

		let totalLines = 0;
		for (const child of Array.from(root.childNodes)) {
			totalLines += countNodeLines(child);
		}
		return totalLines;
	};

	const normalizeRichEditorContent = (editor: HTMLElement): void => {
		const text = (editor.textContent ?? "").replace(/\u200B/g, "");
		const isFocused = document.activeElement === editor;
		if (text.trim() || isFocused) {
			return;
		}

		const visualEmptyLineCount = getVisualEmptyLineCount(editor);
		if (visualEmptyLineCount <= 1) {
			editor.innerHTML = "";
		}
	};

	const handleBoldMouseDown = (event: MouseEvent): void => {
		event.preventDefault();
	};

	const handleBoldClick = (event: MouseEvent): void => {
		event.preventDefault();
		event.stopPropagation();
		if (!activeRichEditor || !activeRichNote) {
			return;
		}
		activeRichEditor.focus();
		const hasSelectedText = hasTextSelectionInEditor(activeRichEditor);
		document.execCommand("bold");
		if (!hasSelectedText) {
			activeRichNote.typingBold = Boolean(document.queryCommandState("bold"));
		}
		activeRichEditor.dispatchEvent(new Event("input", { bubbles: true }));
		refreshBoldButtonState();
	};

	const handleSelectionChange = (): void => {
		if (!activeRichEditor) {
			return;
		}
		refreshBoldButtonState();
	};

	const handleDocumentPointerDown = (target: EventTarget | null): void => {
		if (!activeRichEditor) {
			return;
		}

		const clickedInsideToolbar =
			target instanceof HTMLElement && target.closest("#text-toolbar");
		const clickedInsideEditor =
			target instanceof Node && activeRichEditor.contains(target);

		if (!clickedInsideToolbar && !clickedInsideEditor) {
			activeRichEditor.blur();
			hide();
		}
	};

	return {
		hide,
		repositionActive: () => {
			if (activeRichEditor && !textToolbar.hidden) {
				positionToolbar(activeRichEditor);
			}
		},
		hasActiveEditor: () => activeRichEditor !== null,
		blurActiveEditor: () => {
			activeRichEditor?.blur();
		},
		isTargetInsideActiveEditor: (target) =>
			target instanceof Node && Boolean(activeRichEditor?.contains(target)),
		normalizeRichEditorContent,
		positionToolbar,
		refreshBoldButtonState,
		showFor,
		placeCaretNearPoint,
		syncEditorTypingBold,
		handleBoldMouseDown,
		handleBoldClick,
		handleSelectionChange,
		handleDocumentPointerDown,
	};
}
