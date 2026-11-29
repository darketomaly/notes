import {
	GROUP_HEIGHT,
	GROUP_WIDTH,
	type Board,
	type CanvasItem,
	type Connection,
	type GroupItem,
	type Point,
} from "./model";
import { isContainableItem } from "./organizer-layout";

export interface GroupBoardTransferPreview {
	movedItemIds: Set<string>;
	affectedSourceOrganizerIds: Set<string>;
}

export interface BoardTransferPreview {
	movedItemIds: Set<string>;
	affectedSourceOrganizerIds: Set<string>;
}

export function resolveGroupForPoint({
	point,
	board,
	getElement,
	ignoreItemIds,
}: {
	point: Point;
	board: Board;
	getElement: (id: string) => HTMLElement | undefined;
	ignoreItemIds?: Set<string>;
}): GroupItem | null {
	for (let index = board.items.length - 1; index >= 0; index -= 1) {
		const candidate = board.items[index];
		if (candidate.type !== "group") {
			continue;
		}
		if (ignoreItemIds?.has(candidate.id)) {
			continue;
		}

		const element = getElement(candidate.id);
		const left = element?.offsetLeft ?? candidate.x;
		const top = element?.offsetTop ?? candidate.y;
		const width = element?.offsetWidth ?? candidate.width ?? GROUP_WIDTH;
		const height = element?.offsetHeight ?? GROUP_HEIGHT;
		if (
			point.x >= left &&
			point.x <= left + width &&
			point.y >= top &&
			point.y <= top + height
		) {
			return candidate;
		}
	}

	return null;
}

export function moveItemsToGroupBoard({
	sourceBoard,
	targetGroup,
	requestedItemIds,
	preview,
}: {
	sourceBoard: Board;
	targetGroup: GroupItem;
	requestedItemIds: string[];
	preview?: GroupBoardTransferPreview;
}): {
	movedItemIds: Set<string>;
	affectedSourceOrganizerIds: Set<string>;
} {
	return moveItemsToBoard({
		sourceBoard,
		targetBoard: targetGroup.board,
		requestedItemIds,
		preview:
			preview ??
			previewGroupBoardTransfer({
				sourceBoard,
				targetGroup,
				requestedItemIds,
			}) ??
			undefined,
	});
}

export function moveItemsToBoard({
	sourceBoard,
	targetBoard,
	requestedItemIds,
	preview,
}: {
	sourceBoard: Board;
	targetBoard: Board;
	requestedItemIds: string[];
	preview?: BoardTransferPreview;
}): {
	movedItemIds: Set<string>;
	affectedSourceOrganizerIds: Set<string>;
} {
	const resolvedPreview =
		preview ??
		previewBoardTransfer({
			sourceBoard,
			targetBoard,
			requestedItemIds,
		});
	if (!resolvedPreview) {
		return {
			movedItemIds: new Set(),
			affectedSourceOrganizerIds: new Set(),
		};
	}

	const movedItemIds = new Set(resolvedPreview.movedItemIds);
	const movedItems = sourceBoard.items.filter((candidate) => movedItemIds.has(candidate.id));
	const affectedSourceOrganizerIds = new Set(resolvedPreview.affectedSourceOrganizerIds);
	for (const movedItem of movedItems) {
		if (
			!isContainableItem(movedItem) ||
			!movedItem.parentOrganizerId ||
			movedItemIds.has(movedItem.parentOrganizerId)
		) {
			continue;
		}
		affectedSourceOrganizerIds.add(movedItem.parentOrganizerId);
		delete movedItem.parentOrganizerId;
	}

	sourceBoard.items = sourceBoard.items.filter((candidate) => !movedItemIds.has(candidate.id));
	const {
		remainingSourceConnections,
		connectionsToMove,
	} = splitConnectionsForMove(sourceBoard.connections, movedItemIds);
	sourceBoard.connections = remainingSourceConnections;

	targetBoard.items.push(...movedItems);
	targetBoard.connections.push(...connectionsToMove);

	return { movedItemIds, affectedSourceOrganizerIds };
}

