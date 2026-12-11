import {
	createDefaultCanvasDocumentMetadata,
	createCanvasDocumentSnapshot,
	normalizeCanvasDocument,
	normalizeCanvasDocumentMetadata,
	type CanvasDocumentCamera,
	type CanvasDocumentMetadata,
	type CanvasDocumentV1,
} from "./document";
import {
	createCanvasHistoryController,
	resolveBoardPathByIds,
	type CanvasHistorySnapshot,
} from "./history";
import { createBoard, type Board } from "./model";

export type CanvasStateChangeReason =
	| "transaction-commit"
	| "history-undo"
	| "history-redo"
	| "document-apply"
	| "navigation"
	| "document-mutation";

export interface CanvasStateChange {
	reason: CanvasStateChangeReason;
	revision: number;
	document: CanvasDocumentV1;
}

export interface CanvasStateMutationMarker {
	revision: number;
	updatedAt: string;
}

interface CreateCanvasStateControllerOptions {
	selectedItemIds: Set<string>;
	initialRootBoard?: Board;
	initialDocumentMetadata?: CanvasDocumentMetadata;
	getCameraState?: () => CanvasDocumentCamera | undefined;
	setCameraState?: (camera: CanvasDocumentCamera) => void;
	onDidChange?: (change: CanvasStateChange) => void;
}

export interface CanvasStateController {
	getRevision: () => number;
	getDocumentMetadata: () => CanvasDocumentMetadata;
	getBoardStack: () => readonly Board[];
	findBoardInPath: (boardId: string) => Board | undefined;
	currentBoard: () => Board;
	navigateToPathIndex: (index: number) => boolean;
	openChildBoard: (board: Board) => void;
	beginHistoryTransaction: () => number;
	commitHistoryTransaction: (token: number | null) => boolean;
	cancelHistoryTransaction: (token: number | null) => void;
	undoHistory: () => boolean;
	redoHistory: () => boolean;
	clearHistory: () => void;
	createDocumentSnapshot: () => CanvasDocumentV1;
	applyDocumentSnapshot: (document: CanvasDocumentV1) => void;
	notifyDocumentMutation: () => void;
	markDocumentMutation: () => CanvasStateMutationMarker;
}

