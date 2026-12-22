import { type NoteItem } from "./model";
import { positionCanvasOverlay } from "./overlay-position";
import { createTextColorControls } from "./text-color-controls";
import { createTextListControls } from "./text-list-controls";
import { getNoteCaretRangeFromPoint } from "./items/note-selection";

interface CreateTextToolbarControllerOptions {
	canvas: HTMLElement;
	textToolbar: HTMLElement;
	boldAction: HTMLButtonElement;
	colorAction: HTMLButtonElement;
	colorPicker: HTMLElement;
	listAction: HTMLButtonElement;
	listMenuAction: HTMLButtonElement;
	listMenu: HTMLElement;
	canFormat: () => boolean;
	getScope: () => string | null;
	finishEditing: (editor: HTMLElement) => void;
	onFormatError: (error: Error) => void;
}

const LINE_CONTAINER_TAGS = new Set(["DIV", "P", "LI"]);

export interface TextToolbarController {
	hide: () => void;
	repositionActive: () => void;
	hasActiveEditor: () => boolean;
	blurActiveEditor: () => void;
	isTargetInsideActiveEditor: (target: EventTarget | null) => boolean;
	isTargetInsideFormattingControls: (target: EventTarget | null) => boolean;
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
	dispose: () => void;
}

export function createTextToolbarController({
	canvas,
	textToolbar,
	boldAction,
	colorAction,
	colorPicker,
	listAction,
	listMenuAction,
	listMenu,
	canFormat,
	getScope,
	finishEditing,
	onFormatError,
}: CreateTextToolbarControllerOptions): TextToolbarController {
	let activeRichEditor: HTMLElement | null = null;
	let activeRichNote: NoteItem | null = null;
	const events = new AbortController();
	const colorControls = createTextColorControls({
		canvas, toolbar: textToolbar, action: colorAction, picker: colorPicker,
		getEditor: () => activeRichEditor, getScope, canFormat, onError: onFormatError,
		onOpen: () => listControls.close(true),
	});
	const listControls = createTextListControls({
		canvas, toolbar: textToolbar, action: listAction, menuAction: listMenuAction, menu: listMenu,
		getEditor: () => activeRichEditor, getScope, canFormat, onError: onFormatError,
		onActivate: () => colorControls.close(true),
	});
	const isTargetInsideFormattingControls = (target: EventTarget | null): boolean =>
		target instanceof Node && (textToolbar.contains(target) || colorControls.containsTarget(target) || listControls.containsTarget(target));
	const blurActiveEditor = (): void => {
		if (activeRichEditor) finishEditing(activeRichEditor);
	};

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
		colorControls.refresh();
		listControls.refresh();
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
		colorControls.close();
		listControls.reset();
		colorAction.style.removeProperty("--text-color-current");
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

		const range = getNoteCaretRangeFromPoint(editor, clientX, clientY);
		if (range) {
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
		if (text.trim() || isFocused || editor.querySelector("ul > li, ol > li")) {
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
		colorControls.close();
		listControls.close();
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

		const clickedInsideToolbar = isTargetInsideFormattingControls(target);
		const clickedInsideEditor =
			target instanceof Node && activeRichEditor.contains(target);

		if (!clickedInsideToolbar && !clickedInsideEditor) {
			blurActiveEditor();
			hide();
		}
	};
	document.addEventListener("focusout", event => {
		if (!isTargetInsideFormattingControls(event.target)) return;
		const next = event.relatedTarget;
		if (activeRichEditor && !(next instanceof Node && activeRichEditor.contains(next)) &&
			!isTargetInsideFormattingControls(next)) blurActiveEditor();
	}, { signal: events.signal });
	document.addEventListener("keydown", event => {
		if (event.altKey && event.key === "F10" && activeRichEditor?.contains(event.target instanceof Node ? event.target : null) &&
			canFormat() && !boldAction.disabled) {
			event.preventDefault();
			event.stopImmediatePropagation();
			boldAction.focus({ preventScroll: true });
		}
	}, { capture: true, signal: events.signal });

	return {
		hide,
		repositionActive: () => {
			if (activeRichEditor && !textToolbar.hidden) {
				positionToolbar(activeRichEditor);
				colorControls.position();
				listControls.position();
			}
		},
		hasActiveEditor: () => activeRichEditor !== null,
		blurActiveEditor,
		isTargetInsideActiveEditor: (target) =>
			target instanceof Node && Boolean(activeRichEditor?.contains(target)),
		isTargetInsideFormattingControls,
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
		dispose: () => { hide(); events.abort(); colorControls.dispose(); listControls.dispose(); },
	};
}
