import { serializeCanvasDocument, type CanvasDocumentV1 } from "./document";
import type { Board } from "./model";

export function createCanvasRecoveryDocument(
	document: CanvasDocumentV1,
	canReadBoard: (boardId: string) => boolean,
): CanvasDocumentV1 {
	if (!canReadBoard(document.rootBoard.id)) throw new Error("Notes recovery requires readable document access.");
	const readableItemIds = new Set<string>();
	const copyBoard = (board: Board): Board => {
		const items = board.items.flatMap((item) => {
			if (item.type === "group" && !canReadBoard(item.board.id)) return [];
			readableItemIds.add(item.id);
			return [item.type === "group" ? { ...item, board: copyBoard(item.board) } : item];
		});
		const ids = new Set(items.map((item) => item.id));
		return {
			...board, items,
			connections: board.connections.filter((edge) => ids.has(edge.fromItemId) && ids.has(edge.toItemId)),
		};
	};
	const rootBoard = copyBoard(document.rootBoard);
	const boardPathIds: string[] = [];
	for (const id of document.boardPathIds) {
		if (!canReadBoard(id)) break;
		boardPathIds.push(id);
	}
	return {
		...document, rootBoard, boardPathIds,
		selectedItemIds: document.selectedItemIds.filter((id) => readableItemIds.has(id)),
		metadata: {
			ownerId: document.metadata.ownerId,
			workspaceId: document.metadata.workspaceId,
			updatedAt: document.metadata.updatedAt,
		},
	};
}

export function downloadCanvasRecoveryDocument(snapshot: CanvasDocumentV1): void {
	const url = URL.createObjectURL(new Blob([serializeCanvasDocument(snapshot)], { type: "application/json" }));
	const link = document.createElement("a");
	link.href = url;
	link.download = "notes-unsaved-recovery.json";
	try {
		document.body.appendChild(link);
		link.click();
	} finally {
		link.remove();
		setTimeout(() => URL.revokeObjectURL(url), 1_000);
	}
}
