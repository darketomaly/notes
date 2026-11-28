import {
	createBoard,
	createId,
	GROUP_WIDTH,
	NOTE_HEIGHT,
	NOTE_WIDTH,
	ORGANIZER_HEIGHT,
	ORGANIZER_WIDTH,
	type Board,
	type CanvasItem,
	type Connection,
	type GroupItem,
	type NoteItem,
	type OrganizerItem,
} from "./model";
import { isContainableItem } from "./organizer-layout";

interface CreateItemActionsOptions {
	getBoard: () => Board;
	selectedItemIds: Set<string>;
	clearConnectionDraftForItem: (itemId: string) => void;
	layoutOrganizerItems: (organizerId: string) => void;
}

export interface ItemActionsController {
	createNoteAt: (positionX: number, positionY: number) => NoteItem;
	createGroupAt: (positionX: number, positionY: number) => GroupItem;
	createOrganizerAt: (positionX: number, positionY: number) => OrganizerItem;
	removeNoteById: (noteId: string) => boolean;
	removeGroupById: (groupId: string) => boolean;
	removeImageById: (imageId: string) => boolean;
	removeOrganizerById: (organizerId: string) => boolean;
	deleteSelectedItems: () => boolean;
	deleteItemsByIds: (itemIds: Set<string>) => boolean;
	duplicateItemsByIds: (itemIds: Set<string>) => boolean;
}

