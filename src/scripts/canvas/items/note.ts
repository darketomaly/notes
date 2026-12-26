import { NOTE_WIDTH, type NoteItem } from "../model";
import { attachNoteVerticalScrollbar, type NoteVerticalScrollbarControls } from "./note-scrollbar";
import { attachInlineInputListener } from "./inline-input";
import { attachNoteSelection } from "./note-selection";
import { getNoteParagraphRangeFromPoint } from "./note-paragraph-selection";
import { attachNoteLists } from "./note-lists";
import { attachNoteChecklists } from "./note-checklists";
import { attachNoteIndent } from "./note-indent";

export interface NoteItemRenderDeps {
	canEditCurrentBoard: () => boolean;
	canToggleChecklist: () => boolean;
	normalizeRichEditorContent: (editor: HTMLElement) => void;
	reflowNote: (item: NoteItem) => void;
	renderConnections: () => void;
	refreshConnectionPreview: () => void;
	positionTextToolbar: (editor: HTMLElement) => void;
	refreshBoldButtonState: () => void;
	showTextToolbarFor: (editor: HTMLElement, note: NoteItem) => void;
	placeCaretNearPoint: (editor: HTMLElement, clientX: number, clientY: number) => void;
	syncEditorTypingBold: (typingBold: boolean) => void;
	clearBrowserSelection: () => void;
	hideTextToolbar: () => void;
	notifyDocumentInput: () => void;
	flushDocumentInput: () => void;
	beginDocumentEdit: (item: NoteItem) => void;
	updateDocumentEdit: (item: NoteItem) => void;
	finishDocumentEdit: (item: NoteItem) => void;
	hasDocumentEditTextChanges: () => boolean;
	undoHistory: () => boolean;
	redoHistory: () => boolean;
	isFormattingTarget: (target: EventTarget | null) => boolean;
	onEditError: (error: Error) => void;
}

const noteScrollbars = new WeakMap<HTMLElement, NoteVerticalScrollbarControls>();
const noteEditors = new WeakMap<HTMLElement, (clientX: number, clientY: number) => void>();
const noteEditFinishes = new WeakMap<HTMLElement, () => void>();
const noteSelections = new WeakMap<HTMLElement, ReturnType<typeof attachNoteSelection>>();
const noteLists = new WeakMap<HTMLElement, ReturnType<typeof attachNoteLists>>();
const noteChecklists = new WeakMap<HTMLElement, ReturnType<typeof attachNoteChecklists>>();
const noteIndents = new WeakMap<HTMLElement, ReturnType<typeof attachNoteIndent>>();

export function finishNoteEditor(editor: HTMLElement): void {
	noteEditFinishes.get(editor)?.();
}

export function editNoteItemElement(element: HTMLElement, clientX: number, clientY: number): void {
	noteEditors.get(element)?.(clientX, clientY);
}

export function disposeNoteItemElement(element: HTMLElement): void {
	noteScrollbars.get(element)?.dispose();
	noteScrollbars.delete(element);
	noteSelections.get(element)?.dispose();
	noteSelections.delete(element);
	noteLists.get(element)?.dispose();
	noteLists.delete(element);
	noteChecklists.get(element)?.dispose();
	noteChecklists.delete(element);
	noteIndents.get(element)?.dispose();
	noteIndents.delete(element);
	noteEditors.delete(element);
	const editor = element.querySelector<HTMLElement>(".note-editor");
	if (editor) noteEditFinishes.delete(editor);
}

