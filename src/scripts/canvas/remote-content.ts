import { editorContentChanged } from "./content-reconcile";
import type { CanvasDocument } from "./document";
import { resolveBoardPathById } from "./history";
import type { Board, CanvasItem } from "./model";
import type { CanvasStateController } from "./state";

interface CanvasRemoteContentOptions {
	state: Pick<CanvasStateController, "currentBoard" | "getBoardStack" | "navigateToPathIndex">;
	selectedItemIds: Set<string>;
	getActiveEditorItem: () => CanvasItem | undefined;
	canReadDocument: () => boolean;
	shouldDeferContent: () => boolean;
	hasActiveEditor: () => boolean;
	finishEditing: () => void;
	onEditorRemoved: () => void;
}

export function createCanvasRemoteContentController({
	state, selectedItemIds, getActiveEditorItem, canReadDocument,
	shouldDeferContent, hasActiveEditor, finishEditing, onEditorRemoved,
}: CanvasRemoteContentOptions) {
	let removingEditor = false;
	const knownItems = new Map<string, Set<string>>();
	return {
		isRemovingEditor: () => removingEditor,
		reset: () => knownItems.clear(),
		rememberBoardContent: (root: Board): void => {
			knownItems.clear();
			const remember = (board: Board): void => {
				knownItems.set(board.id, new Set(board.items.map(item => item.id)));
				for (const item of board.items) if (item.type === "group") remember(item.board);
			};
			remember(root);
		},
		shouldDeferApply: (document?: CanvasDocument): boolean => {
			if (!canReadDocument() || shouldDeferContent()) return true;
			if (!hasActiveEditor()) return false;
			const item = getActiveEditorItem();
			if (!document || !item) return true;
			const board = resolveBoardPathById(document.rootBoard, state.currentBoard().id)?.at(-1);
			return editorContentChanged(item, board?.items.find(candidate => candidate.id === item.id));
		},
		observeRemoval: (snapshot: CanvasDocument): void => {
			const item = getActiveEditorItem();
			if (!item || !canReadDocument()) return;
			const board = state.currentBoard();
			if (!knownItems.get(board.id)?.has(item.id)) return;
			const incomingBoard = resolveBoardPathById(snapshot.rootBoard, board.id)?.at(-1);
			if (incomingBoard?.items.some(candidate => candidate.id === item.id && candidate.type === item.type)) return;
			removingEditor = true;
			try {
				finishEditing();
				board.items = board.items.filter(candidate => candidate.id !== item.id);
				board.connections = board.connections.filter(connection =>
					connection.fromItemId !== item.id && connection.toItemId !== item.id);
				selectedItemIds.delete(item.id);
				if (!incomingBoard) {
					const path = state.getBoardStack();
					for (let index = 0; index < path.length - 1; index++) {
						if (resolveBoardPathById(snapshot.rootBoard, path[index + 1].id)) continue;
						path[index].items = path[index].items.filter(candidate =>
							candidate.type !== "group" || candidate.board.id !== path[index + 1].id);
					}
					for (let index = path.length - 2; index >= 0; index--) {
						if (!resolveBoardPathById(snapshot.rootBoard, path[index].id)) continue;
						state.navigateToPathIndex(index);
						break;
					}
				}
				onEditorRemoved();
			} finally {
				removingEditor = false;
			}
		},
	};
}