export function previewGroupBoardTransfer({
	sourceBoard,
	targetGroup,
	requestedItemIds,
}: {
	sourceBoard: Board;
	targetGroup: GroupItem;
	requestedItemIds: string[];
}): GroupBoardTransferPreview | null {
	if (targetGroup.board === sourceBoard) {
		return null;
	}
	const preview = previewBoardTransfer({
		sourceBoard,
		targetBoard: targetGroup.board,
		requestedItemIds,
	});
	if (!preview || preview.movedItemIds.has(targetGroup.id)) {
		return null;
	}
	return preview;
}

export function previewBoardTransfer({
	sourceBoard,
	targetBoard,
	requestedItemIds,
}: {
	sourceBoard: Board;
	targetBoard: Board;
	requestedItemIds: string[];
}): BoardTransferPreview | null {
	if (targetBoard === sourceBoard) {
		return null;
	}

	const movedItemIds = collectMovedItemIds(sourceBoard, requestedItemIds);
	if (movedItemIds.size === 0) {
		return null;
	}

	for (const movedItemId of movedItemIds) {
		const movedItem = sourceBoard.items.find((candidate) => candidate.id === movedItemId);
		if (!movedItem || movedItem.type !== "group") {
			continue;
		}
		if (isBoardDescendant(movedItem.board, targetBoard.id, new Set<string>())) {
			return null;
		}
	}

	const movedItems = sourceBoard.items.filter((candidate) => movedItemIds.has(candidate.id));
	if (movedItems.length === 0) {
		return null;
	}

	const affectedSourceOrganizerIds = new Set<string>();
	for (const movedItem of movedItems) {
		if (
			!isContainableItem(movedItem) ||
			!movedItem.parentOrganizerId ||
			movedItemIds.has(movedItem.parentOrganizerId)
		) {
			continue;
		}
		affectedSourceOrganizerIds.add(movedItem.parentOrganizerId);
	}

	return {
		movedItemIds,
		affectedSourceOrganizerIds,
	};
}

function collectMovedItemIds(board: Board, requestedItemIds: string[]): Set<string> {
	const movedItemIds = new Set<string>();
	for (const requestedItemId of requestedItemIds) {
		const item = board.items.find((candidate) => candidate.id === requestedItemId);
		if (!item) {
			continue;
		}

		movedItemIds.add(item.id);
		if (item.type !== "organizer") {
			continue;
		}

		for (const candidate of board.items) {
			if (
				isContainableItem(candidate) &&
				candidate.parentOrganizerId === item.id
			) {
				movedItemIds.add(candidate.id);
			}
		}
	}

	return movedItemIds;
}

function splitConnectionsForMove(
	connections: Connection[],
	movedItemIds: Set<string>,
): {
	remainingSourceConnections: Connection[];
	connectionsToMove: Connection[];
} {
	const remainingSourceConnections: Connection[] = [];
	const connectionsToMove: Connection[] = [];
	for (const connection of connections) {
		const fromMoved = movedItemIds.has(connection.fromItemId);
		const toMoved = movedItemIds.has(connection.toItemId);
		if (fromMoved && toMoved) {
			connectionsToMove.push(connection);
			continue;
		}
		if (fromMoved || toMoved) {
			continue;
		}
		remainingSourceConnections.push(connection);
	}

	return {
		remainingSourceConnections,
		connectionsToMove,
	};
}

function isBoardDescendant(
	board: Board,
	targetBoardId: string,
	visitedBoardIds: Set<string>,
): boolean {
	if (board.id === targetBoardId) {
		return true;
	}
	if (visitedBoardIds.has(board.id)) {
		return false;
	}
	visitedBoardIds.add(board.id);

	for (const item of board.items) {
		if (item.type !== "group") {
			continue;
		}
		if (isBoardDescendant(item.board, targetBoardId, visitedBoardIds)) {
			return true;
		}
	}

	return false;
}
