import type { Board, CanvasItem } from "./model";

export interface CanvasBoardRenderChanges {
	added: string[];
	updated: string[];
	removed: string[];
	connectionsChanged: boolean;
}

function itemPresentation(item: CanvasItem): readonly unknown[] {
	const position = [item.x, item.y, item.type === "organizer" ? undefined : item.parentOrganizerId];
	switch (item.type) {
		case "note": return [...position, item.width, item.height, item.minHeight, item.htmlContent, item.typingBold, item.title];
		case "group": return [...position, item.width, item.title, item.board.id, item.backgroundImageUrl, item.backgroundAssetId];
		case "organizer": return [...position, item.width, item.height, item.minWidth, item.minHeight, item.title];
		case "image": return [...position, item.width, item.height, item.src, item.assetId, item.title];
	}
}

export function createCanvasItemRendering({
	create, update, remove,
}: {
	create: (item: CanvasItem) => void;
	update: (item: CanvasItem) => void;
	remove: (id: string) => void;
}) {
	const rendered = new Map<string, { item: CanvasItem; presentation: readonly unknown[] }>();
	let board: Board | null = null;
	let connections = "";
	return {
		captureLivePresentation: (): void => {
			for (const entry of rendered.values()) entry.presentation = itemPresentation(entry.item);
			if (board) connections = JSON.stringify(board.connections);
		},
		remember: (item: CanvasItem): void => {
			rendered.set(item.id, { item, presentation: itemPresentation(item) });
		},
		sync: (nextBoard: Board): CanvasBoardRenderChanges => {
			const changes: CanvasBoardRenderChanges = { added: [], updated: [], removed: [], connectionsChanged: false };
			if (board !== nextBoard) {
				for (const id of rendered.keys()) { remove(id); changes.removed.push(id); }
				rendered.clear();
				connections = "";
				board = nextBoard;
			}
			const nextIds = new Set(nextBoard.items.map(item => item.id));
			for (const id of rendered.keys()) {
				if (nextIds.has(id)) continue;
				remove(id);
				rendered.delete(id);
				changes.removed.push(id);
			}
			const orderedItems = [
				...nextBoard.items.filter(item => item.type === "organizer"),
				...nextBoard.items.filter(item => item.type !== "organizer"),
			];
			for (const item of orderedItems) {
				const previous = rendered.get(item.id);
				if (!previous || previous.item !== item) {
					if (previous) remove(item.id);
					create(item);
					if (rendered.get(item.id)?.item !== item) {
						rendered.set(item.id, { item, presentation: itemPresentation(item) });
					}
					changes.added.push(item.id);
					continue;
				}
				const presentation = itemPresentation(item);
				if (presentation.some((value, index) => value !== previous.presentation[index])) {
					update(item);
					changes.updated.push(item.id);
				}
				rendered.set(item.id, { item, presentation });
			}
			const nextConnections = JSON.stringify(nextBoard.connections);
			changes.connectionsChanged = nextConnections !== connections || Boolean(
				changes.added.length || changes.updated.length || changes.removed.length,
			);
			connections = nextConnections;
			return changes;
		},
		reset: (): void => {
			for (const id of rendered.keys()) remove(id);
			rendered.clear();
			board = null;
			connections = "";
		},
	};
}
