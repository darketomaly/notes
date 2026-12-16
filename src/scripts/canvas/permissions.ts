import type { CanvasDocumentAccessState } from "./cloud-persistence";
import type { Board } from "./model";

const DEFAULT_ACCESS_STATE: CanvasDocumentAccessState = {
	source: "cloud",
	workspaceId: null,
	isWorkspaceOwner: false,
	canRead: false,
	canEdit: false,
	scopeBoardId: null,
	effectiveScopeRootBoardIds: [],
	unavailableReason: "loading",
};

export interface CanvasPermissionsController {
	getAccessState: () => CanvasDocumentAccessState;
	setAccessState: (state: CanvasDocumentAccessState) => boolean;
	canReadDocument: () => boolean;
	canEditDocument: () => boolean;
	canReadBoard: (rootBoard: Board, boardId: string) => boolean;
	canEditBoard: (rootBoard: Board, boardId: string) => boolean;
}

export function createCanvasPermissionsController(
	initialState: CanvasDocumentAccessState = DEFAULT_ACCESS_STATE,
): CanvasPermissionsController {
	let accessState = normalizeAccessState(initialState);

	return {
		getAccessState: () => accessState,
		setAccessState: (state) => {
			const nextState = normalizeAccessState(state);
			const changed = !areAccessStatesEqual(accessState, nextState);
			accessState = nextState;
			return changed;
		},
		canReadDocument: () => accessState.canRead,
		canEditDocument: () => accessState.canEdit,
		canReadBoard: (rootBoard, boardId) => {
			if (!accessState.canRead) {
				return false;
			}
			if (accessState.isWorkspaceOwner) {
				return hasBoardId(rootBoard, boardId);
			}
			return isBoardWithinScope(rootBoard, boardId, resolveScopeRootBoardIds(accessState));
		},
		canEditBoard: (rootBoard, boardId) => {
			if (!accessState.canEdit) {
				return false;
			}
			if (accessState.isWorkspaceOwner) {
				return hasBoardId(rootBoard, boardId);
			}
			return isBoardWithinScope(rootBoard, boardId, resolveScopeRootBoardIds(accessState));
		},
	};
}

function normalizeAccessState(state: CanvasDocumentAccessState): CanvasDocumentAccessState {
	const normalizedScopeRootBoardIds: string[] = [];
	const seenScopeRootBoardIds = new Set<string>();
	for (const candidate of state.effectiveScopeRootBoardIds) {
		if (typeof candidate !== "string") {
			continue;
		}
		const normalized = candidate.trim();
		if (normalized.length === 0 || seenScopeRootBoardIds.has(normalized)) {
			continue;
		}
		seenScopeRootBoardIds.add(normalized);
		normalizedScopeRootBoardIds.push(normalized);
	}

	const normalizedScopeBoardId =
		typeof state.scopeBoardId === "string" && state.scopeBoardId.trim().length > 0
			? state.scopeBoardId.trim()
			: null;
	const canRead = state.canRead || state.canEdit;
	const canEdit = state.canEdit;

	return {
		source: state.source,
		workspaceId: state.workspaceId,
		isWorkspaceOwner: state.isWorkspaceOwner,
		canRead,
		canEdit,
		scopeBoardId: normalizedScopeBoardId,
		effectiveScopeRootBoardIds: normalizedScopeRootBoardIds,
		...(canRead && state.readableAncestors?.length
			? { readableAncestors: state.readableAncestors.map(board => ({ ...board })) } : {}),
		...(state.unavailableReason ? { unavailableReason: state.unavailableReason } : {}),
	};
}

function areAccessStatesEqual(
	left: CanvasDocumentAccessState,
	right: CanvasDocumentAccessState,
): boolean {
	if (
		left.source !== right.source ||
		left.workspaceId !== right.workspaceId ||
		left.isWorkspaceOwner !== right.isWorkspaceOwner ||
		left.canRead !== right.canRead ||
		left.canEdit !== right.canEdit ||
		left.unavailableReason !== right.unavailableReason ||
		left.scopeBoardId !== right.scopeBoardId ||
		left.effectiveScopeRootBoardIds.length !== right.effectiveScopeRootBoardIds.length
	) {
		return false;
	}

	for (let index = 0; index < left.effectiveScopeRootBoardIds.length; index += 1) {
		if (left.effectiveScopeRootBoardIds[index] !== right.effectiveScopeRootBoardIds[index]) {
			return false;
		}
	}
	const leftAncestors = left.readableAncestors ?? [];
	const rightAncestors = right.readableAncestors ?? [];
	if (leftAncestors.length !== rightAncestors.length || leftAncestors.some((board, index) =>
		board.boardId !== rightAncestors[index].boardId || board.boardTitle !== rightAncestors[index].boardTitle)) return false;

	return true;
}

function resolveScopeRootBoardIds(state: CanvasDocumentAccessState): string[] {
	if (state.effectiveScopeRootBoardIds.length > 0) {
		return state.effectiveScopeRootBoardIds;
	}
	if (state.scopeBoardId) {
		return [state.scopeBoardId];
	}
	return [];
}

function hasBoardId(rootBoard: Board, boardId: string): boolean {
	return findBoardById(rootBoard, boardId) !== null;
}

function isBoardWithinScope(
	rootBoard: Board,
	boardId: string,
	scopeRootBoardIds: string[],
): boolean {
	if (scopeRootBoardIds.length === 0) {
		return hasBoardId(rootBoard, boardId);
	}

	const scopeRootIdSet = new Set(scopeRootBoardIds);
	const allowedBoardIds = collectScopedBoardIds(rootBoard, scopeRootIdSet);
	return allowedBoardIds.has(boardId);
}

function collectScopedBoardIds(rootBoard: Board, scopeRootBoardIds: Set<string>): Set<string> {
	const scopedBoardIds = new Set<string>();
	const stack: Array<{ board: Board; inScope: boolean }> = [
		{
			board: rootBoard,
			inScope: scopeRootBoardIds.has(rootBoard.id),
		},
	];

	while (stack.length > 0) {
		const entry = stack.pop();
		if (!entry) {
			continue;
		}

		if (entry.inScope) {
			scopedBoardIds.add(entry.board.id);
		}

		for (const item of entry.board.items) {
			if (item.type !== "group") {
				continue;
			}
			stack.push({
				board: item.board,
				inScope: entry.inScope || scopeRootBoardIds.has(item.board.id),
			});
		}
	}

	return scopedBoardIds;
}

function findBoardById(rootBoard: Board, boardId: string): Board | null {
	const stack: Board[] = [rootBoard];
	while (stack.length > 0) {
		const board = stack.pop();
		if (!board) {
			continue;
		}
		if (board.id === boardId) {
			return board;
		}
		for (const item of board.items) {
			if (item.type === "group") {
				stack.push(item.board);
			}
		}
	}
	return null;
}