export function createItemActions({
	getBoard,
	selectedItemIds,
	clearConnectionDraftForItem,
	layoutOrganizerItems,
}: CreateItemActionsOptions): ItemActionsController {
	const removeNoteById = (noteId: string): boolean => {
		const board = getBoard();
		const index = board.items.findIndex((item) => item.type === "note" && item.id === noteId);
		if (index === -1) {
			return false;
		}

		board.items.splice(index, 1);
		board.connections = board.connections.filter(
			(connection) =>
				connection.fromItemId !== noteId && connection.toItemId !== noteId,
		);
		clearConnectionDraftForItem(noteId);
		selectedItemIds.delete(noteId);
		return true;
	};

	const removeGroupById = (groupId: string): boolean => {
		const board = getBoard();
		const index = board.items.findIndex((item) => item.type === "group" && item.id === groupId);
		if (index === -1) {
			return false;
		}

		board.items.splice(index, 1);
		board.connections = board.connections.filter(
			(connection) =>
				connection.fromItemId !== groupId && connection.toItemId !== groupId,
		);
		clearConnectionDraftForItem(groupId);
		selectedItemIds.delete(groupId);
		return true;
	};

	const removeImageById = (imageId: string): boolean => {
		const board = getBoard();
		const index = board.items.findIndex((item) => item.type === "image" && item.id === imageId);
		if (index === -1) {
			return false;
		}

		board.items.splice(index, 1);
		board.connections = board.connections.filter(
			(connection) =>
				connection.fromItemId !== imageId && connection.toItemId !== imageId,
		);
		clearConnectionDraftForItem(imageId);
		selectedItemIds.delete(imageId);
		return true;
	};

	const removeOrganizerById = (organizerId: string): boolean => {
		const board = getBoard();
		const index = board.items.findIndex(
			(item) => item.type === "organizer" && item.id === organizerId,
		);
		if (index === -1) {
			return false;
		}

		board.items.splice(index, 1);
		for (const item of board.items) {
			if (isContainableItem(item) && item.parentOrganizerId === organizerId) {
				delete item.parentOrganizerId;
			}
		}
		selectedItemIds.delete(organizerId);
		return true;
	};

	const removeItemById = (item: CanvasItem, id: string): boolean =>
		item.type === "note"
			? removeNoteById(id)
			: item.type === "group"
				? removeGroupById(id)
				: item.type === "image"
					? removeImageById(id)
					: removeOrganizerById(id);

	const deleteItemsByIds = (itemIds: Set<string>): boolean => {
		if (itemIds.size === 0) {
			return false;
		}

		let removedAny = false;
		const selectedIds = Array.from(itemIds);
		for (const id of selectedIds) {
			const item = getBoard().items.find((candidate) => candidate.id === id);
			if (!item) {
				continue;
			}
			const removed = removeItemById(item, id);
			removedAny = removedAny || removed;
		}
		return removedAny;
	};

	const deleteSelectedItems = (): boolean => {
		if (selectedItemIds.size === 0) {
			return false;
		}
		return deleteItemsByIds(new Set(selectedItemIds));
	};

	const expandSelectionForDuplication = (initialSelectedIds: Set<string>): Set<string> => {
		const expanded = new Set(initialSelectedIds);
		for (const id of Array.from(initialSelectedIds)) {
			const item = getBoard().items.find((candidate) => candidate.id === id);
			if (!item || item.type !== "organizer") {
				continue;
			}
			for (const candidate of getBoard().items) {
				if (isContainableItem(candidate) && candidate.parentOrganizerId === item.id) {
					expanded.add(candidate.id);
				}
			}
		}
		return expanded;
	};

	const cloneItemForDuplicate = (
		item: CanvasItem,
		offsetX: number,
		offsetY: number,
	): CanvasItem => {
		if (item.type === "note") {
			return {
				...item,
				id: createId(),
				x: item.x + offsetX,
				y: item.y + offsetY,
			};
		}
		if (item.type === "group") {
			return {
				...item,
				id: createId(),
				x: item.x + offsetX,
				y: item.y + offsetY,
				board: cloneBoardDeep(item.board),
			};
		}
		if (item.type === "image") {
			return {
				...item,
				id: createId(),
				x: item.x + offsetX,
				y: item.y + offsetY,
			};
		}
		return {
			...item,
			id: createId(),
			x: item.x + offsetX,
			y: item.y + offsetY,
		};
	};

	const cloneBoardDeep = (source: Board): Board => {
		const itemIdMap = new Map<string, string>();
		const clonedItems: CanvasItem[] = source.items.map((item) => {
			const clone = cloneItemForDuplicate(item, 0, 0);
			itemIdMap.set(item.id, clone.id);
			return clone;
		});
		for (const clone of clonedItems) {
			if (!isContainableItem(clone) || !clone.parentOrganizerId) {
				continue;
			}
			const mappedParentId = itemIdMap.get(clone.parentOrganizerId);
			if (mappedParentId) {
				clone.parentOrganizerId = mappedParentId;
			}
		}

		const clonedConnections: Connection[] = [];
		for (const connection of source.connections) {
			const fromItemId = itemIdMap.get(connection.fromItemId);
			const toItemId = itemIdMap.get(connection.toItemId);
			if (!fromItemId || !toItemId) {
				continue;
			}
			clonedConnections.push({ id: createId(), fromItemId, toItemId });
		}

		return {
			id: createId(),
			title: source.title,
			items: clonedItems,
			connections: clonedConnections,
		};
	};

	const duplicateItemsByIds = (itemIds: Set<string>): boolean => {
		if (itemIds.size === 0) {
			return false;
		}

		const board = getBoard();
		const idsToDuplicate = expandSelectionForDuplication(itemIds);
		if (idsToDuplicate.size === 0) {
			return false;
		}

		const offset = idsToDuplicate.size > 1 ? 28 : 24;
		const idMap = new Map<string, string>();
		const clones: CanvasItem[] = [];
		for (const item of board.items) {
			if (!idsToDuplicate.has(item.id)) {
				continue;
			}
			const clone = cloneItemForDuplicate(item, offset, offset);
			idMap.set(item.id, clone.id);
			clones.push(clone);
		}
		if (clones.length === 0) {
			return false;
		}

		for (const clone of clones) {
			if (!isContainableItem(clone) || !clone.parentOrganizerId) {
				continue;
			}
			const remappedParentId = idMap.get(clone.parentOrganizerId);
			if (remappedParentId) {
				clone.parentOrganizerId = remappedParentId;
			}
		}

		board.items.push(...clones);
		const clonedConnections: Connection[] = [];
		for (const connection of board.connections) {
			const fromItemId = idMap.get(connection.fromItemId);
			const toItemId = idMap.get(connection.toItemId);
			if (!fromItemId || !toItemId) {
				continue;
			}
			clonedConnections.push({
				id: createId(),
				fromItemId,
				toItemId,
			});
		}
		board.connections.push(...clonedConnections);

		const affectedOrganizerIds = new Set<string>();
		for (const clone of clones) {
			if (clone.type === "organizer") {
				affectedOrganizerIds.add(clone.id);
			}
			if (isContainableItem(clone) && clone.parentOrganizerId) {
				affectedOrganizerIds.add(clone.parentOrganizerId);
			}
		}
		for (const organizerId of affectedOrganizerIds) {
			layoutOrganizerItems(organizerId);
		}

		selectedItemIds.clear();
		for (const clone of clones) {
			selectedItemIds.add(clone.id);
		}
		return true;
	};

	const createNoteAt = (positionX: number, positionY: number): NoteItem => {
		const note: NoteItem = {
			id: createId(),
			type: "note",
			x: positionX - NOTE_WIDTH / 2,
			y: positionY - NOTE_HEIGHT / 2,
			htmlContent: "",
			typingBold: false,
			width: NOTE_WIDTH,
			height: null,
			minHeight: NOTE_HEIGHT,
		};
		getBoard().items.push(note);
		return note;
	};

	const createGroupAt = (positionX: number, positionY: number): GroupItem => {
		const board = getBoard();
		const groupCount = board.items.filter((item) => item.type === "group").length + 1;
		const group: GroupItem = {
			id: createId(),
			type: "group",
			x: positionX,
			y: positionY,
			title: `Group ${groupCount}`,
			board: createBoard(`Group ${groupCount}`),
			width: GROUP_WIDTH,
		};
		board.items.push(group);
		return group;
	};

	const createOrganizerAt = (positionX: number, positionY: number): OrganizerItem => {
		const board = getBoard();
		const organizerCount = board.items.filter((item) => item.type === "organizer").length + 1;
		const organizer: OrganizerItem = {
			id: createId(),
			type: "organizer",
			x: positionX,
			y: positionY,
			title: `Organizer ${organizerCount}`,
			width: ORGANIZER_WIDTH,
			height: ORGANIZER_HEIGHT,
			minWidth: ORGANIZER_WIDTH,
			minHeight: ORGANIZER_HEIGHT,
		};
		board.items.push(organizer);
		return organizer;
	};

	return {
		createNoteAt,
		createGroupAt,
		createOrganizerAt,
		removeNoteById,
		removeGroupById,
		removeImageById,
		removeOrganizerById,
		deleteSelectedItems,
		deleteItemsByIds,
		duplicateItemsByIds,
	};
}
