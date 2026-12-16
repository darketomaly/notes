import type { Board } from "../model";
import type { AccessibleBoard } from "./contracts";

export function collectLiveBoards(
	root: Board,
	scope: { userId: string; ownerUserId: string | null; workspaceId: string },
	canRead: (boardId: string) => boolean,
	canEdit: (boardId: string) => boolean,
): AccessibleBoard[] {
	const boards: AccessibleBoard[] = [];
	const ownerUserId = scope.ownerUserId ?? scope.userId;
	const pending = [root];
	while (pending.length) {
		const board = pending.pop();
		if (!board || !canRead(board.id)) continue;
		boards.push({
			ownerUserId, workspaceId: scope.workspaceId, boardId: board.id, boardTitle: board.title.trim() || "Home",
			effectiveRole: ownerUserId === scope.userId ? "owner" : canEdit(board.id) ? "editor" : "viewer",
		});
		for (const item of board.items) if (item.type === "group") pending.push(item.board);
	}
	return boards;
}
