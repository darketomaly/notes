import type { CanvasContextMenuController, ContextMenuState } from "./context-menu";
import type { Board, CanvasItem, ImageItem, NoteItem } from "./model";
import { attachItemTitle, editItemTitleElement, refreshItemTitle, type ItemTitleDeps } from "./items/item-title";

interface ItemTitleControlsOptions extends ItemTitleDeps {
	canvas: HTMLElement;
	getBoard: () => Board;
	getElement: (id: string) => HTMLElement | undefined;
	contextMenu: CanvasContextMenuController;
	exitSelection: () => void;
	beginHistory: () => number;
	commitHistory: (token: number) => void;
	refreshItemLayout: (item: CanvasItem) => boolean;
	beginItemEdit: (item: NoteItem | ImageItem) => void;
	finishItemEdit: (item: NoteItem | ImageItem) => void;
}

export function createItemTitleControls(options: ItemTitleControlsOptions) {
	const editAction = options.canvas.querySelector<HTMLButtonElement>("[data-item-title-action='edit']");
	const deleteAction = options.canvas.querySelector<HTMLButtonElement>("[data-item-title-action='delete']");
	if (!editAction || !deleteAction) throw new Error("Missing item title actions.");
	const target = (state: ContextMenuState | null) => {
		const id = state?.type === "note" ? state.noteId : state?.type === "image" ? state.imageId : null;
		const item = options.getBoard().items.find(candidate => candidate.id === id);
		return item?.type === "note" || item?.type === "image" ? item : null;
	};
	editAction.addEventListener("click", () => {
		const item = target(options.contextMenu.getState());
		options.contextMenu.close();
		if (!item || !options.canEditCurrentBoard()) return;
		options.exitSelection();
		const element = options.getElement(item.id);
		if (element) editItemTitleElement(element);
	});
	deleteAction.addEventListener("click", () => {
		const item = target(options.contextMenu.getState());
		options.contextMenu.close();
		if (!item?.title || !options.canEditCurrentBoard()) return;
		const token = options.beginHistory();
		delete item.title;
		const element = options.getElement(item.id);
		if (element) refreshItemTitle(element);
		options.refreshItemLayout(item);
		options.commitHistory(token);
		options.flushDocumentInput();
	});
	return {
		refreshMenu: (state: ContextMenuState): void => {
			const item = target(state);
			const visible = Boolean(item && options.canEditCurrentBoard());
			editAction.hidden = !visible;
			editAction.textContent = item?.title?.trim() ? "Edit title" : "Add title";
			deleteAction.hidden = !visible || !item?.title?.trim();
		},
		attach: (item: CanvasItem, element: HTMLElement): void => {
			if (item.type !== "note" && item.type !== "image") return;
			attachItemTitle(element, item, {
				...options,
				canEditCurrentBoard: () => options.canEditCurrentBoard() &&
					options.getBoard().items.includes(item) && options.getElement(item.id) === element,
				refreshLayout: () => options.refreshItemLayout(item),
				beginEdit: () => options.beginItemEdit(item),
				finishEdit: () => options.finishItemEdit(item),
			});
		},
	};
}
