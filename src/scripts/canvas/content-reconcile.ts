import type { Board, CanvasItem } from "./model";

export function editorContentChanged(item: CanvasItem, incoming: CanvasItem | undefined): boolean {
	if (!incoming || incoming.type !== item.type) return false;
	if (item.type === "note" && incoming.type === "note") {
		return item.htmlContent !== incoming.htmlContent || item.typingBold !== incoming.typingBold || item.title !== incoming.title;
	}
	if (item.type === "image" && incoming.type === "image") return item.title !== incoming.title;
	if (item.type === "group" && incoming.type === "group") return item.title !== incoming.title;
	if (item.type === "organizer" && incoming.type === "organizer") return item.title !== incoming.title;
	return true;
}

function copyItem(source: CanvasItem, resolveBoard: (board: Board) => Board): CanvasItem {
	return source.type === "group" ? { ...source, board: resolveBoard(source.board) } : { ...source };
}

function updateItem(target: CanvasItem, source: CanvasItem, resolveBoard: (board: Board) => Board): CanvasItem {
	if (target.type !== source.type) return copyItem(source, resolveBoard);
	target.x = source.x;
	target.y = source.y;
	if (target.type === "note" && source.type === "note") {
		target.title = source.title;
		target.htmlContent = source.htmlContent;
		target.typingBold = source.typingBold;
		target.width = source.width;
		target.height = source.height;
		target.minHeight = source.minHeight;
		target.parentOrganizerId = source.parentOrganizerId;
	} else if (target.type === "group" && source.type === "group") {
		target.title = source.title;
		target.width = source.width;
		target.backgroundImageUrl = source.backgroundImageUrl;
		target.backgroundAssetId = source.backgroundAssetId;
		target.parentOrganizerId = source.parentOrganizerId;
		target.board = resolveBoard(source.board);
	} else if (target.type === "image" && source.type === "image") {
		target.title = source.title;
		target.src = source.src;
		target.assetId = source.assetId;
		target.width = source.width;
		target.height = source.height;
		target.parentOrganizerId = source.parentOrganizerId;
	} else if (target.type === "organizer" && source.type === "organizer") {
		target.title = source.title;
		target.width = source.width;
		target.height = source.height;
		target.minWidth = source.minWidth;
		target.minHeight = source.minHeight;
	}
	return target;
}

export function reconcileBoardContent(previous: Board, incoming: Board): Board {
	const boards = new Map<string, Board>();
	const remember = (board: Board): void => {
		boards.set(board.id, board);
		for (const item of board.items) if (item.type === "group") remember(item.board);
	};
	remember(previous);
	const resolve = (source: Board): Board => {
		const target = boards.get(source.id) ?? { id: source.id, title: source.title, items: [], connections: [] };
		const items = new Map(target.items.map(item => [item.id, item]));
		target.title = source.title;
		target.items = source.items.map(item => {
			const existing = items.get(item.id);
			if (existing) return updateItem(existing, item, resolve);
			return copyItem(item, resolve);
		});
		target.connections = source.connections.map(connection => ({ ...connection }));
		return target;
	};
	return resolve(incoming);
}
