import interact from "interactjs";
import {
	DRAG_SNAP_DISTANCE,
	GROUP_WIDTH,
	NOTE_HEIGHT,
	NOTE_WIDTH,
	ORGANIZER_BODY_INSET,
	ORGANIZER_GRID_SIZE,
	ORGANIZER_HEADER_HEIGHT,
	ORGANIZER_HEIGHT,
	ORGANIZER_WIDTH,
	SVG_NS,
	createBoard,
	createId,
	getItemFallbackSize,
	type Board,
	type CanvasItem,
	type Connection,
	type ContainableItem,
	type GroupItem,
	type ImageItem,
	type NoteItem,
	type OrganizerItem,
	type Point,
} from "./canvas/model";
import {
	getOrganizerVerticalInsertIndex,
	getOrganizerBodyBounds as getOrganizerBodyBoundsImpl,
	isContainableItem,
	layoutOrganizerItems as layoutOrganizerItemsImpl,
	moveContainedItemToOrganizerIndex,
	resolveOrganizerForPoint as resolveOrganizerForPointImpl,
	type OrganizerContainedItemBounds,
} from "./canvas/organizer-layout";
import {
	getClosestEdgeAnchor,
	getElementCenter,
	renderConnectionsLayer,
} from "./canvas/connections";
import {
	createNoteItemElement,
	type NoteItemRenderDeps,
} from "./canvas/items/note";
import {
	createGroupItemElement,
	type GroupItemRenderDeps,
} from "./canvas/items/group";
import {
	createOrganizerItemElement,
	type OrganizerItemRenderDeps,
} from "./canvas/items/organizer";
import {
	createImageItemElement,
	refreshImageResizeHandleContrast,
} from "./canvas/items/image";
import { createCanvasContextMenu } from "./canvas/context-menu";
import { createCameraControls } from "./canvas/interactions/camera-controls";
import { createSelectionControls } from "./canvas/interactions/selection-controls";
import {
	setupKeyboardShortcuts,
	type EditableRenameTarget,
} from "./canvas/keyboard-shortcuts";
import { createItemActions } from "./canvas/item-actions";
import { createTextToolbarController } from "./canvas/text-toolbar";

interface ConnectionDraft {
	fixedItemId: string;
}

interface DragPointerLikeEvent {
	clientX?: number;
	clientY?: number;
	client?: {
		x?: number;
		y?: number;
	};
}

interface DomRefs {
	canvas: HTMLElement;
	itemsLayer: HTMLElement;
	verticalScrollbar: HTMLElement;
	verticalScrollbarThumb: HTMLElement;
	horizontalScrollbar: HTMLElement;
	horizontalScrollbarThumb: HTMLElement;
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
	boardBreadcrumbs: HTMLElement;
	connectionsCameraLayer: SVGGElement;
	connectionsPermanent: SVGGElement;
	connectionPreview: SVGLineElement;
	textToolbar: HTMLElement;
	boldAction: HTMLButtonElement;
}