export function createCanvasStateController({
	selectedItemIds,
	initialRootBoard = createBoard("Home"),
	initialDocumentMetadata,
	getCameraState,
	setCameraState,
	onDidChange,
}: CreateCanvasStateControllerOptions): CanvasStateController {
	const boardStack: Board[] = [initialRootBoard];
	const boardCameras = new Map<string, CanvasDocumentCamera>();
	let documentMetadata = normalizeCanvasDocumentMetadata(
		initialDocumentMetadata ?? createDefaultCanvasDocumentMetadata(),
	);
	let revision = 0;
	const historyController = createCanvasHistoryController({
		getLiveState: () => ({
			rootBoard: boardStack[0],
			boardPathIds: boardStack.map((board) => board.id),
			selectedItemIds,
		}),
	});

	const currentBoard = (): Board => boardStack[boardStack.length - 1];

	const rememberCurrentBoardCamera = (): void => {
		const camera = getCameraState?.();
		if (camera) {
			boardCameras.set(currentBoard().id, { ...camera });
		}
	};

	const restoreCurrentBoardCamera = (
		camera = boardCameras.get(currentBoard().id) ?? { x: 0, y: 0, zoom: 1 },
	): void => {
		setCameraState?.({ ...camera });
	};

	const applyHistorySnapshot = (snapshot: CanvasHistorySnapshot): void => {
		const restoredBoardStack = resolveBoardPathByIds(
			snapshot.rootBoard,
			snapshot.boardPathIds,
		);
		boardStack.splice(0, boardStack.length, ...restoredBoardStack);
		selectedItemIds.clear();
		const currentItemIdSet = new Set(currentBoard().items.map((item) => item.id));
		for (const selectedId of snapshot.selectedItemIds) {
			if (!currentItemIdSet.has(selectedId)) {
				continue;
			}
			selectedItemIds.add(selectedId);
		}
	};

	const createDocumentSnapshot = (): CanvasDocumentV1 =>
		createCanvasDocumentSnapshot({
			rootBoard: boardStack[0],
			boardPathIds: boardStack.map((board) => board.id),
			selectedItemIds,
			camera: getCameraState?.(),
			metadata: documentMetadata,
		});

	const markDocumentMutation = (): CanvasStateMutationMarker => {
		documentMetadata = normalizeCanvasDocumentMetadata({
			...documentMetadata,
			updatedAt: new Date().toISOString(),
		});
		revision += 1;
		return { revision, updatedAt: documentMetadata.updatedAt };
	};

	const emitChange = (
		reason: CanvasStateChangeReason,
		options?: { touchUpdatedAt?: boolean },
	): void => {
		if (options?.touchUpdatedAt) {
			markDocumentMutation();
		} else {
			revision += 1;
		}
		onDidChange?.({
			reason,
			revision,
			document: createDocumentSnapshot(),
		});
	};

	return {
		getRevision: () => revision,
		getDocumentMetadata: () => ({
			...documentMetadata,
			acl: documentMetadata.acl
				? { sharedWith: documentMetadata.acl.sharedWith.map((entry) => ({ ...entry })) }
				: undefined,
		}),
		getBoardStack: () => boardStack,
		findBoardInPath: (boardId) => boardStack.find((entry) => entry.id === boardId),
		currentBoard,
		navigateToPathIndex: (index) => {
			if (index < 0 || index >= boardStack.length) {
				return false;
			}
			if (index === boardStack.length - 1) {
				return false;
			}
			rememberCurrentBoardCamera();
			boardStack.splice(index + 1);
			restoreCurrentBoardCamera();
			emitChange("navigation", { touchUpdatedAt: true });
			return true;
		},
		openChildBoard: (board) => {
			rememberCurrentBoardCamera();
			boardStack.push(board);
			restoreCurrentBoardCamera();
			emitChange("navigation", { touchUpdatedAt: true });
		},
		beginHistoryTransaction: () => historyController.beginTransaction(),
		commitHistoryTransaction: (token) => {
			if (token === null) {
				return false;
			}
			const committed = historyController.commitTransaction(token);
			if (committed) {
				emitChange("transaction-commit", { touchUpdatedAt: true });
			}
			return committed;
		},
		cancelHistoryTransaction: (token) => {
			if (token === null) {
				return;
			}
			historyController.abortTransaction(token);
		},
		undoHistory: () => {
			const snapshot = historyController.undo();
			if (!snapshot) {
				return false;
			}
			rememberCurrentBoardCamera();
			applyHistorySnapshot(snapshot);
			restoreCurrentBoardCamera();
			emitChange("history-undo", { touchUpdatedAt: true });
			return true;
		},
		redoHistory: () => {
			const snapshot = historyController.redo();
			if (!snapshot) {
				return false;
			}
			rememberCurrentBoardCamera();
			applyHistorySnapshot(snapshot);
			restoreCurrentBoardCamera();
			emitChange("history-redo", { touchUpdatedAt: true });
			return true;
		},
		createDocumentSnapshot,
		markDocumentMutation,
		clearHistory: () => historyController.clear(),
		applyDocumentSnapshot: (document) => {
			const normalizedDocument = normalizeCanvasDocument(document);
			const isSameDocument =
				normalizedDocument.rootBoard.id === boardStack[0].id &&
				normalizedDocument.metadata.ownerId === documentMetadata.ownerId &&
				normalizedDocument.metadata.workspaceId === documentMetadata.workspaceId;
			if (isSameDocument) {
				rememberCurrentBoardCamera();
			} else {
				boardCameras.clear();
			}
			applyHistorySnapshot({
				rootBoard: normalizedDocument.rootBoard,
				boardPathIds: normalizedDocument.boardPathIds,
				selectedItemIds: normalizedDocument.selectedItemIds,
			});
			restoreCurrentBoardCamera(normalizedDocument.camera);
			documentMetadata = normalizedDocument.metadata;
			emitChange("document-apply");
		},
		notifyDocumentMutation: () => {
			emitChange("document-mutation", { touchUpdatedAt: true });
		},
	};
}
