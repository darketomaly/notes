import {
	createBoard,
	createId,
	GROUP_HEIGHT,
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
	copyItemsByIds: (itemIds: Set<string>) => boolean;
	pasteCopiedItemsAt: (positionX: number, positionY: number) => boolean;
	hasCopiedItems: () => boolean;
	clearClipboard: () => void;
}

interface CopiedItemsPayload {
	items: CanvasItem[];
	connections: Connection[];
}

export function createItemActions({
	getBoard,
	selectedItemIds,
	clearConnectionDraftForItem,
	layoutOrganizerItems,
}: CreateItemActionsOptions): ItemActionsController {
	let copiedItemsPayload: CopiedItemsPayload | null = null;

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

	const expandSelectionForClone = (initialSelectedIds: Set<string>): Set<string> => {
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

	const cloneItemForClipboard = (item: CanvasItem): CanvasItem => {
		if (item.type === "group") {
			return {
				...item,
				board: cloneBoardPreservingIds(item.board),
			};
		}

		return { ...item };
	};

	const cloneBoardPreservingIds = (source: Board): Board => {
		return {
			id: source.id,
			title: source.title,
			items: source.items.map((item) => cloneItemForClipboard(item)),
			connections: source.connections.map((connection) => ({ ...connection })),
		};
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
		const idsToDuplicate = expandSelectionForClone(itemIds);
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

	const getItemFallbackSizeForBounds = (item: CanvasItem): { width: number; height: number } => {
		if (item.type === "note") {
			return {
				width: item.width ?? NOTE_WIDTH,
				height: item.height ?? item.minHeight ?? NOTE_HEIGHT,
			};
		}
		if (item.type === "group") {
			return {
				width: item.width ?? GROUP_WIDTH,
				height: GROUP_HEIGHT,
			};
		}
		if (item.type === "image") {
			return {
				width: item.width,
				height: item.height,
			};
		}
		return {
			width: item.width,
			height: item.height,
		};
	};

	const getItemsBounds = (
		items: CanvasItem[],
	): { left: number; top: number; width: number; height: number } | null => {
		if (items.length === 0) {
			return null;
		}

		let left = Number.POSITIVE_INFINITY;
		let top = Number.POSITIVE_INFINITY;
		let right = Number.NEGATIVE_INFINITY;
		let bottom = Number.NEGATIVE_INFINITY;
		for (const item of items) {
			const fallbackSize = getItemFallbackSizeForBounds(item);
			left = Math.min(left, item.x);
			top = Math.min(top, item.y);
			right = Math.max(right, item.x + fallbackSize.width);
			bottom = Math.max(bottom, item.y + fallbackSize.height);
		}

		return {
			left,
			top,
			width: Math.max(1, right - left),
			height: Math.max(1, bottom - top),
		};
	};

	const copyItemsByIds = (itemIds: Set<string>): boolean => {
		if (itemIds.size === 0) {
			return false;
		}

		const board = getBoard();
		const idsToCopy = expandSelectionForClone(itemIds);
		if (idsToCopy.size === 0) {
			return false;
		}

		const copiedItems = board.items
			.filter((item) => idsToCopy.has(item.id))
			.map((item) => cloneItemForClipboard(item));
		if (copiedItems.length === 0) {
			return false;
		}

		const copiedConnections = board.connections
			.filter(
				(connection) =>
					idsToCopy.has(connection.fromItemId) &&
					idsToCopy.has(connection.toItemId),
			)
			.map((connection) => ({ ...connection }));

		copiedItemsPayload = {
			items: copiedItems,
			connections: copiedConnections,
		};
		return true;
	};

	const pasteCopiedItemsAt = (positionX: number, positionY: number): boolean => {
		if (!copiedItemsPayload || copiedItemsPayload.items.length === 0) {
			return false;
		}

		const board = getBoard();
		const bounds = getItemsBounds(copiedItemsPayload.items);
		if (!bounds) {
			return false;
		}

		const offsetX = positionX - (bounds.left + bounds.width / 2);
		const offsetY = positionY - (bounds.top + bounds.height / 2);
		const idMap = new Map<string, string>();
		const clones: CanvasItem[] = [];
		for (const item of copiedItemsPayload.items) {
			const clone = cloneItemForDuplicate(item, offsetX, offsetY);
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
				continue;
			}
			delete clone.parentOrganizerId;
		}

		const clonedConnections: Connection[] = [];
		for (const connection of copiedItemsPayload.connections) {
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

		board.items.push(...clones);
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
		hasCopiedItems: () => Boolean(copiedItemsPayload?.items.length),
		clearClipboard: () => { copiedItemsPayload = null; },
		createGroupAt,
		createOrganizerAt,
		removeNoteById,
		removeGroupById,
		removeImageById,
		removeOrganizerById,
		deleteSelectedItems,
		deleteItemsByIds,
		duplicateItemsByIds,
		copyItemsByIds,
		pasteCopiedItemsAt,
	};
}
