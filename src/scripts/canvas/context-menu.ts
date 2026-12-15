import { CONTEXT_MENU_WIDTH, type Point } from "./model";
import { positionCanvasOverlay } from "./overlay-position";

export type ContextMenuState =
	| { type: "canvas"; point: Point }
	| { type: "group"; groupId: string }
	| { type: "organizer"; organizerId: string }
	| { type: "note"; noteId: string }
	| { type: "image"; imageId: string }
	| { type: "connection"; connectionId: string };

interface CanvasContextMenuDomRefs {
	canvas: HTMLElement;
	contextMenu: HTMLElement;
	createNoteAction: HTMLButtonElement;
	createGroupAction: HTMLButtonElement;
	createOrganizerAction: HTMLButtonElement;
	createImageAction: HTMLButtonElement;
	renameGroupAction: HTMLButtonElement;
	renameOrganizerAction: HTMLButtonElement;
	replaceGroupBgAction: HTMLButtonElement;
	deleteGroupAction: HTMLButtonElement;
	deleteOrganizerAction: HTMLButtonElement;
	connectNoteAction: HTMLButtonElement;
	deleteImageAction: HTMLButtonElement;
	deleteConnectionAction: HTMLButtonElement;
	deleteNoteAction: HTMLButtonElement;
	duplicateSelectionAction: HTMLButtonElement;
	deleteSelectionAction: HTMLButtonElement;
}

interface CanvasContextMenuDeps {
	onOpen?: (state: ContextMenuState) => void;
	getViewportPoint: (clientX: number, clientY: number) => Point;
	viewportToWorldPoint: (point: Point) => Point;
	canOpenCanvasMenu: (eventTarget: EventTarget | null) => boolean;
	findConnectionAtClientPoint: (clientX: number, clientY: number) => string | null;
	findGroup: (groupId: string) => boolean;
	findOrganizer: (organizerId: string) => boolean;
	findNote: (noteId: string) => boolean;
	findImage: (imageId: string) => boolean;
	hasConnection: (connectionId: string) => boolean;
	isSelectionContextItem: (itemId: string) => boolean;
}

interface CreateCanvasContextMenuOptions {
	dom: CanvasContextMenuDomRefs;
	deps: CanvasContextMenuDeps;
}

export interface CanvasContextMenuController {
	close: () => void;
	getState: () => ContextMenuState | null;
	getActionTargetIds: (selectedItemIds: Set<string>) => Set<string>;
	handleContextMenuEvent: (event: MouseEvent) => void;
	openAt: (target: EventTarget | null, clientX: number, clientY: number) => void;
	openCanvasAt: (clientX: number, clientY: number) => void;
}

