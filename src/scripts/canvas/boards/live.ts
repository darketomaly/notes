import type { Board } from "../model";
import type { AccessibleBoard, AccessibleBoardAncestor } from "./contracts";

export function collectLiveBoards(
	root: Board,
	scope: { userId: string; ownerUserId: string | null; workspaceId: string },
	canRead: (boardId: string) => boolean,
	canEdit: (boardId: string) => boolean,
	ancestors: AccessibleBoardAncestor[] = [],
): AccessibleBoard[] {
	const boards: AccessibleBoard[] = [];
	const ownerUserId = scope.ownerUserId ?? scope.userId;
	const pending = [{ board: root, ancestors }];
	while (pending.length) {
		const entry = pending.pop();
		if (!entry || !canRead(entry.board.id)) continue;
		const { board, ancestors } = entry;
		const metadata: AccessibleBoard = {
			ownerUserId, workspaceId: scope.workspaceId, boardId: board.id, boardTitle: board.title.trim() || "Home",
			effectiveRole: ownerUserId === scope.userId ? "owner" : canEdit(board.id) ? "editor" : "viewer",
			ancestors,
		};
		boards.push(metadata);
		const childAncestors = [...ancestors, {
			boardId: metadata.boardId, boardTitle: metadata.boardTitle, effectiveRole: metadata.effectiveRole,
		}];
		for (const item of board.items) if (item.type === "group") pending.push({ board: item.board, ancestors: childAncestors });
	}
	return boards;
}
