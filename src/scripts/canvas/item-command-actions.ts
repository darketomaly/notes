import type { Board } from "./model";
import { moveItemsToBoard, previewBoardTransfer } from "./group-drop";

export interface ItemCommandActionsOptions {
	getBoard: () => Board;
	getBoardStack: () => readonly Board[];
	canReadBoard: (id: string) => boolean;
	canEditBoard: (id: string) => boolean;
	layoutOrganizer: (id: string) => void;
	setSelection: (ids: Set<string>) => void;
	mutate: (action: () => void) => void;
}

export function createItemCommandActions(options: ItemCommandActionsOptions) {
	const { getBoard, getBoardStack, canReadBoard, canEditBoard, layoutOrganizer, setSelection, mutate } = options;
	const requireItems = (ids: Set<string>): void => {
		const board = getBoard();
		if (!canEditBoard(board.id)) throw new Error("This board is no longer editable.");
		const items = board.items.filter(item => ids.has(item.id));
		if (!ids.size || items.length !== ids.size) throw new Error("The selected items are no longer available.");
	};
	const moveDestinations = (ids: Set<string>) => {
		const board = getBoard();
		const ancestors = getBoardStack().slice(0, -1).map(target => ({ board: target, label: `Ancestor: ${target.title}` }));
		const groups = board.items.flatMap(item => item.type === "group" ? [{ board: item.board, label: `Group: ${item.title}` }] : []);
		return [...ancestors, ...groups].filter(({ board: target }) =>
			canReadBoard(target.id) && canEditBoard(target.id) &&
			previewBoardTransfer({ sourceBoard: board, targetBoard: target, requestedItemIds: [...ids] }));
	};
	return {
		moveDestinations,
		move: (ids: Set<string>, boardId: string): void => {
			requireItems(ids);
			const target = moveDestinations(ids).find(candidate => candidate.board.id === boardId)?.board;
			if (!target) throw new Error("That move destination is no longer available or editable.");
			const source = getBoard();
			const preview = previewBoardTransfer({ sourceBoard: source, targetBoard: target, requestedItemIds: [...ids] });
			if (!preview) throw new Error("Items cannot be moved into themselves or their descendants.");
			mutate(() => {
				const transfer = moveItemsToBoard({ sourceBoard: source, targetBoard: target, requestedItemIds: [...ids], preview });
				for (const id of transfer.affectedSourceOrganizerIds) layoutOrganizer(id);
				setSelection(new Set());
			});
		},
	};
}
