import { boardIdentity, type AccessibleBoard, type AccessibleBoardAncestor } from "./contracts";

export type BoardDirectoryEntry = Omit<AccessibleBoard, "effectiveRole"> & Pick<AccessibleBoardAncestor, "effectiveRole">;
interface BoardDirectoryNode {
	board: BoardDirectoryEntry;
	parent: string | null;
	children: BoardDirectoryNode[];
}

export function buildBoardDirectory(
	serverBoards: Iterable<AccessibleBoard>, liveBoards: readonly AccessibleBoard[], query: string,
) {
	const visible = new Map<string, AccessibleBoard>();
	const roles = new Map<string, AccessibleBoard["effectiveRole"]>();
	for (const board of serverBoards) {
		visible.set(boardIdentity(board), board);
		roles.set(boardIdentity(board), board.effectiveRole);
		for (const ancestor of board.ancestors ?? []) {
			if (ancestor.effectiveRole) roles.set(boardIdentity({ ...board, boardId: ancestor.boardId }), ancestor.effectiveRole);
		}
	}
	const needle = query.trim().toLowerCase();
	for (const board of liveBoards) {
		const key = boardIdentity(board);
		if (!board.boardTitle.toLowerCase().includes(needle)) { visible.delete(key); continue; }
		visible.set(key, {
			...board, effectiveRole: roles.get(key) ?? board.effectiveRole,
			ancestors: board.ancestors?.map(ancestor => ({
				...ancestor, effectiveRole: roles.get(boardIdentity({ ...board, boardId: ancestor.boardId })) ?? ancestor.effectiveRole,
			})),
		});
	}
	const nodes = new Map<string, BoardDirectoryNode>();
	for (const board of visible.values()) {
		let parent: string | null = null;
		for (const entry of [...(board.ancestors ?? []), board]) {
			const key = boardIdentity({ ...board, boardId: entry.boardId });
			const known = nodes.get(key);
			nodes.set(key, {
				board: visible.get(key) ?? {
					...entry, ownerUserId: board.ownerUserId, workspaceId: board.workspaceId,
					effectiveRole: roles.get(key) ?? entry.effectiveRole ?? known?.board.effectiveRole,
				},
				parent, children: [],
			});
			parent = key;
		}
	}
	const roots: BoardDirectoryNode[] = [];
	for (const node of nodes.values()) {
		if (node.parent === null) roots.push(node);
		else nodes.get(node.parent)?.children.push(node);
	}
	const compare = (left: BoardDirectoryNode, right: BoardDirectoryNode) =>
		left.board.boardTitle.localeCompare(right.board.boardTitle) || boardIdentity(left.board).localeCompare(boardIdentity(right.board));
	const pending = roots.sort(compare).reverse().map(node => ({ node, depth: 0 }));
	const rows: { board: BoardDirectoryEntry; depth: number; context: boolean }[] = [];
	while (pending.length) {
		const next = pending.pop();
		if (!next) break;
		rows.push({ board: next.node.board, depth: next.depth, context: !visible.has(boardIdentity(next.node.board)) });
		for (const node of next.node.children.sort(compare).reverse()) pending.push({ node, depth: next.depth + 1 });
	}
	return { rows, matchCount: visible.size };
}