export function createNoteItemElement(
	item: NoteItem,
	focusInput: boolean,
	deps: NoteItemRenderDeps,
): HTMLElement {
	const note = document.createElement("div");
	note.className = "note item";
	note.style.width = `${item.width ?? NOTE_WIDTH}px`;
	if (item.minHeight && item.minHeight > 46) {
		note.style.minHeight = `${item.minHeight}px`;
	}
	if (item.height != null) {
		note.style.height = `${item.height}px`;
		note.classList.add("is-height-locked");
	}

	const editor = document.createElement("div");
	editor.className = "note-editor";
	editor.setAttribute("aria-label", "Note content");
	editor.setAttribute("data-placeholder", "Write a note…");
	editor.contentEditable = "false";
	editor.innerHTML = item.htmlContent;
	noteSelections.set(note, attachNoteSelection(editor));
	const noteScrollbarControls = attachNoteVerticalScrollbar(note, editor);
	noteScrollbars.set(note, noteScrollbarControls);
	let lastInputTypingBold = item.typingBold;
	const updateContent = (): void => {
		deps.normalizeRichEditorContent(editor);
		const changed = item.htmlContent !== editor.innerHTML || lastInputTypingBold !== item.typingBold;
		item.htmlContent = editor.innerHTML;
		lastInputTypingBold = item.typingBold;
		deps.reflowNote(item);
		if (changed) {
			deps.updateDocumentEdit(item);
			deps.notifyDocumentInput();
		}
		deps.renderConnections();
		deps.refreshConnectionPreview();
		deps.positionTextToolbar(editor);
		deps.refreshBoldButtonState();
		noteScrollbarControls.refresh();
		checklistControls.refresh();
	};
	const checklistControls = attachNoteChecklists(note, editor, {
		canEdit: deps.canEditCurrentBoard,
		canToggle: deps.canToggleChecklist,
		hasPendingEdit: deps.hasDocumentEditTextChanges,
		undo: deps.undoHistory,
		redo: deps.redoHistory,
		onToggle: (row, checked) => {
			const keepEditing = note.classList.contains("is-editing") && editor.ownerDocument.activeElement === editor;
			// Checkpoint text history without blurring the native editor.
			if (keepEditing) deps.finishDocumentEdit(item);
			else {
				editor.blur();
				finish();
			}
			if (!deps.canToggleChecklist() || !editor.contains(row)) return;
			deps.beginDocumentEdit(item);
			if (checked) row.dataset.noteChecked = "true";
			else row.removeAttribute("data-note-checked");
			updateContent();
			deps.finishDocumentEdit(item);
			if (keepEditing) deps.beginDocumentEdit(item);
			deps.flushDocumentInput();
		},
	});
	noteChecklists.set(note, checklistControls);
	const inputControls = attachInlineInputListener(editor, {
		canEdit: () => deps.canEditCurrentBoard() && note.classList.contains("is-editing") && editor.contentEditable === "true",
		onInput: updateContent,
	});
	noteLists.set(note, attachNoteLists(editor, {
		canEdit: () => deps.canEditCurrentBoard() && note.classList.contains("is-editing") && editor.contentEditable === "true",
		onError: deps.onEditError,
	}));
	noteIndents.set(note, attachNoteIndent(editor, {
		canEdit: () => deps.canEditCurrentBoard() && note.classList.contains("is-editing") && editor.contentEditable === "true",
		onError: deps.onEditError,
	}));

	const edit = (clientX: number, clientY: number): void => {
		if (note.classList.contains("is-editing")) {
			return;
		}
		if (!deps.canEditCurrentBoard()) {
			return;
		}

		note.classList.add("is-editing");
		lastInputTypingBold = item.typingBold;
		editor.contentEditable = "true";
		editor.focus();
		deps.beginDocumentEdit(item);
		deps.showTextToolbarFor(editor, item);
		deps.placeCaretNearPoint(editor, clientX, clientY);
		deps.syncEditorTypingBold(item.typingBold);
	};
	noteEditors.set(note, edit);
	note.addEventListener("dblclick", (event) => {
		if (note.classList.contains("is-editing") || !deps.canEditCurrentBoard()) return;
		event.preventDefault();
		event.stopPropagation();
		edit(event.clientX, event.clientY);
	});

	const finish = (): void => {
		if (!note.classList.contains("is-editing") || editor.contentEditable !== "true") return;
		checklistControls.resetHistoryCheckpoint();
		deps.normalizeRichEditorContent(editor);
		editor.contentEditable = "false";
		note.classList.remove("is-editing");
		if (deps.canEditCurrentBoard() &&
			(item.htmlContent !== editor.innerHTML || lastInputTypingBold !== item.typingBold)) {
			item.htmlContent = editor.innerHTML;
			lastInputTypingBold = item.typingBold;
			deps.updateDocumentEdit(item);
			deps.notifyDocumentInput();
		}
		deps.reflowNote(item);
		deps.finishDocumentEdit(item);
		deps.clearBrowserSelection();
		deps.hideTextToolbar();
		deps.renderConnections();
		deps.refreshConnectionPreview();
		noteScrollbarControls.refresh();
		deps.flushDocumentInput();
	};
	noteEditFinishes.set(editor, finish);
	editor.addEventListener("blur", event => {
		if (!deps.isFormattingTarget(event.relatedTarget)) finish();
	});

	editor.addEventListener("keydown", (event) => {
		if (event.key === "Escape" && !event.isComposing && !inputControls.isComposing()) {
			editor.blur();
		}
	});

	editor.addEventListener("keyup", () => {
		deps.refreshBoldButtonState();
		deps.positionTextToolbar(editor);
	});

	editor.addEventListener("mouseup", () => {
		deps.refreshBoldButtonState();
		deps.positionTextToolbar(editor);
	});

	editor.addEventListener("click", (event) => {
		if (!note.classList.contains("is-editing") || event.detail !== 3 || event.button !== 0 ||
			event.shiftKey || event.ctrlKey || event.metaKey || event.altKey ||
			(event instanceof PointerEvent && event.pointerType !== "mouse") || inputControls.isComposing()) {
			return;
		}

		const selection = window.getSelection();
		if (!selection) {
			return;
		}

		const range = getNoteParagraphRangeFromPoint(editor, event.clientX, event.clientY);
		if (!range) return;
		event.preventDefault();
		selection.removeAllRanges();
		selection.addRange(range);
		deps.refreshBoldButtonState();
	});

	const resizeHandle = document.createElement("div");
	resizeHandle.className = "item-resize-handle subtle-resize-handle contextual-resize-handle";
	resizeHandle.setAttribute("aria-hidden", "true");

	note.appendChild(editor);
	note.appendChild(resizeHandle);

	if (focusInput) {
		queueMicrotask(() => {
			if (!deps.canEditCurrentBoard()) {
				return;
			}
			note.classList.add("is-editing");
			editor.contentEditable = "true";
			editor.focus();
			deps.beginDocumentEdit(item);
			deps.showTextToolbarFor(editor, item);
			deps.syncEditorTypingBold(item.typingBold);
			noteScrollbarControls.refresh();
		});
	}

	return note;
}
