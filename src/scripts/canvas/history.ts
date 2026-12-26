import { createCanvasDocumentSnapshot } from "./document";
import { type Board, type CanvasItem, type ImageItem, type NoteItem } from "./model";

export type CanvasNoteHistoryContent = Pick<NoteItem, "htmlContent" | "typingBold"> & {
	displacedItemYs?: ReadonlyMap<string, number>;
};

export type CanvasTitleHistoryContent = Pick<NoteItem, "title"> & {
	displacedItemYs?: ReadonlyMap<string, number>;
};

export interface CanvasHistoryLiveState {
	rootBoard: Board;
	boardPathIds: string[];
	selectedItemIds: Iterable<string>;
}

export interface CanvasHistorySnapshot {
	rootBoard: Board;
	boardPathIds: string[];
	selectedItemIds: string[];
}

interface CanvasHistoryEntry {
	before: CanvasHistorySnapshot;
	after: CanvasHistorySnapshot;
}

interface CreateCanvasHistoryControllerOptions {
	getLiveState: () => CanvasHistoryLiveState;
	maxEntries?: number;
}

export interface CanvasHistoryController {
	beginTransaction: () => number;
	commitTransaction: (token: number) => boolean;
	abortTransaction: (token: number) => void;
	recordNoteEdit: (boardId: string, noteId: string, before: CanvasNoteHistoryContent) => boolean;
	recordTitleEdit: (boardId: string, itemId: string, before: CanvasTitleHistoryContent) => boolean;
	undo: () => CanvasHistorySnapshot | null;
	redo: () => CanvasHistorySnapshot | null;
	canUndo: () => boolean;
	canRedo: () => boolean;
	clear: () => void;
}

const DEFAULT_MAX_HISTORY_ENTRIES = 200;

export function resolveBoardPathByIds(rootBoard: Board, boardPathIds: string[]): Board[] {
	const path: Board[] = [rootBoard];
	const pathIds = boardPathIds[0] === rootBoard.id ? boardPathIds.slice(1) : boardPathIds;
	let currentBoard = rootBoard;

	for (const boardId of pathIds) {
		const childGroup = currentBoard.items.find(
			(candidate): candidate is Extract<CanvasItem, { type: "group" }> =>
				candidate.type === "group" && candidate.board.id === boardId,
		);
		if (!childGroup) {
			break;
		}
		currentBoard = childGroup.board;
		path.push(currentBoard);
	}

	return path;
}

export function resolveBoardPathById(rootBoard: Board, boardId: string): Board[] | null {
	if (rootBoard.id === boardId) {
		return [rootBoard];
	}
	for (const item of rootBoard.items) {
		if (item.type !== "group") {
			continue;
		}
		const childPath = resolveBoardPathById(item.board, boardId);
		if (childPath) {
			return [rootBoard, ...childPath];
		}
	}
	return null;
}

