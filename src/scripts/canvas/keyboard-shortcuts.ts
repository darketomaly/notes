import hotkeys from "hotkeys-js";

export interface EditableRenameTarget {
	type: "group" | "organizer";
	id: string;
}

interface SetupKeyboardShortcutsOptions {
	hasActiveEditor: () => boolean;
	blurActiveEditor: () => void;
	isActiveEditableTarget: (target: EventTarget | null) => boolean;
	isCanvasChromeTarget: (target: EventTarget | null) => boolean;
	cycleTheme: () => void;
	clearTransientUI: () => void;
	getEditableRenameTarget: () => EditableRenameTarget | null;
	hasSelection: () => boolean;
	duplicateSelection: () => boolean;
	deleteSelection: () => boolean;
	copySelection: () => boolean;
	pasteSelection: () => boolean;
	undo: () => boolean;
	redo: () => boolean;
	renderBoard: () => void;
	startGroupEditingById: (groupId: string) => void;
	startOrganizerEditingById: (organizerId: string) => void;
}

export function setupKeyboardShortcuts({
	hasActiveEditor,
	blurActiveEditor,
	isActiveEditableTarget,
	isCanvasChromeTarget,
	cycleTheme,
	clearTransientUI,
	getEditableRenameTarget,
	hasSelection,
	duplicateSelection,
	deleteSelection,
	copySelection,
	pasteSelection,
	undo,
	redo,
	renderBoard,
	startGroupEditingById,
	startOrganizerEditingById,
}: SetupKeyboardShortcutsOptions): void {
	hotkeys.filter = () => true;

	hotkeys("space", { element: document }, event => {
		const target = event.target;
		if (event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
			event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
			hasActiveEditor() || isActiveEditableTarget(target) || isCanvasChromeTarget(target) ||
			(target instanceof Element && target.closest(
				"button, a[href], input, textarea, select, summary, [role='button'], [role='checkbox'], [role='switch'], [role='slider'], [role='combobox'], [role='listbox']",
			))) return;
		event.preventDefault();
		if (!event.repeat) cycleTheme();
	});

	hotkeys("esc", { element: document }, (event) => {
		event.preventDefault();
		if (hasActiveEditor()) {
			blurActiveEditor();
		}
		clearTransientUI();
	});

	hotkeys("f2", { element: document }, (event) => {
		if (hasActiveEditor() || isActiveEditableTarget(event.target)) {
			return;
		}

		const renameTarget = getEditableRenameTarget();
		if (!renameTarget) {
			return;
		}

		event.preventDefault();
		if (renameTarget.type === "group") {
			startGroupEditingById(renameTarget.id);
			return;
		}

		startOrganizerEditingById(renameTarget.id);
	});

	hotkeys("ctrl+d,command+d", { element: document }, (event) => {
		event.preventDefault();
		if (hasActiveEditor() || isActiveEditableTarget(event.target) || !hasSelection()) {
			return;
		}
		if (duplicateSelection()) {
			renderBoard();
		}
	});

	hotkeys("del", { element: document }, (event) => {
		if (hasActiveEditor() || isActiveEditableTarget(event.target) || !hasSelection()) {
			return;
		}

		event.preventDefault();
		if (deleteSelection()) {
			renderBoard();
		}
	});

	hotkeys("ctrl+c,command+c", { element: document }, (event) => {
		if (hasActiveEditor() || isActiveEditableTarget(event.target) || !hasSelection()) {
			return;
		}

		event.preventDefault();
		copySelection();
	});

	hotkeys("ctrl+v,command+v", { element: document }, (event) => {
		if (hasActiveEditor() || isActiveEditableTarget(event.target)) {
			return;
		}

		event.preventDefault();
		if (pasteSelection()) {
			renderBoard();
		}
	});

	hotkeys("ctrl+z,command+z", { element: document }, (event) => {
		if (hasActiveEditor() || isActiveEditableTarget(event.target)) {
			return;
		}
		event.preventDefault();
		undo();
	});

	hotkeys("ctrl+shift+z,command+shift+z,ctrl+y", { element: document }, (event) => {
		if (hasActiveEditor() || isActiveEditableTarget(event.target)) {
			return;
		}
		event.preventDefault();
		redo();
	});
}
