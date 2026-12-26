import {
	createDefaultCanvasDocumentMetadata,
	createCanvasDocumentSnapshot,
	cloneBoardTree,
	normalizeCanvasDocument,
	normalizeCanvasDocumentMetadata,
	type CanvasDocumentCamera,
	type CanvasDocumentMetadata,
	type CanvasDocument,
} from "./document";
import {
	createCanvasHistoryController,
	resolveBoardPathById,
	resolveBoardPathByIds,
	type CanvasHistorySnapshot,
	type CanvasNoteHistoryContent,
	type CanvasTitleHistoryContent,
} from "./history";
import { createBoard, type Board } from "./model";
import { reconcileBoardContent } from "./content-reconcile";

export type CanvasStateChangeReason =
	| "transaction-commit"
	| "history-undo"
	| "history-redo"
	| "document-apply"
	| "document-mutation";

export interface CanvasStateChange {
	reason: CanvasStateChangeReason;
	revision: number;
	document: CanvasDocument;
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
	onDidNavigate?: () => void;
	onWillNavigate?: () => void;
	onDidApplyHistory?: () => void;
}

interface CanvasDocumentApplyOptions {
	preserveView?: boolean;
	canReadBoard?: (rootBoard: Board, boardId: string) => boolean;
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
	recordNoteEditHistory: (boardId: string, noteId: string, before: CanvasNoteHistoryContent) => boolean;
	recordTitleEditHistory: (boardId: string, itemId: string, before: CanvasTitleHistoryContent) => boolean;
	undoHistory: () => boolean;
	redoHistory: () => boolean;
	clearHistory: () => void;
	canUndoHistory: () => boolean;
	canRedoHistory: () => boolean;
	createDocumentSnapshot: () => CanvasDocument;
	applyDocumentSnapshot: (document: CanvasDocument, options?: CanvasDocumentApplyOptions) => void;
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
	onDidNavigate,
	onWillNavigate,
	onDidApplyHistory,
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
		const rootBoard = snapshot.rootBoard.id === boardStack[0].id
			? reconcileBoardContent(boardStack[0], snapshot.rootBoard) : cloneBoardTree(snapshot.rootBoard);
		const restoredBoardStack = resolveBoardPathByIds(
			rootBoard,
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

	const createDocumentSnapshot = (): CanvasDocument =>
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
		options?: { touchUpdatedAt?: boolean; document?: CanvasDocument },
	): void => {
		if (options?.touchUpdatedAt) {
			markDocumentMutation();
		} else {
			revision += 1;
		}
		onDidChange?.({
			reason,
			revision,
			document: options?.document ?? createDocumentSnapshot(),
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
			onWillNavigate?.();
			rememberCurrentBoardCamera();
			boardStack.splice(index + 1);
			restoreCurrentBoardCamera();
			onDidNavigate?.();
			return true;
		},
		openChildBoard: (board) => {
			onWillNavigate?.();
			rememberCurrentBoardCamera();
			boardStack.push(board);
			restoreCurrentBoardCamera();
			onDidNavigate?.();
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
		recordNoteEditHistory: historyController.recordNoteEdit,
		recordTitleEditHistory: historyController.recordTitleEdit,
		undoHistory: () => {
			const snapshot = historyController.undo();
			if (!snapshot) {
				return false;
			}
			rememberCurrentBoardCamera();
			applyHistorySnapshot(snapshot);
			restoreCurrentBoardCamera();
			onDidApplyHistory?.();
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
			onDidApplyHistory?.();
			emitChange("history-redo", { touchUpdatedAt: true });
			return true;
		},
		createDocumentSnapshot,
		markDocumentMutation,
		clearHistory: () => historyController.clear(),
		canUndoHistory: historyController.canUndo,
		canRedoHistory: historyController.canRedo,
		applyDocumentSnapshot: (document, options) => {
			const normalizedDocument = normalizeCanvasDocument(document);
			const previousBoardId = currentBoard().id;
			const isSameDocument =
				normalizedDocument.rootBoard.id === boardStack[0].id &&
				normalizedDocument.metadata.ownerId === documentMetadata.ownerId &&
				normalizedDocument.metadata.workspaceId === documentMetadata.workspaceId;
			const preserveView = Boolean(options?.preserveView && isSameDocument);
			let boardPath = resolveBoardPathByIds(normalizedDocument.rootBoard, normalizedDocument.boardPathIds);
			if (preserveView) {
				for (let index = boardStack.length - 1; index >= 0; index -= 1) {
					const retainedPath = resolveBoardPathById(normalizedDocument.rootBoard, boardStack[index].id);
					if (retainedPath) {
						boardPath = retainedPath;
						break;
					}
				}
			}
			const canReadBoard = options?.canReadBoard;
			if (preserveView && canReadBoard) {
				const unreadableIndex = boardPath.findIndex(
					(board) => !canReadBoard(normalizedDocument.rootBoard, board.id),
				);
				if (unreadableIndex === 0) {
					throw new Error("Cannot apply remote notes without readable document access.");
				}
				if (unreadableIndex > 0) boardPath = boardPath.slice(0, unreadableIndex);
			}
			const selection = preserveView ? [...selectedItemIds] : normalizedDocument.selectedItemIds;
			if (isSameDocument) {
				rememberCurrentBoardCamera();
			} else {
				boardCameras.clear();
			}
			applyHistorySnapshot({
				rootBoard: normalizedDocument.rootBoard,
				boardPathIds: boardPath.map((board) => board.id),
				selectedItemIds: selection,
			});
			if (!preserveView || currentBoard().id !== previousBoardId) {
				restoreCurrentBoardCamera(preserveView ? boardCameras.get(currentBoard().id) : normalizedDocument.camera);
			}
			documentMetadata = normalizedDocument.metadata;
			emitChange("document-apply", { document: {
				...normalizedDocument,
				boardPathIds: boardStack.map(board => board.id),
				selectedItemIds: [...selectedItemIds].sort(),
				camera: getCameraState?.() ?? normalizedDocument.camera,
			} });
		},
		notifyDocumentMutation: () => {
			emitChange("document-mutation", { touchUpdatedAt: true });
		},
	};
}
