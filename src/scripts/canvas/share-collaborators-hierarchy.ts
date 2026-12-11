import type { Board } from "./model";

export type CollaboratorBoardHierarchy = Map<string, { parentId: string | null; title: string }>;

export function readCollaboratorBoardHierarchy(root: Board): CollaboratorBoardHierarchy {
	const hierarchy: CollaboratorBoardHierarchy = new Map();
	const visit = (board: Board, parentId: string | null): void => {
		hierarchy.set(board.id, { parentId, title: board.title });
		for (const item of board.items) {
			if (item.type === "group") visit(item.board, board.id);
		}
	};
	visit(root, null);
	return hierarchy;
}

function descendants(hierarchy: CollaboratorBoardHierarchy, roots: ReadonlySet<string>): Set<string> {
	const affected = new Set<string>();
	for (const boardId of hierarchy.keys()) {
		let id: string | null = boardId;
		while (id !== null) {
			if (roots.has(id)) {
				affected.add(boardId);
				break;
			}
			id = hierarchy.get(id)?.parentId ?? null;
		}
	}
	return affected;
}

export function changedCollaboratorBoards(
	previous: CollaboratorBoardHierarchy,
	next: CollaboratorBoardHierarchy,
): Set<string> {
	const changed = new Set<string>();
	for (const id of new Set([...previous.keys(), ...next.keys()])) {
		const before = previous.get(id);
		const after = next.get(id);
		if (!before || !after || before.parentId !== after.parentId || before.title !== after.title) changed.add(id);
	}
	return new Set([...descendants(previous, changed), ...descendants(next, changed)]);
}

export function collaboratorDescendants(root: Board, boardId: string): Set<string> | null {
	const hierarchy = readCollaboratorBoardHierarchy(root);
	return hierarchy.has(boardId) ? descendants(hierarchy, new Set([boardId])) : null;
}
