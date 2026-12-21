export const ACCESSIBLE_BOARDS_VERSION = "notes-accessible-boards.v1";
export const BOARD_LIST_LIMIT = 50;
export const BOARD_QUERY_MAX_LENGTH = 120;

export interface AccessibleBoardAncestor {
	boardId: string;
	boardTitle: string;
	effectiveRole?: "owner" | "editor" | "viewer";
}

export interface AccessibleBoard {
	ownerUserId: string;
	ownerLogin?: string | null;
	workspaceId: string;
	boardId: string;
	boardTitle: string;
	effectiveRole: "owner" | "editor" | "viewer";
	ancestors?: AccessibleBoardAncestor[];
}

export interface AccessibleBoardsPage {
	boards: AccessibleBoard[];
	nextCursor: string | null;
}

export function boardIdentity(board: Pick<AccessibleBoard, "ownerUserId" | "workspaceId" | "boardId">): string {
	return JSON.stringify([board.ownerUserId, board.workspaceId, board.boardId]);
}

export function parseAccessibleBoardsPage(value: unknown, userId: string, limit: number): AccessibleBoardsPage | null {
	if (!isRecord(value) || value.contractVersion !== ACCESSIBLE_BOARDS_VERSION ||
		!Array.isArray(value.boards) || value.boards.length > limit ||
		!(value.nextCursor === null || (typeof value.nextCursor === "string" &&
			value.nextCursor.length <= 2048 && /^[A-Za-z0-9_-]+$/.test(value.nextCursor)))) return null;
	const boards: AccessibleBoard[] = [];
	const identities = new Set<string>();
	for (const entry of value.boards) {
		if (!isRecord(entry) || typeof entry.ownerUserId !== "number" ||
			!Number.isSafeInteger(entry.ownerUserId) || entry.ownerUserId <= 0 ||
			typeof entry.workspaceId !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(entry.workspaceId) ||
			typeof entry.boardId !== "string" || !/^[A-Za-z0-9._-]{1,128}$/.test(entry.boardId) ||
			typeof entry.boardTitle !== "string" || !entry.boardTitle.trim() ||
			!["owner", "editor", "viewer"].includes(String(entry.effectiveRole))) return null;
		const ownerUserId = String(entry.ownerUserId);
		if ((entry.effectiveRole === "owner") !== (ownerUserId === userId)) return null;
		const effectiveRole = entry.effectiveRole;
		if (effectiveRole !== "owner" && effectiveRole !== "editor" && effectiveRole !== "viewer") return null;
		const board: AccessibleBoard = {
			ownerUserId, workspaceId: entry.workspaceId, boardId: entry.boardId,
			boardTitle: entry.boardTitle.trim(), effectiveRole,
		};
		if (entry.ownerLogin !== undefined) {
			if (entry.ownerLogin !== null && (typeof entry.ownerLogin !== "string" ||
				!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(entry.ownerLogin) ||
				entry.ownerLogin.includes("--"))) return null;
			board.ownerLogin = entry.ownerLogin;
		}
		if (entry.ancestors !== undefined) {
			if (!Array.isArray(entry.ancestors)) return null;
			const seen = new Set([board.boardId]);
			const ancestors: AccessibleBoardAncestor[] = [];
			for (const ancestor of entry.ancestors) {
				if (!isRecord(ancestor) || typeof ancestor.boardId !== "string" ||
					!/^[A-Za-z0-9._-]{1,128}$/.test(ancestor.boardId) || seen.has(ancestor.boardId) ||
					typeof ancestor.boardTitle !== "string" || !ancestor.boardTitle.trim() ||
					!["owner", "editor", "viewer"].includes(String(ancestor.effectiveRole)) ||
					(ancestor.effectiveRole === "owner") !== (ownerUserId === userId)) return null;
				const role = ancestor.effectiveRole;
				if (role !== "owner" && role !== "editor" && role !== "viewer") return null;
				seen.add(ancestor.boardId);
				ancestors.push({ boardId: ancestor.boardId, boardTitle: ancestor.boardTitle.trim(), effectiveRole: role });
			}
			board.ancestors = ancestors;
		}
		const identity = boardIdentity(board);
		if (identities.has(identity)) return null;
		identities.add(identity);
		boards.push(board);
	}
	if (!boards.length && value.nextCursor !== null) return null;
	return { boards, nextCursor: value.nextCursor };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