export function createCanvasContextMenu({
	dom,
	deps,
}: CreateCanvasContextMenuOptions): CanvasContextMenuController {
	let contextMenuState: ContextMenuState | null = null;
	dom.contextMenu.style.width = `${CONTEXT_MENU_WIDTH}px`;

	const close = (): void => {
		dom.contextMenu.hidden = true;
		contextMenuState = null;
	};

	const getState = (): ContextMenuState | null => contextMenuState;

	const setSelectionActionsVisibility = (visible: boolean): void => {
		dom.duplicateSelectionAction.hidden = !visible;
		dom.deleteSelectionAction.hidden = !visible;
	};

	const getContextMenuItemId = (): string | null => {
		if (!contextMenuState) {
			return null;
		}
		if (contextMenuState.type === "note") {
			return contextMenuState.noteId;
		}
		if (contextMenuState.type === "group") {
			return contextMenuState.groupId;
		}
		if (contextMenuState.type === "organizer") {
			return contextMenuState.organizerId;
		}
		if (contextMenuState.type === "image") {
			return contextMenuState.imageId;
		}
		return null;
	};

	const refreshSelectionActionLabels = (): void => {
		const contextItemId = getContextMenuItemId();
		const usingSelection = contextItemId
			? deps.isSelectionContextItem(contextItemId)
			: false;
		dom.duplicateSelectionAction.textContent = usingSelection
			? "Duplicate selection"
			: "Duplicate";
		dom.deleteSelectionAction.textContent = usingSelection
			? "Delete selection"
			: "Delete";
	};

	const showCanvasMenu = (point: Point): void => {
		contextMenuState = { type: "canvas", point };
		dom.createNoteAction.hidden = false;
		dom.createGroupAction.hidden = false;
		dom.createOrganizerAction.hidden = false;
		dom.createImageAction.hidden = false;
		dom.renameGroupAction.hidden = true;
		dom.renameOrganizerAction.hidden = true;
		dom.replaceGroupBgAction.hidden = true;
		dom.deleteGroupAction.hidden = true;
		dom.deleteOrganizerAction.hidden = true;
		dom.connectNoteAction.hidden = true;
		dom.deleteImageAction.hidden = true;
		dom.deleteConnectionAction.hidden = true;
		dom.deleteNoteAction.hidden = true;
		setSelectionActionsVisibility(false);
	};

	const showGroupMenu = (groupId: string, showSelectionActions = false): void => {
		contextMenuState = { type: "group", groupId };
		dom.createNoteAction.hidden = true;
		dom.createGroupAction.hidden = true;
		dom.createOrganizerAction.hidden = true;
		dom.createImageAction.hidden = true;
		dom.renameGroupAction.hidden = false;
		dom.renameOrganizerAction.hidden = true;
		dom.replaceGroupBgAction.hidden = false;
		dom.deleteGroupAction.hidden = false;
		dom.deleteOrganizerAction.hidden = true;
		dom.connectNoteAction.hidden = true;
		dom.deleteImageAction.hidden = true;
		dom.deleteConnectionAction.hidden = true;
		dom.deleteNoteAction.hidden = true;
		setSelectionActionsVisibility(showSelectionActions);
		refreshSelectionActionLabels();
	};

	const showOrganizerMenu = (organizerId: string, showSelectionActions = false): void => {
		contextMenuState = { type: "organizer", organizerId };
		dom.createNoteAction.hidden = true;
		dom.createGroupAction.hidden = true;
		dom.createOrganizerAction.hidden = true;
		dom.createImageAction.hidden = true;
		dom.renameGroupAction.hidden = true;
		dom.renameOrganizerAction.hidden = false;
		dom.replaceGroupBgAction.hidden = true;
		dom.deleteGroupAction.hidden = true;
		dom.deleteOrganizerAction.hidden = false;
		dom.connectNoteAction.hidden = true;
		dom.deleteImageAction.hidden = true;
		dom.deleteConnectionAction.hidden = true;
		dom.deleteNoteAction.hidden = true;
		setSelectionActionsVisibility(showSelectionActions);
		refreshSelectionActionLabels();
	};

	const showNoteMenu = (noteId: string, showSelectionActions = false): void => {
		contextMenuState = { type: "note", noteId };
		dom.createNoteAction.hidden = true;
		dom.createGroupAction.hidden = true;
		dom.createOrganizerAction.hidden = true;
		dom.createImageAction.hidden = true;
		dom.renameGroupAction.hidden = true;
		dom.renameOrganizerAction.hidden = true;
		dom.replaceGroupBgAction.hidden = true;
		dom.deleteGroupAction.hidden = true;
		dom.deleteOrganizerAction.hidden = true;
		dom.connectNoteAction.hidden = false;
		dom.deleteImageAction.hidden = true;
		dom.deleteConnectionAction.hidden = true;
		dom.deleteNoteAction.hidden = false;
		setSelectionActionsVisibility(showSelectionActions);
		refreshSelectionActionLabels();
	};

	const showImageMenu = (imageId: string, showSelectionActions = false): void => {
		contextMenuState = { type: "image", imageId };
		dom.createNoteAction.hidden = true;
		dom.createGroupAction.hidden = true;
		dom.createOrganizerAction.hidden = true;
		dom.createImageAction.hidden = true;
		dom.renameGroupAction.hidden = true;
		dom.renameOrganizerAction.hidden = true;
		dom.replaceGroupBgAction.hidden = true;
		dom.deleteGroupAction.hidden = true;
		dom.deleteOrganizerAction.hidden = true;
		dom.connectNoteAction.hidden = false;
		dom.deleteImageAction.hidden = false;
		dom.deleteConnectionAction.hidden = true;
		dom.deleteNoteAction.hidden = true;
		setSelectionActionsVisibility(showSelectionActions);
		refreshSelectionActionLabels();
	};

	const showConnectionMenu = (connectionId: string): void => {
		contextMenuState = { type: "connection", connectionId };
		dom.createNoteAction.hidden = true;
		dom.createGroupAction.hidden = true;
		dom.createOrganizerAction.hidden = true;
		dom.createImageAction.hidden = true;
		dom.renameGroupAction.hidden = true;
		dom.renameOrganizerAction.hidden = true;
		dom.replaceGroupBgAction.hidden = true;
		dom.deleteGroupAction.hidden = true;
		dom.deleteOrganizerAction.hidden = true;
		dom.connectNoteAction.hidden = true;
		dom.deleteImageAction.hidden = true;
		dom.deleteConnectionAction.hidden = false;
		dom.deleteNoteAction.hidden = true;
		setSelectionActionsVisibility(false);
	};

	const openAt = (eventTarget: EventTarget | null, clientX: number, clientY: number): void => {
		const target = eventTarget instanceof Element ? eventTarget : null;
		const viewportPoint = deps.getViewportPoint(clientX, clientY);
		const worldPoint = deps.viewportToWorldPoint(viewportPoint);
		const connectionIdAtPoint = deps.findConnectionAtClientPoint(
			clientX,
			clientY,
		);
		const noteTarget = target?.closest(".note");
		const groupTarget = target?.closest(".group-item");
		const organizerTarget = target?.closest(".organizer-item");
		const imageTarget = target?.closest(".image-item");
		const connectionTarget = target?.closest("[data-connection-id]");

		if (connectionIdAtPoint) {
			if (!deps.hasConnection(connectionIdAtPoint)) {
				close();
				return;
			}
			showConnectionMenu(connectionIdAtPoint);
		} else if (connectionTarget instanceof SVGElement) {
			const connectionId = connectionTarget.getAttribute("data-connection-id");
			if (!connectionId || !deps.hasConnection(connectionId)) {
				close();
				return;
			}
			showConnectionMenu(connectionId);
		} else if (noteTarget instanceof HTMLElement) {
			if (noteTarget.classList.contains("is-editing")) {
				close();
				return;
			}

			const noteId = noteTarget.dataset.itemId;
			if (!noteId || !deps.findNote(noteId)) {
				close();
				return;
			}
			showNoteMenu(noteId, true);
		} else if (groupTarget instanceof HTMLElement) {
			if (groupTarget.classList.contains("is-editing")) {
				close();
				return;
			}

			const groupId = groupTarget.dataset.itemId;
			if (!groupId || !deps.findGroup(groupId)) {
				close();
				return;
			}
			showGroupMenu(groupId, true);
		} else if (organizerTarget instanceof HTMLElement) {
			if (organizerTarget.classList.contains("is-editing")) {
				close();
				return;
			}

			const organizerId = organizerTarget.dataset.itemId;
			if (!organizerId || !deps.findOrganizer(organizerId)) {
				close();
				return;
			}
			showOrganizerMenu(organizerId, true);
		} else if (imageTarget instanceof HTMLElement) {
			const imageId = imageTarget.dataset.itemId;
			if (!imageId || !deps.findImage(imageId)) {
				close();
				return;
			}
			showImageMenu(imageId, true);
		} else if (deps.canOpenCanvasMenu(eventTarget)) {
			showCanvasMenu(worldPoint);
		} else {
			close();
			return;
		}

		if (contextMenuState) deps.onOpen?.(contextMenuState);
		positionCanvasOverlay(dom.canvas, dom.contextMenu, viewportPoint);
		dom.contextMenu.hidden = false;
	};

	const handleContextMenuEvent = (event: MouseEvent): void => {
		if (event.target instanceof Element && event.target.closest(
			".item.is-editing, input, textarea, select, [contenteditable='true']",
		)) return;
		event.preventDefault();
		openAt(event.target, event.clientX, event.clientY);
	};

	const getActionTargetIds = (selectedItemIds: Set<string>): Set<string> => {
		const contextItemId = getContextMenuItemId();
		if (!contextItemId) {
			return new Set<string>();
		}
		if (selectedItemIds.size > 1 && selectedItemIds.has(contextItemId)) {
			return new Set(selectedItemIds);
		}
		return new Set([contextItemId]);
	};

	return {
		close,
		getState,
		getActionTargetIds,
		handleContextMenuEvent,
		openAt,
		openCanvasAt: (clientX, clientY) => {
			const point = deps.getViewportPoint(clientX, clientY);
			showCanvasMenu(deps.viewportToWorldPoint(point));
			if (contextMenuState) deps.onOpen?.(contextMenuState);
			positionCanvasOverlay(dom.canvas, dom.contextMenu, point);
			dom.contextMenu.hidden = false;
		},
	};
}