export function initCanvas(): void {
	const canvas = document.getElementById("canvas");
	const itemsLayer = document.getElementById("canvas-items-layer");
	const verticalScrollbar = document.getElementById("canvas-vertical-scrollbar");
	const verticalScrollbarThumb = document.getElementById("canvas-vertical-scrollbar-thumb");
	const horizontalScrollbar = document.getElementById("canvas-horizontal-scrollbar");
	const horizontalScrollbarThumb = document.getElementById("canvas-horizontal-scrollbar-thumb");
	const contextMenu = document.getElementById("context-menu");
	const createNoteAction = document.getElementById("create-note-action");
	const createGroupAction = document.getElementById("create-group-action");
	const createOrganizerAction = document.getElementById("create-organizer-action");
	const createImageAction = document.getElementById("create-image-action");
	const renameGroupAction = document.getElementById("rename-group-action");
	const renameOrganizerAction = document.getElementById("rename-organizer-action");
	const replaceGroupBgAction = document.getElementById("replace-group-bg-action");
	const deleteGroupAction = document.getElementById("delete-group-action");
	const deleteOrganizerAction = document.getElementById("delete-organizer-action");
	const connectNoteAction = document.getElementById("connect-note-action");
	const deleteImageAction = document.getElementById("delete-image-action");
	const deleteConnectionAction = document.getElementById("delete-connection-action");
	const deleteNoteAction = document.getElementById("delete-note-action");
	const duplicateSelectionAction = document.getElementById("duplicate-selection-action");
	const deleteSelectionAction = document.getElementById("delete-selection-action");
	const boardBreadcrumbs = document.getElementById("board-breadcrumbs");
	const connectionsCameraLayer = document.getElementById("connections-camera-layer");
	const connectionsPermanent = document.getElementById("connections-permanent");
	const connectionPreview = document.getElementById("connection-preview");
	const textToolbar = document.getElementById("text-toolbar");
	const boldAction = document.getElementById("bold-action");

	if (
		!(canvas instanceof HTMLElement) ||
		!(itemsLayer instanceof HTMLElement) ||
		!(verticalScrollbar instanceof HTMLElement) ||
		!(verticalScrollbarThumb instanceof HTMLElement) ||
		!(horizontalScrollbar instanceof HTMLElement) ||
		!(horizontalScrollbarThumb instanceof HTMLElement) ||
		!(contextMenu instanceof HTMLElement) ||
		!(createNoteAction instanceof HTMLButtonElement) ||
		!(createGroupAction instanceof HTMLButtonElement) ||
		!(createOrganizerAction instanceof HTMLButtonElement) ||
		!(createImageAction instanceof HTMLButtonElement) ||
		!(renameGroupAction instanceof HTMLButtonElement) ||
		!(renameOrganizerAction instanceof HTMLButtonElement) ||
		!(replaceGroupBgAction instanceof HTMLButtonElement) ||
		!(deleteGroupAction instanceof HTMLButtonElement) ||
		!(deleteOrganizerAction instanceof HTMLButtonElement) ||
		!(connectNoteAction instanceof HTMLButtonElement) ||
		!(deleteImageAction instanceof HTMLButtonElement) ||
		!(deleteConnectionAction instanceof HTMLButtonElement) ||
		!(deleteNoteAction instanceof HTMLButtonElement) ||
		!(duplicateSelectionAction instanceof HTMLButtonElement) ||
		!(deleteSelectionAction instanceof HTMLButtonElement) ||
		!(boardBreadcrumbs instanceof HTMLElement) ||
		!(connectionsCameraLayer instanceof SVGGElement) ||
		!(connectionsPermanent instanceof SVGGElement) ||
		!(connectionPreview instanceof SVGLineElement) ||
		!(textToolbar instanceof HTMLElement) ||
		!(boldAction instanceof HTMLButtonElement)
	) {
		return;
	}

	if (canvas.dataset.initialized === "true") {
		return;
	}
	canvas.dataset.initialized = "true";

	const dom: DomRefs = {
		canvas,
		itemsLayer,
		verticalScrollbar,
		verticalScrollbarThumb,
		horizontalScrollbar,
		horizontalScrollbarThumb,
		contextMenu,
		createNoteAction,
		createGroupAction,
		createOrganizerAction,
		createImageAction,
		renameGroupAction,
		renameOrganizerAction,
		replaceGroupBgAction,
		deleteGroupAction,
		deleteOrganizerAction,
		connectNoteAction,
		deleteImageAction,
		deleteConnectionAction,
		deleteNoteAction,
		duplicateSelectionAction,
		deleteSelectionAction,
		boardBreadcrumbs,
		connectionsCameraLayer,
		connectionsPermanent,
		connectionPreview,
		textToolbar,
		boldAction,
	};

	const rootBoard = createBoard("Home");
	const boardStack: Board[] = [rootBoard];
	const noteElements = new Map<string, HTMLElement>();
	const itemElements = new Map<string, HTMLElement>();
	let connectionDraft: ConnectionDraft | null = null;
	let connectionPreviewMousePoint: Point | null = null;
	const selectionControls = createSelectionControls({ canvas: dom.canvas });
	const selectedItemIds = selectionControls.selectedItemIds;
	let suppressNextCanvasClick = false;
	let activeDropTargetOrganizerId: string | null = null;
	let activeOrganizerInsertPreview: { organizerId: string; insertIndex: number } | null = null;
	type VerticalScrollbarMetrics = {
		rangeTop: number;
		scrollableWorldRange: number;
		maxThumbTravelPx: number;
		thumbHeightPx: number;
	};
	type VerticalScrollbarDragState = {
		pointerId: number;
		pointerStartY: number;
		thumbStartOffsetPx: number;
		frozenMetrics: VerticalScrollbarMetrics;
	};
	type HorizontalScrollbarMetrics = {
		rangeLeft: number;
		scrollableWorldRange: number;
		maxThumbTravelPx: number;
		thumbWidthPx: number;
	};
	type HorizontalScrollbarDragState = {
		pointerId: number;
		pointerStartX: number;
		thumbStartOffsetPx: number;
		frozenMetrics: HorizontalScrollbarMetrics;
	};
	const VERTICAL_SCROLLBAR_MIN_THUMB_HEIGHT = 18;
	const HORIZONTAL_SCROLLBAR_MIN_THUMB_WIDTH = 18;
	let verticalScrollbarAnimationFrame: number | null = null;
	let verticalScrollbarMetrics: VerticalScrollbarMetrics | null = null;
	let verticalScrollbarDragState: VerticalScrollbarDragState | null = null;
	let horizontalScrollbarAnimationFrame: number | null = null;
	let horizontalScrollbarMetrics: HorizontalScrollbarMetrics | null = null;
	let horizontalScrollbarDragState: HorizontalScrollbarDragState | null = null;
	const textToolbarController = createTextToolbarController({
		canvas: dom.canvas,
		textToolbar: dom.textToolbar,
		boldAction: dom.boldAction,
	});
	const cameraControls = createCameraControls({
		canvas: dom.canvas,
		itemsLayer: dom.itemsLayer,
		connectionsCameraLayer: dom.connectionsCameraLayer,
		onTransform: () => {
			textToolbarController.repositionActive();
			scheduleCanvasScrollbarsRefresh();
		},
	});

	function applyCameraTransform(): void {
		cameraControls.applyTransform();
	}

	function getViewportPoint(clientX: number, clientY: number): Point {
		return cameraControls.getViewportPoint(clientX, clientY);
	}

	function viewportToWorldPoint(point: Point): Point {
		return cameraControls.viewportToWorldPoint(point);
	}

	function worldToViewportPoint(point: Point): Point {
		return cameraControls.worldToViewportPoint(point);
	}

	function getWorldPoint(clientX: number, clientY: number): Point {
		return cameraControls.getWorldPoint(clientX, clientY);
	}

	function clamp(value: number, minimum: number, maximum: number): number {
		return Math.min(Math.max(value, minimum), maximum);
	}

	function getViewportTopWorld(): number {
		const cameraState = cameraControls.getState();
		return -cameraState.y / cameraState.zoom;
	}

	function getViewportLeftWorld(): number {
		const cameraState = cameraControls.getState();
		return -cameraState.x / cameraState.zoom;
	}

	function getThumbOffsetForViewportTop(
		metrics: VerticalScrollbarMetrics,
		viewportTop: number,
	): number {
		if (metrics.scrollableWorldRange <= 0 || metrics.maxThumbTravelPx <= 0) {
			return 0;
		}

		const viewportOffset = clamp(
			viewportTop - metrics.rangeTop,
			0,
			metrics.scrollableWorldRange,
		);
		return (viewportOffset / metrics.scrollableWorldRange) * metrics.maxThumbTravelPx;
	}

	function getThumbOffsetForViewportLeft(
		metrics: HorizontalScrollbarMetrics,
		viewportLeft: number,
	): number {
		if (metrics.scrollableWorldRange <= 0 || metrics.maxThumbTravelPx <= 0) {
			return 0;
		}

		const viewportOffset = clamp(
			viewportLeft - metrics.rangeLeft,
			0,
			metrics.scrollableWorldRange,
		);
		return (viewportOffset / metrics.scrollableWorldRange) * metrics.maxThumbTravelPx;
	}

	function setViewportTopWorld(nextViewportTop: number): void {
		const cameraState = cameraControls.getState();
		const targetCameraY = -nextViewportTop * cameraState.zoom;
		const viewportDeltaY = targetCameraY - cameraState.y;
		if (viewportDeltaY === 0) {
			return;
		}
		stopWheelPanAnimation();
		cameraControls.panBy(0, viewportDeltaY, false);
	}

	function setViewportLeftWorld(nextViewportLeft: number): void {
		const cameraState = cameraControls.getState();
		const targetCameraX = -nextViewportLeft * cameraState.zoom;
		const viewportDeltaX = targetCameraX - cameraState.x;
		if (viewportDeltaX === 0) {
			return;
		}
		stopWheelPanAnimation();
		cameraControls.panBy(viewportDeltaX, 0, false);
	}

	function setViewportFromThumbOffset(
		thumbOffsetPx: number,
		metricsOverride?: VerticalScrollbarMetrics,
	): void {
		const metrics = metricsOverride ?? verticalScrollbarMetrics;
		if (!metrics) {
			return;
		}
		if (metrics.scrollableWorldRange <= 0 || metrics.maxThumbTravelPx <= 0) {
			return;
		}

		const clampedThumbOffset = clamp(thumbOffsetPx, 0, metrics.maxThumbTravelPx);
		const thumbProgress = clampedThumbOffset / metrics.maxThumbTravelPx;
		const viewportTop = metrics.rangeTop + thumbProgress * metrics.scrollableWorldRange;
		setViewportTopWorld(viewportTop);
	}

	function setViewportFromHorizontalThumbOffset(
		thumbOffsetPx: number,
		metricsOverride?: HorizontalScrollbarMetrics,
	): void {
		const metrics = metricsOverride ?? horizontalScrollbarMetrics;
		if (!metrics) {
			return;
		}
		if (metrics.scrollableWorldRange <= 0 || metrics.maxThumbTravelPx <= 0) {
			return;
		}

		const clampedThumbOffset = clamp(thumbOffsetPx, 0, metrics.maxThumbTravelPx);
		const thumbProgress = clampedThumbOffset / metrics.maxThumbTravelPx;
		const viewportLeft = metrics.rangeLeft + thumbProgress * metrics.scrollableWorldRange;
		setViewportLeftWorld(viewportLeft);
	}

	function beginVerticalScrollbarDrag(
		pointerId: number,
		pointerStartY: number,
		thumbStartOffsetPx: number,
		metrics: VerticalScrollbarMetrics,
	): void {
		verticalScrollbarDragState = {
			pointerId,
			pointerStartY,
			thumbStartOffsetPx,
			frozenMetrics: { ...metrics },
		};
		dom.verticalScrollbarThumb.classList.add("is-dragging");
	}

	function beginHorizontalScrollbarDrag(
		pointerId: number,
		pointerStartX: number,
		thumbStartOffsetPx: number,
		metrics: HorizontalScrollbarMetrics,
	): void {
		horizontalScrollbarDragState = {
			pointerId,
			pointerStartX,
			thumbStartOffsetPx,
			frozenMetrics: { ...metrics },
		};
		dom.horizontalScrollbarThumb.classList.add("is-dragging");
	}

	function endVerticalScrollbarDrag(pointerId?: number): boolean {
		if (!verticalScrollbarDragState) {
			return false;
		}
		if (typeof pointerId === "number" && verticalScrollbarDragState.pointerId !== pointerId) {
			return false;
		}

		verticalScrollbarDragState = null;
		dom.verticalScrollbarThumb.classList.remove("is-dragging");
		return true;
	}

	function endHorizontalScrollbarDrag(pointerId?: number): boolean {
		if (!horizontalScrollbarDragState) {
			return false;
		}
		if (typeof pointerId === "number" && horizontalScrollbarDragState.pointerId !== pointerId) {
			return false;
		}

		horizontalScrollbarDragState = null;
		dom.horizontalScrollbarThumb.classList.remove("is-dragging");
		return true;
	}

	function hideVerticalScrollbar(): void {
		verticalScrollbarMetrics = null;
		endVerticalScrollbarDrag();
		dom.verticalScrollbar.classList.remove("is-visible");
		dom.verticalScrollbarThumb.style.removeProperty("height");
		dom.verticalScrollbarThumb.style.removeProperty("transform");
	}

	function hideHorizontalScrollbar(): void {
		horizontalScrollbarMetrics = null;
		endHorizontalScrollbarDrag();
		dom.horizontalScrollbar.classList.remove("is-visible");
		dom.horizontalScrollbarThumb.style.removeProperty("width");
		dom.horizontalScrollbarThumb.style.removeProperty("transform");
	}

	function getBoardVerticalBounds(): { top: number; bottom: number } | null {
		if (currentBoard().items.length === 0) {
			return null;
		}

		let top = Number.POSITIVE_INFINITY;
		let bottom = Number.NEGATIVE_INFINITY;
		for (const item of currentBoard().items) {
			const size = getItemFallbackSize(item);
			top = Math.min(top, item.y);
			bottom = Math.max(bottom, item.y + size.height);
		}
		return { top, bottom };
	}

	function getBoardHorizontalBounds(): { left: number; right: number } | null {
		if (currentBoard().items.length === 0) {
			return null;
		}

		let left = Number.POSITIVE_INFINITY;
		let right = Number.NEGATIVE_INFINITY;
		for (const item of currentBoard().items) {
			const size = getItemFallbackSize(item);
			left = Math.min(left, item.x);
			right = Math.max(right, item.x + size.width);
		}
		return { left, right };
	}

	function refreshVerticalScrollbar(): void {
		if (verticalScrollbarDragState) {
			const metrics = verticalScrollbarDragState.frozenMetrics;
			const thumbOffsetPx = getThumbOffsetForViewportTop(
				metrics,
				getViewportTopWorld(),
			);
			dom.verticalScrollbarThumb.style.height = `${metrics.thumbHeightPx}px`;
			dom.verticalScrollbarThumb.style.transform = `translateY(${thumbOffsetPx}px)`;
			dom.verticalScrollbar.classList.add("is-visible");
			return;
		}

		const boardBounds = getBoardVerticalBounds();
		if (!boardBounds) {
			hideVerticalScrollbar();
			return;
		}

		const viewportHeightPx = dom.canvas.clientHeight;
		const trackHeightPx = dom.verticalScrollbar.clientHeight;
		const cameraState = cameraControls.getState();
		if (viewportHeightPx <= 0 || trackHeightPx <= 0 || cameraState.zoom <= 0) {
			hideVerticalScrollbar();
			return;
		}

		const viewportTop = -cameraState.y / cameraState.zoom;
		const viewportHeightWorld = viewportHeightPx / cameraState.zoom;
		const viewportBottom = viewportTop + viewportHeightWorld;
		const hasOffscreenContent =
			boardBounds.top < viewportTop || boardBounds.bottom > viewportBottom;
		if (!hasOffscreenContent) {
			hideVerticalScrollbar();
			return;
		}

		const rangeTop = Math.min(boardBounds.top, viewportTop);
		const rangeBottom = Math.max(boardBounds.bottom, viewportBottom);
		const rangeHeight = Math.max(rangeBottom - rangeTop, viewportHeightWorld);
		const viewportRatio = Math.min(1, viewportHeightWorld / rangeHeight);
		const thumbHeightPx = Math.max(
			VERTICAL_SCROLLBAR_MIN_THUMB_HEIGHT,
			Math.round(trackHeightPx * viewportRatio),
		);

		const maxThumbTravelPx = Math.max(trackHeightPx - thumbHeightPx, 0);
		const scrollableWorldRange = Math.max(rangeHeight - viewportHeightWorld, 0);
		verticalScrollbarMetrics = {
			rangeTop,
			scrollableWorldRange,
			maxThumbTravelPx,
			thumbHeightPx,
		};
		const thumbOffsetPx = getThumbOffsetForViewportTop(verticalScrollbarMetrics, viewportTop);

		dom.verticalScrollbarThumb.style.height = `${thumbHeightPx}px`;
		dom.verticalScrollbarThumb.style.transform = `translateY(${thumbOffsetPx}px)`;
		dom.verticalScrollbar.classList.add("is-visible");
	}

	function refreshHorizontalScrollbar(): void {
		if (horizontalScrollbarDragState) {
			const metrics = horizontalScrollbarDragState.frozenMetrics;
			const thumbOffsetPx = getThumbOffsetForViewportLeft(
				metrics,
				getViewportLeftWorld(),
			);
			dom.horizontalScrollbarThumb.style.width = `${metrics.thumbWidthPx}px`;
			dom.horizontalScrollbarThumb.style.transform = `translateX(${thumbOffsetPx}px)`;
			dom.horizontalScrollbar.classList.add("is-visible");
			return;
		}

		const boardBounds = getBoardHorizontalBounds();
		if (!boardBounds) {
			hideHorizontalScrollbar();
			return;
		}

		const viewportWidthPx = dom.canvas.clientWidth;
		const trackWidthPx = dom.horizontalScrollbar.clientWidth;
		const cameraState = cameraControls.getState();
		if (viewportWidthPx <= 0 || trackWidthPx <= 0 || cameraState.zoom <= 0) {
			hideHorizontalScrollbar();
			return;
		}

		const viewportLeft = -cameraState.x / cameraState.zoom;
		const viewportWidthWorld = viewportWidthPx / cameraState.zoom;
		const viewportRight = viewportLeft + viewportWidthWorld;
		const hasOffscreenContent =
			boardBounds.left < viewportLeft || boardBounds.right > viewportRight;
		if (!hasOffscreenContent) {
			hideHorizontalScrollbar();
			return;
		}

		const rangeLeft = Math.min(boardBounds.left, viewportLeft);
		const rangeRight = Math.max(boardBounds.right, viewportRight);
		const rangeWidth = Math.max(rangeRight - rangeLeft, viewportWidthWorld);
		const viewportRatio = Math.min(1, viewportWidthWorld / rangeWidth);
		const thumbWidthPx = Math.max(
			HORIZONTAL_SCROLLBAR_MIN_THUMB_WIDTH,
			Math.round(trackWidthPx * viewportRatio),
		);

		const maxThumbTravelPx = Math.max(trackWidthPx - thumbWidthPx, 0);
		const scrollableWorldRange = Math.max(rangeWidth - viewportWidthWorld, 0);
		horizontalScrollbarMetrics = {
			rangeLeft,
			scrollableWorldRange,
			maxThumbTravelPx,
			thumbWidthPx,
		};
		const thumbOffsetPx = getThumbOffsetForViewportLeft(
			horizontalScrollbarMetrics,
			viewportLeft,
		);

		dom.horizontalScrollbarThumb.style.width = `${thumbWidthPx}px`;
		dom.horizontalScrollbarThumb.style.transform = `translateX(${thumbOffsetPx}px)`;
		dom.horizontalScrollbar.classList.add("is-visible");
	}

	function scheduleVerticalScrollbarRefresh(): void {
		if (verticalScrollbarAnimationFrame !== null) {
			return;
		}

		verticalScrollbarAnimationFrame = window.requestAnimationFrame(() => {
			verticalScrollbarAnimationFrame = null;
			refreshVerticalScrollbar();
		});
	}

	function scheduleHorizontalScrollbarRefresh(): void {
		if (horizontalScrollbarAnimationFrame !== null) {
			return;
		}

		horizontalScrollbarAnimationFrame = window.requestAnimationFrame(() => {
			horizontalScrollbarAnimationFrame = null;
			refreshHorizontalScrollbar();
		});
	}

	function scheduleCanvasScrollbarsRefresh(): void {
		scheduleVerticalScrollbarRefresh();
		scheduleHorizontalScrollbarRefresh();
	}

	function getDragEventWorldPoint(event: DragPointerLikeEvent): Point | null {
		const clientX =
			typeof event.clientX === "number"
				? event.clientX
				: typeof event.client?.x === "number"
					? event.client.x
					: null;
		const clientY =
			typeof event.clientY === "number"
				? event.clientY
				: typeof event.client?.y === "number"
					? event.client.y
					: null;
		if (clientX === null || clientY === null) {
			return null;
		}
		return getWorldPoint(clientX, clientY);
	}

	function stopWheelPanAnimation(): void {
		cameraControls.stopWheelPanAnimation();
	}

	function queueSmoothWheelPan(viewportDeltaX: number, viewportDeltaY: number): void {
		cameraControls.queueSmoothPan(viewportDeltaX, viewportDeltaY);
	}

	function getWheelPixelDeltas(event: WheelEvent): Point {
		return cameraControls.getWheelPixelDeltas(event);
	}

	function currentBoard(): Board {
		return boardStack[boardStack.length - 1];
	}

	const contextMenuController = createCanvasContextMenu({
		dom: {
			canvas: dom.canvas,
			contextMenu: dom.contextMenu,
			createNoteAction: dom.createNoteAction,
			createGroupAction: dom.createGroupAction,
			createOrganizerAction: dom.createOrganizerAction,
			createImageAction: dom.createImageAction,
			renameGroupAction: dom.renameGroupAction,
			renameOrganizerAction: dom.renameOrganizerAction,
			replaceGroupBgAction: dom.replaceGroupBgAction,
			deleteGroupAction: dom.deleteGroupAction,
			deleteOrganizerAction: dom.deleteOrganizerAction,
			connectNoteAction: dom.connectNoteAction,
			deleteImageAction: dom.deleteImageAction,
			deleteConnectionAction: dom.deleteConnectionAction,
			deleteNoteAction: dom.deleteNoteAction,
			duplicateSelectionAction: dom.duplicateSelectionAction,
			deleteSelectionAction: dom.deleteSelectionAction,
		},
		deps: {
			getViewportPoint,
			viewportToWorldPoint,
			canOpenCanvasMenu,
			findGroup: (groupId) => Boolean(findGroupInCurrentBoard(groupId)),
			findOrganizer: (organizerId) => Boolean(findOrganizerInCurrentBoard(organizerId)),
			findNote: (noteId) => Boolean(findNoteInCurrentBoard(noteId)),
			findImage: (imageId) => Boolean(findImageInCurrentBoard(imageId)),
			hasConnection: (connectionId) =>
				currentBoard().connections.some((connection) => connection.id === connectionId),
			isSelectionContextItem: (itemId) =>
				selectedItemIds.size > 1 && selectedItemIds.has(itemId),
		},
	});

	function closeContextMenu(): void {
		contextMenuController.close();
	}

	function refreshBoardHeader(): void {
		dom.boardBreadcrumbs.replaceChildren();

		for (let index = 0; index < boardStack.length; index += 1) {
			const board = boardStack[index];
			const isCurrent = index === boardStack.length - 1;

			if (index > 0) {
				const separator = document.createElement("span");
				separator.className = "breadcrumbs-separator";
				separator.textContent = "/";
				dom.boardBreadcrumbs.appendChild(separator);
			}

			if (isCurrent) {
				const currentLabel = document.createElement("span");
				currentLabel.className = "breadcrumbs-current";
				currentLabel.textContent = board.title;
				dom.boardBreadcrumbs.appendChild(currentLabel);
				continue;
			}

			const link = document.createElement("button");
			link.type = "button";
			link.className = "breadcrumbs-link";
			link.textContent = board.title;
			link.setAttribute("aria-label", `Go to ${board.title}`);
			link.addEventListener("click", () => {
				boardStack.splice(index + 1);
				renderBoard();
			});
			dom.boardBreadcrumbs.appendChild(link);
		}

		const activeBoardTitle = (currentBoard().title || "Home").trim() || "Home";
		document.title = `Notes | ${activeBoardTitle}`;
	}

	function canOpenCanvasMenu(eventTarget: EventTarget | null): boolean {
		return !(eventTarget instanceof HTMLElement && eventTarget.closest(".item"));
	}

	function findGroupInCurrentBoard(groupId: string): GroupItem | undefined {
		const items = currentBoard().items;
		return items.find(
			(item): item is GroupItem => item.type === "group" && item.id === groupId,
		);
	}

	function findOrganizerInCurrentBoard(organizerId: string): OrganizerItem | undefined {
		const items = currentBoard().items;
		return items.find(
			(item): item is OrganizerItem => item.type === "organizer" && item.id === organizerId,
		);
	}

	function findNoteInCurrentBoard(noteId: string): NoteItem | undefined {
		const items = currentBoard().items;
		return items.find((item): item is NoteItem => item.type === "note" && item.id === noteId);
	}

	function growGroupWidthToFitTitle(
		groupItem: HTMLElement,
		input: HTMLInputElement,
		group: GroupItem,
	): void {
		const measuredText = (input.value || "Untitled group").trim() || "Untitled group";
		const canvas = document.createElement("canvas");
		const context = canvas.getContext("2d");
		if (!context) {
			return;
		}

		const inputStyles = window.getComputedStyle(input);
		context.font = `${inputStyles.fontStyle} ${inputStyles.fontVariant} ${inputStyles.fontWeight} ${inputStyles.fontSize} ${inputStyles.fontFamily}`;
		let textWidth = context.measureText(measuredText).width;
		const letterSpacing = parseFloat(inputStyles.letterSpacing);
		if (!Number.isNaN(letterSpacing)) {
			textWidth += Math.max(0, measuredText.length - 1) * letterSpacing;
		}

		const styles = window.getComputedStyle(groupItem);
		const horizontalPadding =
			parseFloat(styles.paddingLeft) +
			parseFloat(styles.paddingRight) +
			parseFloat(styles.borderLeftWidth) +
			parseFloat(styles.borderRightWidth);
		const minimumWidth = groupItem.classList.contains("is-editing")
			? GROUP_WIDTH
			: (group.width ?? GROUP_WIDTH);
		const requiredWidth = Math.max(minimumWidth, Math.ceil(textWidth + horizontalPadding + 2));
		if (!group.width || requiredWidth !== group.width) {
			group.width = requiredWidth;
			groupItem.style.width = `${group.width}px`;
		}
	}

	function reflowContainingOrganizer(item: ContainableItem): void {
		if (!item.parentOrganizerId) {
			return;
		}

		layoutOrganizerItems(item.parentOrganizerId);
		renderConnections();
		refreshConnectionPreview();
	}

	function findImageInCurrentBoard(imageId: string): ImageItem | undefined {
		const items = currentBoard().items;
		return items.find((item): item is ImageItem => item.type === "image" && item.id === imageId);
	}

	function resolveOrganizerForDroppedItem(
		item: ContainableItem,
		itemElement: HTMLElement,
	): OrganizerItem | null {
		const center = getElementCenter(itemElement);
		return resolveOrganizerForPoint(center, item.id);
	}

	function resolveOrganizerForPoint(
		point: Point,
		ignoreItemId?: string,
	): OrganizerItem | null {
		return resolveOrganizerForPointImpl(
			point,
			currentBoard(),
			ORGANIZER_HEADER_HEIGHT,
			ignoreItemId,
		);
	}

	function clampInsideOrganizer(
		item: ContainableItem,
		itemElement: HTMLElement,
		organizer: OrganizerItem,
	): void {
		const bounds = getOrganizerBodyBoundsImpl(organizer, ORGANIZER_HEADER_HEIGHT);
		const itemWidth = itemElement.offsetWidth || NOTE_WIDTH;
		const itemHeight = itemElement.offsetHeight || NOTE_HEIGHT;
		const maxX = Math.max(bounds.left, bounds.right - itemWidth);
		const maxY = Math.max(bounds.top, bounds.bottom - itemHeight);
		item.x = Math.min(Math.max(item.x, bounds.left), maxX);
		item.y = Math.min(Math.max(item.y, bounds.top), maxY);
		itemElement.style.left = `${item.x}px`;
		itemElement.style.top = `${item.y}px`;
	}

	function layoutOrganizerItems(organizerId: string): void {
		layoutOrganizerItemsImpl({
			board: currentBoard(),
			organizerId,
			getElement: (id) => itemElements.get(id),
			getItemFallbackSize,
			headerHeight: ORGANIZER_HEADER_HEIGHT,
		});
	}

	function canConnectItem(item: CanvasItem): boolean {
		return item.type === "note" || item.type === "image";
	}

	function beginConnectionFromItem(itemId: string): void {
		connectionDraft = { fixedItemId: itemId };
		const sourceElement = itemElements.get(itemId);
		connectionPreviewMousePoint = sourceElement ? getElementCenter(sourceElement) : null;
		closeContextMenu();
		refreshConnectionPreview();
	}

	function hideTextToolbar(): void {
		textToolbarController.hide();
	}

	function positionTextToolbar(editor: HTMLElement): void {
		textToolbarController.positionToolbar(editor);
	}

	function refreshBoldButtonState(): void {
		textToolbarController.refreshBoldButtonState();
	}

	function syncEditorTypingBold(desiredBold: boolean): void {
		textToolbarController.syncEditorTypingBold(desiredBold);
	}

	function showTextToolbarFor(editor: HTMLElement, note: NoteItem): void {
		textToolbarController.showFor(editor, note);
	}

	function placeCaretNearPoint(editor: HTMLElement, clientX: number, clientY: number): void {
		textToolbarController.placeCaretNearPoint(editor, clientX, clientY);
	}

	function normalizeRichEditorContent(editor: HTMLElement): void {
		textToolbarController.normalizeRichEditorContent(editor);
	}

	function getSnapTargetCenters(item: CanvasItem, excludedItemIds: Set<string>): Point[] {
		const centers: Point[] = [];
		const draggingOutsideOrganizer =
			item.type === "organizer" || (isContainableItem(item) && !item.parentOrganizerId);
		for (const [otherItemId, element] of itemElements.entries()) {
			if (otherItemId === item.id || excludedItemIds.has(otherItemId)) {
				continue;
			}

			const otherItem = currentBoard().items.find((candidate) => candidate.id === otherItemId);
			if (!otherItem) {
				continue;
			}
			if (
				draggingOutsideOrganizer &&
				isContainableItem(otherItem) &&
				Boolean(otherItem.parentOrganizerId)
			) {
				continue;
			}
			centers.push(getElementCenter(element));
		}

		return centers;
	}

	function getSnappedDragDelta(
		item: CanvasItem,
		element: HTMLElement,
		proposedDx: number,
		proposedDy: number,
		excludedItemIds: Set<string>,
	): { dx: number; dy: number; snapX: number | null; snapY: number | null } {
		const snapTargets = getSnapTargetCenters(item, excludedItemIds);
		if (snapTargets.length === 0) {
			return { dx: proposedDx, dy: proposedDy, snapX: null, snapY: null };
		}

		const currentCenter = getElementCenter(element);
		const proposedCenter = {
			x: currentCenter.x + proposedDx,
			y: currentCenter.y + proposedDy,
		};

		let bestSnapDx: number | null = null;
		let bestSnapDy: number | null = null;
		let snapX: number | null = null;
		let snapY: number | null = null;

		for (const targetCenter of snapTargets) {
			const xDelta = targetCenter.x - proposedCenter.x;
			if (
				Math.abs(xDelta) <= DRAG_SNAP_DISTANCE &&
				(bestSnapDx === null || Math.abs(xDelta) < Math.abs(bestSnapDx))
			) {
				bestSnapDx = xDelta;
				snapX = targetCenter.x;
			}

			const yDelta = targetCenter.y - proposedCenter.y;
			if (
				Math.abs(yDelta) <= DRAG_SNAP_DISTANCE &&
				(bestSnapDy === null || Math.abs(yDelta) < Math.abs(bestSnapDy))
			) {
				bestSnapDy = yDelta;
				snapY = targetCenter.y;
			}
		}

		return {
			dx: proposedDx + (bestSnapDx ?? 0),
			dy: proposedDy + (bestSnapDy ?? 0),
			snapX,
			snapY,
		};
	}

	function clearConnectionPreview(): void {
		connectionDraft = null;
		connectionPreviewMousePoint = null;
		dom.connectionPreview.hidden = true;
		dom.connectionPreview.style.display = "none";
		dom.connectionPreview.setAttribute("visibility", "hidden");
	}

	function refreshSelectedItemUI(): void {
		selectionControls.refreshSelectedItemUI(itemElements);
	}

	function setSingleSelectedItem(id: string | null): void {
		selectionControls.setSingleSelectedItem(itemElements, id);
	}

	function setSelectedItems(ids: Set<string>): void {
		selectionControls.setSelectedItems(itemElements, ids);
	}

	function stopMarqueeSelection(): void {
		selectionControls.stopMarqueeSelection();
	}

	function hideSnapGuides(): void {
		selectionControls.hideSnapGuides();
	}

	function showSnapGuides(x: number | null, y: number | null): void {
		selectionControls.showSnapGuides(x, y, worldToViewportPoint);
	}

	function setActiveDropTargetOrganizer(organizerId: string | null): void {
		if (activeDropTargetOrganizerId === organizerId) {
			return;
		}

		if (activeDropTargetOrganizerId) {
			const previous = itemElements.get(activeDropTargetOrganizerId);
			previous?.classList.remove("is-drop-target");
		}

		activeDropTargetOrganizerId = organizerId;
		if (activeDropTargetOrganizerId) {
			const next = itemElements.get(activeDropTargetOrganizerId);
			next?.classList.add("is-drop-target");
		}
	}

	function clearOrganizerInsertPreview(): void {
		if (!activeOrganizerInsertPreview) {
			return;
		}

		const organizerElement = itemElements.get(activeOrganizerInsertPreview.organizerId);
		if (organizerElement) {
			organizerElement.classList.remove("is-insert-preview");
			organizerElement.style.removeProperty("--organizer-insert-preview-y");
		}

		activeOrganizerInsertPreview = null;
	}

	function setOrganizerInsertPreview(
		organizerId: string,
		insertIndex: number,
		lineOffsetY: number,
	): void {
		if (
			activeOrganizerInsertPreview &&
			activeOrganizerInsertPreview.organizerId !== organizerId
		) {
			const previous = itemElements.get(activeOrganizerInsertPreview.organizerId);
			if (previous) {
				previous.classList.remove("is-insert-preview");
				previous.style.removeProperty("--organizer-insert-preview-y");
			}
		}

		const organizerElement = itemElements.get(organizerId);
		if (!organizerElement) {
			activeOrganizerInsertPreview = null;
			return;
		}

		organizerElement.classList.add("is-insert-preview");
		organizerElement.style.setProperty("--organizer-insert-preview-y", `${lineOffsetY}px`);
		activeOrganizerInsertPreview = { organizerId, insertIndex };
	}

	function getOrganizerContainedItemBounds(
		organizerId: string,
	): OrganizerContainedItemBounds[] {
		return currentBoard().items
			.filter(
				(candidate): candidate is ContainableItem =>
					isContainableItem(candidate) && candidate.parentOrganizerId === organizerId,
			)
			.map((item) => {
				const element = itemElements.get(item.id);
				const fallbackSize = getItemFallbackSize(item);
				return {
					itemId: item.id,
					top: element?.offsetTop ?? item.y,
					height: element?.offsetHeight ?? fallbackSize.height,
				};
			});
	}

	function resolveOrganizerInsertPreview(
		organizer: OrganizerItem,
		movedItemId: string,
		pointerY: number,
	): { insertIndex: number; lineOffsetY: number } {
		const itemBounds = getOrganizerContainedItemBounds(organizer.id);
		const insertIndex = getOrganizerVerticalInsertIndex({
			pointerY,
			itemBounds,
			excludeItemId: movedItemId,
		});
		const sortedBounds = itemBounds
			.filter((candidate) => candidate.itemId !== movedItemId)
			.sort((left, right) => left.top - right.top);
		const organizerBodyBounds = getOrganizerBodyBoundsImpl(organizer, ORGANIZER_HEADER_HEIGHT);
		let lineWorldY = organizerBodyBounds.top;
		if (insertIndex <= 0 || sortedBounds.length === 0) {
			lineWorldY = organizerBodyBounds.top;
		} else if (insertIndex >= sortedBounds.length) {
			const last = sortedBounds[sortedBounds.length - 1];
			lineWorldY = last.top + last.height + ORGANIZER_GRID_SIZE;
		} else {
			const previous = sortedBounds[insertIndex - 1];
			const next = sortedBounds[insertIndex];
			const previousBottom = previous.top + previous.height;
			lineWorldY = previousBottom + (next.top - previousBottom) / 2;
		}

		const minimumLineOffsetY = organizerBodyBounds.top - organizer.y;
		const maximumLineOffsetY = organizer.height - ORGANIZER_BODY_INSET;
		const lineOffsetY = Math.min(
			Math.max(lineWorldY - organizer.y, minimumLineOffsetY),
			maximumLineOffsetY,
		);
		return { insertIndex, lineOffsetY };
	}

	const itemActions = createItemActions({
		getBoard: currentBoard,
		selectedItemIds,
		clearConnectionDraftForItem: (itemId) => {
			if (connectionDraft?.fixedItemId === itemId) {
				clearConnectionPreview();
			}
		},
		layoutOrganizerItems,
	});

	function removeNoteById(noteId: string): boolean {
		return itemActions.removeNoteById(noteId);
	}

	function removeGroupById(groupId: string): boolean {
		return itemActions.removeGroupById(groupId);
	}

	function removeImageById(imageId: string): boolean {
		return itemActions.removeImageById(imageId);
	}

	function removeOrganizerById(organizerId: string): boolean {
		return itemActions.removeOrganizerById(organizerId);
	}

	function deleteSelectedItems(): boolean {
		return itemActions.deleteSelectedItems();
	}

	function deleteItemsByIds(itemIds: Set<string>): boolean {
		return itemActions.deleteItemsByIds(itemIds);
	}

	function duplicateItemsByIds(itemIds: Set<string>): boolean {
		return itemActions.duplicateItemsByIds(itemIds);
	}

	function renderConnections(): void {
		const board = currentBoard();
		board.connections = renderConnectionsLayer({
			connections: board.connections,
			itemElements,
			connectionsPermanent: dom.connectionsPermanent,
			svgNs: SVG_NS,
			markerEnd: "url(#connection-arrowhead)",
		});
		scheduleCanvasScrollbarsRefresh();
	}

	function refreshConnectionPreview(): void {
		if (!connectionDraft || !connectionPreviewMousePoint) {
			dom.connectionPreview.hidden = true;
			dom.connectionPreview.style.display = "none";
			dom.connectionPreview.setAttribute("visibility", "hidden");
			return;
		}

		const fixedElement = itemElements.get(connectionDraft.fixedItemId);
		if (!fixedElement) {
			clearConnectionPreview();
			return;
		}

		const fixedAnchor = getClosestEdgeAnchor(fixedElement, connectionPreviewMousePoint);
		dom.connectionPreview.setAttribute("x1", String(fixedAnchor.x));
		dom.connectionPreview.setAttribute("y1", String(fixedAnchor.y));
		dom.connectionPreview.setAttribute("x2", String(connectionPreviewMousePoint.x));
		dom.connectionPreview.setAttribute("y2", String(connectionPreviewMousePoint.y));
		dom.connectionPreview.setAttribute("marker-end", "url(#connection-arrowhead)");
		dom.connectionPreview.hidden = false;
		dom.connectionPreview.style.display = "inline";
		dom.connectionPreview.setAttribute("visibility", "visible");
	}

	function clearBrowserSelection(): void {
		const selection = window.getSelection();
		if (selection) {
			selection.removeAllRanges();
		}
	}

	function exitInlineEditMode(
		container: HTMLElement,
		input: HTMLInputElement | HTMLTextAreaElement,
	): void {
		input.selectionStart = 0;
		input.selectionEnd = 0;
		input.disabled = true;
		container.classList.remove("is-editing");
		clearBrowserSelection();
	}

	function startGroupEditingById(groupId: string): void {
		for (const candidate of dom.canvas.querySelectorAll(".group-item")) {
			if (!(candidate instanceof HTMLElement)) {
				continue;
			}
			if (candidate.dataset.itemId !== groupId) {
				continue;
			}

			const input = candidate.querySelector("input");
			if (!(input instanceof HTMLInputElement)) {
				return;
			}

			candidate.classList.add("is-editing");
			input.disabled = false;
			input.focus();
			input.select();
			return;
		}
	}

	function startOrganizerEditingById(organizerId: string): void {
		for (const candidate of dom.canvas.querySelectorAll(".organizer-item")) {
			if (!(candidate instanceof HTMLElement)) {
				continue;
			}
			if (candidate.dataset.itemId !== organizerId) {
				continue;
			}

			const input = candidate.querySelector(".organizer-header input");
			if (!(input instanceof HTMLInputElement)) {
				return;
			}

			candidate.classList.add("is-editing");
			input.disabled = false;
			input.focus();
			input.select();
			return;
		}
	}

	function makeDraggable(element: HTMLElement, item: CanvasItem): void {
		let draggedIds: string[] = [item.id];
		let draggedOrganizerIds = new Set<string>();
		let snapExcludedIds = new Set<string>();
		let lastDragPointerWorld: Point | null = null;

		interact(element).draggable({
			ignoreFrom:
				"input, textarea, [contenteditable='true'], .item-resize-handle",
			listeners: {
				start() {
					closeContextMenu();
					hideSnapGuides();
					setActiveDropTargetOrganizer(null);
					clearOrganizerInsertPreview();
					lastDragPointerWorld = null;
					draggedIds =
						selectedItemIds.size > 1 && selectedItemIds.has(item.id)
							? Array.from(selectedItemIds)
							: [item.id];
					draggedOrganizerIds = new Set(
						draggedIds.filter((id) =>
							currentBoard().items.some(
								(candidate) => candidate.type === "organizer" && candidate.id === id,
							),
						),
					);
					snapExcludedIds = new Set(draggedIds);
					for (const organizerId of draggedOrganizerIds) {
						for (const candidate of currentBoard().items) {
							if (
								isContainableItem(candidate) &&
								candidate.parentOrganizerId === organizerId
							) {
								snapExcludedIds.add(candidate.id);
							}
						}
					}
				},
				move(event) {
					if (!(event.target instanceof HTMLElement)) {
						return;
					}

					const worldDelta = {
						x:
							viewportToWorldPoint({ x: event.dx, y: event.dy }).x -
							viewportToWorldPoint({ x: 0, y: 0 }).x,
						y:
							viewportToWorldPoint({ x: event.dx, y: event.dy }).y -
							viewportToWorldPoint({ x: 0, y: 0 }).y,
					};
					let appliedDx = worldDelta.x;
					let appliedDy = worldDelta.y;
					const pointerWorld = getDragEventWorldPoint(event as DragPointerLikeEvent);
					if (pointerWorld) {
						lastDragPointerWorld = pointerWorld;
					}

					const draggedItems: Array<{ data: CanvasItem; element: HTMLElement }> = [];
					for (const id of draggedIds) {
						const data = currentBoard().items.find((candidate) => candidate.id === id);
						const selectedElement = itemElements.get(id);
						if (!data || !selectedElement) {
							continue;
						}

						draggedItems.push({ data, element: selectedElement });
					}

					if (draggedItems.length === 0) {
						hideSnapGuides();
						setActiveDropTargetOrganizer(null);
						clearOrganizerInsertPreview();
						return;
					}

					const primaryDragged = draggedItems.length === 1 ? draggedItems[0] : null;
					const hoveredDropOrganizer =
						primaryDragged && isContainableItem(primaryDragged.data)
							? pointerWorld && primaryDragged.data.id === item.id
								? resolveOrganizerForPoint(pointerWorld, primaryDragged.data.id)
								: resolveOrganizerForPoint(
										{
											x:
												primaryDragged.element.offsetLeft +
												primaryDragged.element.offsetWidth / 2 +
												appliedDx,
											y:
												primaryDragged.element.offsetTop +
												primaryDragged.element.offsetHeight / 2 +
												appliedDy,
										},
										primaryDragged.data.id,
									)
							: null;
					setActiveDropTargetOrganizer(hoveredDropOrganizer?.id ?? null);
					if (
						primaryDragged &&
						isContainableItem(primaryDragged.data) &&
						hoveredDropOrganizer
					) {
						const previewPointerY =
							pointerWorld?.y ??
							(primaryDragged.element.offsetTop +
								primaryDragged.element.offsetHeight / 2 +
								appliedDy);
						const preview = resolveOrganizerInsertPreview(
							hoveredDropOrganizer,
							primaryDragged.data.id,
							previewPointerY,
						);
						setOrganizerInsertPreview(
							hoveredDropOrganizer.id,
							preview.insertIndex,
							preview.lineOffsetY,
						);
					} else {
						clearOrganizerInsertPreview();
					}
					const singleDraggedItem = draggedItems.length === 1 ? draggedItems[0].data : null;
					const isOrganizerManagedItem =
						singleDraggedItem &&
						isContainableItem(singleDraggedItem) &&
						Boolean(singleDraggedItem.parentOrganizerId);
					if (
						draggedItems.length === 1 &&
						!isOrganizerManagedItem &&
						!hoveredDropOrganizer
					) {
						const snapped = getSnappedDragDelta(
							draggedItems[0].data,
							draggedItems[0].element,
							appliedDx,
							appliedDy,
							snapExcludedIds,
						);
						appliedDx = snapped.dx;
						appliedDy = snapped.dy;
						showSnapGuides(snapped.snapX, snapped.snapY);
					} else {
						hideSnapGuides();
					}

					for (const dragged of draggedItems) {
						dragged.data.x += appliedDx;
						dragged.data.y += appliedDy;
						dragged.element.style.left = `${dragged.data.x}px`;
						dragged.element.style.top = `${dragged.data.y}px`;
					}
					if (draggedOrganizerIds.size > 0) {
						for (const candidate of currentBoard().items) {
							if (!isContainableItem(candidate) || !candidate.parentOrganizerId) {
								continue;
							}
							if (!draggedOrganizerIds.has(candidate.parentOrganizerId)) {
								continue;
							}
							if (draggedIds.includes(candidate.id)) {
								continue;
							}
							const childElement = itemElements.get(candidate.id);
							if (!childElement) {
								continue;
							}
							candidate.x += appliedDx;
							candidate.y += appliedDy;
							childElement.style.left = `${candidate.x}px`;
							childElement.style.top = `${candidate.y}px`;
						}
					}
					for (const dragged of draggedItems) {
						if (!isContainableItem(dragged.data) || !dragged.data.parentOrganizerId) {
							continue;
						}
						const hoveredOrganizer =
							pointerWorld && dragged.data.id === item.id
								? resolveOrganizerForPoint(pointerWorld, dragged.data.id)
								: resolveOrganizerForDroppedItem(dragged.data, dragged.element);
						if (
							!hoveredOrganizer ||
							hoveredOrganizer.id !== dragged.data.parentOrganizerId
						) {
							continue;
						}
						clampInsideOrganizer(dragged.data, dragged.element, hoveredOrganizer);
					}
					renderConnections();
					refreshConnectionPreview();
				},
				end(event) {
					const pointerWorld =
						getDragEventWorldPoint(event as DragPointerLikeEvent) ?? lastDragPointerWorld;
					const board = currentBoard();
					const affectedOrganizerIds = new Set<string>();
					const isSingleContainableDrag = draggedIds.length === 1 && isContainableItem(item);
					const pendingMultiInsertions = new Map<
						string,
						Array<{ itemId: string; sortY: number }>
					>();
					for (const movedId of draggedIds) {
						const movedItem = board.items.find((candidate) => candidate.id === movedId);
						const movedElement = itemElements.get(movedId);
						if (!movedItem || !movedElement || !isContainableItem(movedItem)) {
							continue;
						}

						const previousOrganizerId = movedItem.parentOrganizerId;
						if (previousOrganizerId) {
							affectedOrganizerIds.add(previousOrganizerId);
						}
						const organizer =
							pointerWorld && movedItem.id === item.id
								? resolveOrganizerForPoint(pointerWorld, movedItem.id)
								: resolveOrganizerForDroppedItem(movedItem, movedElement);
						if (organizer) {
							movedItem.parentOrganizerId = organizer.id;
							if (isSingleContainableDrag && movedItem.id === item.id) {
								const preview =
									activeOrganizerInsertPreview?.organizerId === organizer.id
										? activeOrganizerInsertPreview
										: resolveOrganizerInsertPreview(
												organizer,
												movedItem.id,
												pointerWorld?.y ??
													movedElement.offsetTop + movedElement.offsetHeight / 2,
											);
								moveContainedItemToOrganizerIndex({
									board,
									organizerId: organizer.id,
									itemId: movedItem.id,
									insertIndex: preview.insertIndex,
								});
							} else if (previousOrganizerId !== organizer.id) {
								if (isSingleContainableDrag) {
									moveContainedItemToOrganizerIndex({
										board,
										organizerId: organizer.id,
										itemId: movedItem.id,
										insertIndex: Number.MAX_SAFE_INTEGER,
									});
								} else {
									const existing = pendingMultiInsertions.get(organizer.id) ?? [];
									existing.push({
										itemId: movedItem.id,
										sortY: movedElement.offsetTop + movedElement.offsetHeight / 2,
									});
									pendingMultiInsertions.set(organizer.id, existing);
								}
							}
							affectedOrganizerIds.add(organizer.id);
						} else if (previousOrganizerId) {
							delete movedItem.parentOrganizerId;
						}
					}
					if (!isSingleContainableDrag) {
						for (const [organizerId, entries] of pendingMultiInsertions) {
							entries.sort((left, right) => left.sortY - right.sortY);
							for (const entry of entries) {
								moveContainedItemToOrganizerIndex({
									board,
									organizerId,
									itemId: entry.itemId,
									insertIndex: Number.MAX_SAFE_INTEGER,
								});
							}
						}
					}
					for (const organizerId of affectedOrganizerIds) {
						layoutOrganizerItems(organizerId);
					}
					renderConnections();
					refreshConnectionPreview();
					hideSnapGuides();
					setActiveDropTargetOrganizer(null);
					clearOrganizerInsertPreview();
				},
			},
		});
	}

	function makeResizableNote(element: HTMLElement, item: NoteItem): void {
		interact(element).resizable({
			edges: { right: ".item-resize-handle", bottom: ".item-resize-handle" },
			listeners: {
				start() {
					closeContextMenu();
				},
				move(event) {
					const width = Math.max(170, event.rect.width);
					const height = Math.max(46, event.rect.height);
					const editor = element.querySelector(".note-editor");
					const noteStyles = window.getComputedStyle(element);
					const verticalPadding =
						parseFloat(noteStyles.paddingTop) + parseFloat(noteStyles.paddingBottom);
					const contentHeight =
						editor instanceof HTMLElement ? editor.scrollHeight : NOTE_HEIGHT;
					const naturalHeight = Math.max(46, Math.ceil(contentHeight + verticalPadding));
					item.width = width;
					if (height < naturalHeight) {
						item.height = height;
						item.minHeight = 46;
					} else {
						item.height = null;
						item.minHeight = height;
					}
					element.style.width = `${item.width}px`;
					if (item.height === null) {
						element.style.removeProperty("height");
						element.style.minHeight = `${Math.max(46, item.minHeight ?? NOTE_HEIGHT)}px`;
						element.classList.remove("is-height-locked");
					} else {
						element.style.height = `${item.height}px`;
						element.style.minHeight = "46px";
						element.classList.add("is-height-locked");
					}
					reflowContainingOrganizer(item);
					renderConnections();
					refreshConnectionPreview();
				},
			},
		});
	}

	function makeResizableImage(element: HTMLElement, item: ImageItem): void {
		interact(element).resizable({
			edges: { right: ".item-resize-handle", bottom: ".item-resize-handle" },
			listeners: {
				start() {
					closeContextMenu();
				},
				move(event) {
					const width = Math.max(100, event.rect.width);
					const height = Math.max(80, event.rect.height);
					item.width = width;
					item.height = height;
					element.style.width = `${item.width}px`;
					element.style.height = `${item.height}px`;
					refreshImageResizeHandleContrast(element);
					reflowContainingOrganizer(item);
					renderConnections();
					refreshConnectionPreview();
				},
			},
		});
	}

	const noteItemRenderDeps: NoteItemRenderDeps = {
		normalizeRichEditorContent,
		reflowContainingOrganizer,
		renderConnections,
		refreshConnectionPreview,
		positionTextToolbar,
		refreshBoldButtonState,
		showTextToolbarFor,
		placeCaretNearPoint,
		syncEditorTypingBold,
		clearBrowserSelection,
		hideTextToolbar,
	};

	const groupItemRenderDeps: GroupItemRenderDeps = {
		growGroupWidthToFitTitle,
		reflowContainingOrganizer,
		refreshBoardHeader,
		exitInlineEditMode,
		openBoard: (group) => {
			boardStack.push(group.board);
			renderBoard();
		},
	};

	const organizerItemRenderDeps: OrganizerItemRenderDeps = {
		exitInlineEditMode,
		headerHeight: ORGANIZER_HEADER_HEIGHT,
	};

	function renderItem(item: CanvasItem, focusInput = false): void {
		let element: HTMLElement;

		if (item.type === "note") {
			element = createNoteItemElement(item, focusInput, noteItemRenderDeps);
		} else if (item.type === "group") {
			element = createGroupItemElement(item, focusInput, groupItemRenderDeps);
		} else if (item.type === "organizer") {
			element = createOrganizerItemElement(item, focusInput, organizerItemRenderDeps);
		} else {
			element = createImageItemElement(item);
		}

		element.dataset.itemId = item.id;
		element.dataset.itemType = item.type;
		element.style.left = `${item.x}px`;
		element.style.top = `${item.y}px`;
		if (focusInput) {
			element.classList.add("is-spawning");
			window.setTimeout(() => {
				element.classList.remove("is-spawning");
			}, 260);
		}
		dom.itemsLayer.appendChild(element);
		itemElements.set(item.id, element);
		if (item.type === "note") {
			noteElements.set(item.id, element);
		}
		makeDraggable(element, item);
		if (item.type === "note") {
			makeResizableNote(element, item);
		}
		if (item.type === "image") {
			makeResizableImage(element, item);
		}
		scheduleCanvasScrollbarsRefresh();
	}

	function renderBoard(): void {
		closeContextMenu();
		hideTextToolbar();
		clearOrganizerInsertPreview();
		setActiveDropTargetOrganizer(null);
		noteElements.clear();
		itemElements.clear();
		for (const element of dom.canvas.querySelectorAll(".item")) {
			element.remove();
		}
		for (const item of currentBoard().items.filter((candidate) => candidate.type === "organizer")) {
			renderItem(item);
		}
		for (const item of currentBoard().items.filter((candidate) => candidate.type !== "organizer")) {
			renderItem(item);
		}
		for (const organizer of currentBoard().items.filter(
			(candidate): candidate is OrganizerItem => candidate.type === "organizer",
		)) {
			layoutOrganizerItems(organizer.id);
		}
		renderConnections();
		refreshConnectionPreview();
		refreshSelectedItemUI();
		refreshBoardHeader();
		applyCameraTransform();
	}

	function createNoteAt(positionX: number, positionY: number): void {
		const note = itemActions.createNoteAt(positionX, positionY);
		renderItem(note, true);
	}

	function createGroupAt(positionX: number, positionY: number): void {
		const group = itemActions.createGroupAt(positionX, positionY);
		renderItem(group, true);
	}

	function createOrganizerAt(positionX: number, positionY: number): void {
		const organizer = itemActions.createOrganizerAt(positionX, positionY);
		renderItem(organizer, true);
	}

	function pickImageFile(): Promise<File | null> {
		return new Promise((resolve) => {
			const picker = document.createElement("input");
			picker.type = "file";
			picker.accept = "image/*";
			picker.style.display = "none";
			document.body.appendChild(picker);

			const cleanup = () => {
				picker.remove();
			};

			picker.addEventListener("change", () => {
				const file = picker.files?.[0] ?? null;
				cleanup();
				resolve(file);
			});

			picker.addEventListener("cancel", () => {
				cleanup();
				resolve(null);
			});

			picker.click();
		});
	}

	async function createImageAt(positionX: number, positionY: number): Promise<void> {
		const file = await pickImageFile();
		if (!file || !file.type.startsWith("image/")) {
			return;
		}

		const dataUrl = await new Promise<string | null>((resolve) => {
			const reader = new FileReader();
			reader.onload = () => {
				resolve(typeof reader.result === "string" ? reader.result : null);
			};
			reader.onerror = () => resolve(null);
			reader.readAsDataURL(file);
		});
		if (!dataUrl) {
			return;
		}

		const initialSize = await new Promise<{ width: number; height: number }>((resolve) => {
			const image = new Image();
			image.onload = () => {
				const maxWidth = 360;
				const maxHeight = 260;
				const widthRatio = maxWidth / image.naturalWidth;
				const heightRatio = maxHeight / image.naturalHeight;
				const ratio = Math.min(1, widthRatio, heightRatio);
				resolve({
					width: Math.max(100, Math.round(image.naturalWidth * ratio)),
					height: Math.max(80, Math.round(image.naturalHeight * ratio)),
				});
			};
			image.onerror = () => resolve({ width: 220, height: 140 });
			image.src = dataUrl;
		});

		const imageItem: ImageItem = {
			id: createId(),
			type: "image",
			x: positionX - initialSize.width / 2,
			y: positionY - initialSize.height / 2,
			src: dataUrl,
			width: initialSize.width,
			height: initialSize.height,
		};
		currentBoard().items.push(imageItem);
		renderItem(imageItem, true);
	}

	dom.canvas.addEventListener("dblclick", (event) => {
		const target = event.target instanceof HTMLElement ? event.target : null;
		if (target && (target.closest("#text-toolbar") || target.closest("#context-menu"))) {
			return;
		}

		if (!canOpenCanvasMenu(event.target)) {
			return;
		}

		const worldPoint = getWorldPoint(event.clientX, event.clientY);
		closeContextMenu();
		createNoteAt(worldPoint.x, worldPoint.y);
	});

	dom.canvas.addEventListener("contextmenu", (event) => {
		contextMenuController.handleContextMenuEvent(event);
	});

	document.addEventListener("pointermove", (event) => {
		if (!connectionDraft) {
			return;
		}

		connectionPreviewMousePoint = getWorldPoint(event.clientX, event.clientY);
		refreshConnectionPreview();
	});

	dom.canvas.addEventListener("mousedown", (event) => {
		if (event.button === 1) {
			event.preventDefault();
		}
	});

	dom.canvas.addEventListener("auxclick", (event) => {
		if (event.button === 1) {
			event.preventDefault();
		}
	});

	dom.verticalScrollbar.addEventListener("pointerdown", (event) => {
		if (
			event.button !== 0 ||
			!verticalScrollbarMetrics ||
			horizontalScrollbarDragState ||
			verticalScrollbarDragState
		) {
			return;
		}

		event.preventDefault();
		event.stopPropagation();
		const scrollbarRect = dom.verticalScrollbar.getBoundingClientRect();
		const pointerOffsetY = clamp(
			event.clientY - scrollbarRect.top,
			0,
			scrollbarRect.height,
		);

		let thumbStartOffsetPx = getThumbOffsetForViewportTop(
			verticalScrollbarMetrics,
			getViewportTopWorld(),
		);
		const target = event.target instanceof HTMLElement ? event.target : null;
		const hitThumb =
			target instanceof HTMLElement &&
			target.closest("#canvas-vertical-scrollbar-thumb");
		if (!hitThumb) {
			thumbStartOffsetPx = clamp(
				pointerOffsetY - verticalScrollbarMetrics.thumbHeightPx / 2,
				0,
				verticalScrollbarMetrics.maxThumbTravelPx,
			);
			setViewportFromThumbOffset(thumbStartOffsetPx);
		}

		beginVerticalScrollbarDrag(
			event.pointerId,
			event.clientY,
			thumbStartOffsetPx,
			verticalScrollbarMetrics,
		);
	});

	dom.horizontalScrollbar.addEventListener("pointerdown", (event) => {
		if (
			event.button !== 0 ||
			!horizontalScrollbarMetrics ||
			horizontalScrollbarDragState ||
			verticalScrollbarDragState
		) {
			return;
		}

		event.preventDefault();
		event.stopPropagation();
		const scrollbarRect = dom.horizontalScrollbar.getBoundingClientRect();
		const pointerOffsetX = clamp(
			event.clientX - scrollbarRect.left,
			0,
			scrollbarRect.width,
		);

		let thumbStartOffsetPx = getThumbOffsetForViewportLeft(
			horizontalScrollbarMetrics,
			getViewportLeftWorld(),
		);
		const target = event.target instanceof HTMLElement ? event.target : null;
		const hitThumb =
			target instanceof HTMLElement &&
			target.closest("#canvas-horizontal-scrollbar-thumb");
		if (!hitThumb) {
			thumbStartOffsetPx = clamp(
				pointerOffsetX - horizontalScrollbarMetrics.thumbWidthPx / 2,
				0,
				horizontalScrollbarMetrics.maxThumbTravelPx,
			);
			setViewportFromHorizontalThumbOffset(thumbStartOffsetPx);
		}

		beginHorizontalScrollbarDrag(
			event.pointerId,
			event.clientX,
			thumbStartOffsetPx,
			horizontalScrollbarMetrics,
		);
	});

	dom.canvas.addEventListener("pointerdown", (event) => {
		if (event.button !== 1) {
			return;
		}

		event.preventDefault();
		stopWheelPanAnimation();
		cameraControls.beginMiddlePan(event.pointerId, event.clientX, event.clientY);
		closeContextMenu();
		hideSnapGuides();
		setActiveDropTargetOrganizer(null);
		stopMarqueeSelection();
		dom.canvas.setPointerCapture(event.pointerId);
	});

	document.addEventListener("pointermove", (event) => {
		if (
			verticalScrollbarDragState &&
			event.pointerId === verticalScrollbarDragState.pointerId
		) {
			const metrics = verticalScrollbarDragState.frozenMetrics;
			const dragDeltaY = event.clientY - verticalScrollbarDragState.pointerStartY;
			const nextThumbOffsetPx = clamp(
				verticalScrollbarDragState.thumbStartOffsetPx + dragDeltaY,
				0,
				metrics.maxThumbTravelPx,
			);
			setViewportFromThumbOffset(nextThumbOffsetPx, metrics);
			return;
		}
		if (
			horizontalScrollbarDragState &&
			event.pointerId === horizontalScrollbarDragState.pointerId
		) {
			const metrics = horizontalScrollbarDragState.frozenMetrics;
			const dragDeltaX = event.clientX - horizontalScrollbarDragState.pointerStartX;
			const nextThumbOffsetPx = clamp(
				horizontalScrollbarDragState.thumbStartOffsetPx + dragDeltaX,
				0,
				metrics.maxThumbTravelPx,
			);
			setViewportFromHorizontalThumbOffset(nextThumbOffsetPx, metrics);
			return;
		}

		cameraControls.updateMiddlePan(event.pointerId, event.clientX, event.clientY);
	});

	document.addEventListener("pointerup", (event) => {
		cameraControls.endMiddlePan(event.pointerId);
		const endedVerticalDrag = endVerticalScrollbarDrag(event.pointerId);
		const endedHorizontalDrag = endHorizontalScrollbarDrag(event.pointerId);
		if (endedVerticalDrag || endedHorizontalDrag) {
			scheduleCanvasScrollbarsRefresh();
		}
	});

	document.addEventListener("pointercancel", (event) => {
		cameraControls.endMiddlePan(event.pointerId);
		const endedVerticalDrag = endVerticalScrollbarDrag(event.pointerId);
		const endedHorizontalDrag = endHorizontalScrollbarDrag(event.pointerId);
		if (endedVerticalDrag || endedHorizontalDrag) {
			scheduleCanvasScrollbarsRefresh();
		}
	});

	window.addEventListener("blur", () => {
		cameraControls.stopAllPan();
		const endedVerticalDrag = endVerticalScrollbarDrag();
		const endedHorizontalDrag = endHorizontalScrollbarDrag();
		if (endedVerticalDrag || endedHorizontalDrag) {
			scheduleCanvasScrollbarsRefresh();
		}
	});

	window.addEventListener("resize", () => {
		scheduleCanvasScrollbarsRefresh();
	});

	dom.canvas.addEventListener(
		"wheel",
		(event) => {
			if (event.ctrlKey || event.metaKey) {
				return;
			}

			const target = event.target;
			if (
				target instanceof HTMLElement &&
				(target.closest("#context-menu") || target.closest("#text-toolbar"))
			) {
				return;
			}
			if (textToolbarController.isTargetInsideActiveEditor(target)) {
				return;
			}
			if (isActiveEditableTarget(target)) {
				return;
			}

			const wheelDeltas = getWheelPixelDeltas(event);
			let deltaX = wheelDeltas.x;
			let deltaY = wheelDeltas.y;
			if (event.shiftKey && deltaX === 0) {
				deltaX = deltaY;
				deltaY = 0;
			}

			const panDeltaX = -deltaX;
			const panDeltaY = -deltaY;
			if (panDeltaX === 0 && panDeltaY === 0) {
				return;
			}
			if (cameraControls.isMiddlePanning()) {
				return;
			}

			event.preventDefault();
			queueSmoothWheelPan(panDeltaX, panDeltaY);
		},
		{ passive: false },
	);

	dom.canvas.addEventListener("click", (event) => {
		if (suppressNextCanvasClick) {
			suppressNextCanvasClick = false;
			return;
		}

		if (!connectionDraft) {
			const target = event.target instanceof HTMLElement ? event.target : null;
			if (target && (target.closest("#context-menu") || target.closest("#text-toolbar"))) {
				return;
			}

			const noteTarget = target?.closest(".note");
			const groupTarget = target?.closest(".group-item");
			const organizerTarget = target?.closest(".organizer-item");
			const imageTarget = target?.closest(".image-item");
			if (noteTarget instanceof HTMLElement && !noteTarget.classList.contains("is-editing")) {
				const noteId = noteTarget.dataset.itemId;
				if (noteId && findNoteInCurrentBoard(noteId)) {
					setSingleSelectedItem(noteId);
					return;
				}
			}
			if (groupTarget instanceof HTMLElement && !groupTarget.classList.contains("is-editing")) {
				const groupId = groupTarget.dataset.itemId;
				if (groupId && findGroupInCurrentBoard(groupId)) {
					setSingleSelectedItem(groupId);
					return;
				}
			}
			if (
				organizerTarget instanceof HTMLElement &&
				!organizerTarget.classList.contains("is-editing")
			) {
				const organizerId = organizerTarget.dataset.itemId;
				if (organizerId && findOrganizerInCurrentBoard(organizerId)) {
					setSingleSelectedItem(organizerId);
					return;
				}
			}
			if (imageTarget instanceof HTMLElement) {
				const imageId = imageTarget.dataset.itemId;
				if (imageId && currentBoard().items.some((item) => item.type === "image" && item.id === imageId)) {
					setSingleSelectedItem(imageId);
					return;
				}
			}

			setSingleSelectedItem(null);
			return;
		}

		const target = event.target instanceof HTMLElement ? event.target : null;
		if (target && target.closest("#context-menu")) {
			return;
		}
		const noteTarget = target?.closest(".note");
		const imageTarget = target?.closest(".image-item");
		const clickedNoteId =
			noteTarget instanceof HTMLElement && !noteTarget.classList.contains("is-editing")
				? noteTarget.dataset.itemId ?? null
				: null;
		const clickedImageId =
			imageTarget instanceof HTMLElement ? imageTarget.dataset.itemId ?? null : null;

		const clickedItemId = clickedNoteId ?? clickedImageId;
		if (!clickedItemId || clickedItemId === connectionDraft.fixedItemId) {
			clearConnectionPreview();
			return;
		}

		const clickedItem = currentBoard().items.find((item) => item.id === clickedItemId);
		const fixedItem = currentBoard().items.find((item) => item.id === connectionDraft.fixedItemId);
		if (!clickedItem || !fixedItem) {
			clearConnectionPreview();
			return;
		}

		const fromItemId = connectionDraft.fixedItemId;
		const toItemId = clickedItemId;

		if (!canConnectItem(fixedItem) || !canConnectItem(clickedItem)) {
			clearConnectionPreview();
			return;
		}

		const hasDuplicate = currentBoard().connections.some(
			(connection) =>
				connection.fromItemId === fromItemId &&
				connection.toItemId === toItemId,
		);

		if (!hasDuplicate) {
			currentBoard().connections.push({
				id: createId(),
				fromItemId,
				toItemId,
			});
		}

		clearConnectionPreview();
		renderConnections();
	});

	dom.canvas.addEventListener("pointerdown", (event) => {
		if (event.button !== 0) {
			return;
		}
		if (connectionDraft) {
			return;
		}

		const target = event.target instanceof Element ? event.target : null;
		if (
			!target ||
			cameraControls.isMiddlePanning() ||
			target.closest(".item") ||
			target.closest("#context-menu") ||
			target.closest("#text-toolbar") ||
			target.closest(".toolbar") ||
			target.closest("[data-connection-id]")
		) {
			return;
		}

		selectionControls.startMarqueeSelection(
			getViewportPoint(event.clientX, event.clientY),
			itemElements,
		);
	});

	document.addEventListener("pointermove", (event) => {
		if (!selectionControls.hasActiveMarqueeSelection()) {
			return;
		}

		selectionControls.updateMarqueeSelection(
			getViewportPoint(event.clientX, event.clientY),
			itemElements,
			viewportToWorldPoint,
		);
	});

	document.addEventListener("pointerup", () => {
		const hadMarqueeSelection = selectionControls.stopMarqueeSelection();
		if (hadMarqueeSelection) {
			suppressNextCanvasClick = true;
		}
	});

	dom.createNoteAction.addEventListener("click", () => {
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "canvas") {
			return;
		}
		createNoteAt(contextMenuState.point.x, contextMenuState.point.y);
		closeContextMenu();
	});

	dom.createGroupAction.addEventListener("click", () => {
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "canvas") {
			return;
		}
		createGroupAt(contextMenuState.point.x, contextMenuState.point.y);
		closeContextMenu();
	});

	dom.createOrganizerAction.addEventListener("click", () => {
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "canvas") {
			return;
		}
		createOrganizerAt(contextMenuState.point.x, contextMenuState.point.y);
		closeContextMenu();
	});

	dom.createImageAction.addEventListener("click", () => {
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "canvas") {
			return;
		}
		const point = contextMenuState.point;
		closeContextMenu();
		void createImageAt(point.x, point.y);
	});

	dom.renameGroupAction.addEventListener("click", () => {
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "group") {
			return;
		}
		startGroupEditingById(contextMenuState.groupId);
		closeContextMenu();
	});

	dom.renameOrganizerAction.addEventListener("click", () => {
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "organizer") {
			return;
		}
		startOrganizerEditingById(contextMenuState.organizerId);
		closeContextMenu();
	});

	dom.replaceGroupBgAction.addEventListener("click", () => {
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "group") {
			return;
		}

		const group = findGroupInCurrentBoard(contextMenuState.groupId);
		if (!group) {
			closeContextMenu();
			return;
		}

		const picker = document.createElement("input");
		picker.type = "file";
		picker.accept = "image/*";
		picker.style.display = "none";
		document.body.appendChild(picker);

		picker.addEventListener("change", () => {
			const file = picker.files?.[0];
			if (!file || !file.type.startsWith("image/")) {
				picker.remove();
				return;
			}

			const reader = new FileReader();
			reader.onload = () => {
				if (typeof reader.result === "string") {
					group.backgroundImageUrl = reader.result;
					renderBoard();
				}
				picker.remove();
			};
			reader.onerror = () => {
				picker.remove();
			};
			reader.readAsDataURL(file);
		});

		picker.addEventListener("cancel", () => {
			picker.remove();
		});

		closeContextMenu();
		picker.click();
	});

	dom.connectNoteAction.addEventListener("click", (event) => {
		event.preventDefault();
		event.stopPropagation();
		const contextMenuState = contextMenuController.getState();

		if (
			!contextMenuState ||
			(contextMenuState.type !== "note" && contextMenuState.type !== "image")
		) {
			return;
		}
		beginConnectionFromItem(
			contextMenuState.type === "note" ? contextMenuState.noteId : contextMenuState.imageId,
		);
	});

	dom.deleteGroupAction.addEventListener("click", () => {
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "group") {
			return;
		}

		if (!removeGroupById(contextMenuState.groupId)) {
			closeContextMenu();
			return;
		}
		renderBoard();
		closeContextMenu();
	});

	dom.deleteOrganizerAction.addEventListener("click", () => {
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "organizer") {
			return;
		}

		if (!removeOrganizerById(contextMenuState.organizerId)) {
			closeContextMenu();
			return;
		}
		renderBoard();
		closeContextMenu();
	});

	dom.deleteNoteAction.addEventListener("click", () => {
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "note") {
			return;
		}

		if (!removeNoteById(contextMenuState.noteId)) {
			closeContextMenu();
			return;
		}
		renderBoard();
		closeContextMenu();
	});

	dom.deleteImageAction.addEventListener("click", () => {
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "image") {
			return;
		}

		if (!removeImageById(contextMenuState.imageId)) {
			closeContextMenu();
			return;
		}
		renderBoard();
		closeContextMenu();
	});

	dom.deleteConnectionAction.addEventListener("click", () => {
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "connection") {
			return;
		}

		const index = currentBoard().connections.findIndex(
			(connection) => connection.id === contextMenuState.connectionId,
		);
		if (index === -1) {
			closeContextMenu();
			return;
		}

		currentBoard().connections.splice(index, 1);
		renderConnections();
		closeContextMenu();
	});

	dom.duplicateSelectionAction.addEventListener("click", () => {
		const targetIds = contextMenuController.getActionTargetIds(selectedItemIds);
		if (!duplicateItemsByIds(targetIds)) {
			closeContextMenu();
			return;
		}
		renderBoard();
		closeContextMenu();
	});

	dom.deleteSelectionAction.addEventListener("click", () => {
		const targetIds = contextMenuController.getActionTargetIds(selectedItemIds);
		if (!deleteItemsByIds(targetIds)) {
			closeContextMenu();
			return;
		}
		renderBoard();
		closeContextMenu();
	});

	dom.boldAction.addEventListener("mousedown", (event) => {
		textToolbarController.handleBoldMouseDown(event);
	});

	dom.boldAction.addEventListener("click", (event) => {
		textToolbarController.handleBoldClick(event);
	});

	document.addEventListener("selectionchange", () => {
		textToolbarController.handleSelectionChange();
	});

	document.addEventListener("pointerdown", (event) => {
		const target = event.target;
		textToolbarController.handleDocumentPointerDown(target);

		if (
			connectionDraft &&
			!(
				target instanceof HTMLElement &&
				(target.closest(".note") || target.closest(".image-item"))
			)
		) {
			clearConnectionPreview();
		}
		if (target instanceof HTMLElement && target.closest("#context-menu")) {
			return;
		}
		closeContextMenu();
	});

	function isActiveEditableTarget(target: EventTarget | null): boolean {
		return (
			target instanceof HTMLElement &&
			((target.tagName === "INPUT" && !(target as HTMLInputElement).disabled) ||
				(target.tagName === "TEXTAREA" && !(target as HTMLTextAreaElement).disabled) ||
				target.isContentEditable)
		);
	}

	setupKeyboardShortcuts({
		hasActiveEditor: () => textToolbarController.hasActiveEditor(),
		blurActiveEditor: () => textToolbarController.blurActiveEditor(),
		isActiveEditableTarget,
		clearTransientUI: () => {
			closeContextMenu();
			clearConnectionPreview();
			setSingleSelectedItem(null);
			stopMarqueeSelection();
		},
		getEditableRenameTarget: (): EditableRenameTarget | null => {
			if (selectedItemIds.size !== 1) {
				return null;
			}

			const selectedId = Array.from(selectedItemIds)[0];
			const selectedItem = currentBoard().items.find((candidate) => candidate.id === selectedId);
			if (!selectedItem) {
				return null;
			}
			if (selectedItem.type === "group") {
				return { type: "group", id: selectedItem.id };
			}
			if (selectedItem.type === "organizer") {
				return { type: "organizer", id: selectedItem.id };
			}
			return null;
		},
		hasSelection: () => selectedItemIds.size > 0,
		duplicateSelection: () => duplicateItemsByIds(new Set(selectedItemIds)),
		deleteSelection: () => deleteSelectedItems(),
		renderBoard,
		startGroupEditingById,
		startOrganizerEditingById,
	});

	renderBoard();
}