export function createCanvasHistoryController({
	getLiveState,
	maxEntries = DEFAULT_MAX_HISTORY_ENTRIES,
}: CreateCanvasHistoryControllerOptions): CanvasHistoryController {
	const undoStack: CanvasHistoryEntry[] = [];
	const redoStack: CanvasHistoryEntry[] = [];
	const pendingTransactions = new Map<number, CanvasHistorySnapshot>();
	let nextToken = 1;
	const pushEntry = (before: CanvasHistorySnapshot, after: CanvasHistorySnapshot): void => {
		undoStack.push({ before, after });
		trimToMaxEntries(undoStack, maxEntries);
		redoStack.length = 0;
	};

	const beginTransaction = (): number => {
		const token = nextToken;
		nextToken += 1;
		pendingTransactions.set(token, snapshotFromLiveState(getLiveState()));
		return token;
	};

	const commitTransaction = (token: number): boolean => {
		const before = pendingTransactions.get(token);
		if (!before) {
			return false;
		}
		pendingTransactions.delete(token);

		const after = snapshotFromLiveState(getLiveState());
		if (areSnapshotsEqual(before, after)) {
			return false;
		}

		pushEntry(before, after);
		return true;
	};

	const recordItemEdit = (boardId: string, itemId: string, content: CanvasNoteHistoryContent | CanvasTitleHistoryContent): boolean => {
		const live = getLiveState();
		const path = resolveBoardPathById(live.rootBoard, boardId);
		const board = path?.[path.length - 1];
		const matchesItem = (item: CanvasItem): item is NoteItem | ImageItem => item.id === itemId &&
			(item.type === "note" || (!("htmlContent" in content) && item.type === "image"));
		const item = board?.items.find(matchesItem);
		const moved = board?.items.some(item => content.displacedItemYs?.has(item.id) &&
			content.displacedItemYs.get(item.id) !== item.y);
		if (!item) return false;
		const changed = "htmlContent" in content
			? item.type === "note" && (item.htmlContent !== content.htmlContent || item.typingBold !== content.typingBold)
			: item.title !== content.title;
		if (!moved && !changed) return false;
		const after = snapshotFromLiveState(live);
		const before = cloneSnapshot(after);
		const previousPath = resolveBoardPathById(before.rootBoard, boardId);
		const previousBoard = previousPath?.[previousPath.length - 1];
		const previousItem = previousBoard?.items.find(matchesItem);
		if (!previousBoard || !previousItem) throw new Error("The edited item is missing from its normalized history snapshot.");
		if ("htmlContent" in content) {
			if (previousItem.type !== "note") throw new Error("The edited note changed type in its history snapshot.");
			previousItem.htmlContent = content.htmlContent;
			previousItem.typingBold = content.typingBold;
		} else {
			previousItem.title = content.title;
		}
		for (const item of previousBoard.items) {
			const y = content.displacedItemYs?.get(item.id);
			if (y !== undefined) item.y = y;
		}
		pushEntry(before, after);
		return true;
	};

	const abortTransaction = (token: number): void => {
		pendingTransactions.delete(token);
	};

	const undo = (): CanvasHistorySnapshot | null => {
		const entry = undoStack.pop();
		if (!entry) {
			return null;
		}
		redoStack.push(entry);
		trimToMaxEntries(redoStack, maxEntries);
		return cloneSnapshot(entry.before);
	};

	const redo = (): CanvasHistorySnapshot | null => {
		const entry = redoStack.pop();
		if (!entry) {
			return null;
		}
		undoStack.push(entry);
		trimToMaxEntries(undoStack, maxEntries);
		return cloneSnapshot(entry.after);
	};

	return {
		beginTransaction,
		commitTransaction,
		abortTransaction,
		recordNoteEdit: recordItemEdit,
		recordTitleEdit: recordItemEdit,
		undo,
		redo,
		canUndo: () => undoStack.length > 0,
		canRedo: () => redoStack.length > 0,
		clear: () => {
			undoStack.length = 0;
			redoStack.length = 0;
			pendingTransactions.clear();
		},
	};
}

function trimToMaxEntries(entries: CanvasHistoryEntry[], maxEntries: number): void {
	if (maxEntries <= 0) {
		entries.length = 0;
		return;
	}
	if (entries.length <= maxEntries) {
		return;
	}
	entries.splice(0, entries.length - maxEntries);
}

function snapshotFromLiveState(state: CanvasHistoryLiveState): CanvasHistorySnapshot {
	const snapshot = createCanvasDocumentSnapshot({
		rootBoard: state.rootBoard,
		boardPathIds: state.boardPathIds,
		selectedItemIds: state.selectedItemIds,
	});

	return {
		rootBoard: snapshot.rootBoard,
		boardPathIds: snapshot.boardPathIds,
		selectedItemIds: snapshot.selectedItemIds,
	};
}

function cloneSnapshot(snapshot: CanvasHistorySnapshot): CanvasHistorySnapshot {
	const normalizedSnapshot = createCanvasDocumentSnapshot({
		rootBoard: snapshot.rootBoard,
		boardPathIds: snapshot.boardPathIds,
		selectedItemIds: snapshot.selectedItemIds,
	});

	return {
		rootBoard: normalizedSnapshot.rootBoard,
		boardPathIds: normalizedSnapshot.boardPathIds,
		selectedItemIds: normalizedSnapshot.selectedItemIds,
	};
}

function areSnapshotsEqual(left: CanvasHistorySnapshot, right: CanvasHistorySnapshot): boolean {
	return serializeSnapshot(left) === serializeSnapshot(right);
}

function serializeSnapshot(snapshot: CanvasHistorySnapshot): string {
	return JSON.stringify(snapshot.rootBoard);
}
