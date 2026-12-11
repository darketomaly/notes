import {
	createCanvasDocumentSnapshot,
	serializeCanvasDocument,
} from "./document";
import { type Board, type CanvasItem } from "./model";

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

		undoStack.push({ before, after });
		trimToMaxEntries(undoStack, maxEntries);
		redoStack.length = 0;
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
	return serializeCanvasDocument(
		createCanvasDocumentSnapshot({
			rootBoard: snapshot.rootBoard,
			boardPathIds: [snapshot.rootBoard.id],
		}),
	);
}
