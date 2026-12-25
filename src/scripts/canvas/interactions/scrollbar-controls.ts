import type { CameraControls } from "./camera-controls";
import type { CanvasItem } from "../model";

const VERTICAL_SCROLLBAR_MIN_THUMB_HEIGHT = 18;
const HORIZONTAL_SCROLLBAR_MIN_THUMB_WIDTH = 18;

interface VerticalScrollbarMetrics {
	rangeTop: number;
	scrollableWorldRange: number;
	maxThumbTravelPx: number;
	thumbHeightPx: number;
}

interface VerticalScrollbarDragState {
	pointerId: number;
	pointerStartY: number;
	thumbStartOffsetPx: number;
	frozenMetrics: VerticalScrollbarMetrics;
}

interface HorizontalScrollbarMetrics {
	rangeLeft: number;
	scrollableWorldRange: number;
	maxThumbTravelPx: number;
	thumbWidthPx: number;
}

interface HorizontalScrollbarDragState {
	pointerId: number;
	pointerStartX: number;
	thumbStartOffsetPx: number;
	frozenMetrics: HorizontalScrollbarMetrics;
}

interface CreateCanvasScrollbarsControlsOptions {
	canvas: HTMLElement;
	verticalScrollbar: HTMLElement;
	verticalScrollbarThumb: HTMLElement;
	horizontalScrollbar: HTMLElement;
	horizontalScrollbarThumb: HTMLElement;
	cameraControls: Pick<CameraControls, "getState" | "panBy" | "stopWheelPanAnimation">;
	getItems: () => CanvasItem[];
	getItemSize: (item: CanvasItem) => { width: number; height: number };
}

export interface CanvasScrollbarsControls {
	scheduleRefresh: () => void;
	handleVerticalPointerDown: (event: PointerEvent) => void;
	handleHorizontalPointerDown: (event: PointerEvent) => void;
	handlePointerMove: (event: PointerEvent) => boolean;
	releasePointer: (pointerId?: number) => void;
}

export function createCanvasScrollbarsControls({
	canvas,
	verticalScrollbar,
	verticalScrollbarThumb,
	horizontalScrollbar,
	horizontalScrollbarThumb,
	cameraControls,
	getItems,
	getItemSize,
}: CreateCanvasScrollbarsControlsOptions): CanvasScrollbarsControls {
	let verticalScrollbarAnimationFrame: number | null = null;
	let verticalScrollbarMetrics: VerticalScrollbarMetrics | null = null;
	let verticalScrollbarDragState: VerticalScrollbarDragState | null = null;
	let horizontalScrollbarAnimationFrame: number | null = null;
	let horizontalScrollbarMetrics: HorizontalScrollbarMetrics | null = null;
	let horizontalScrollbarDragState: HorizontalScrollbarDragState | null = null;

	const clamp = (value: number, minimum: number, maximum: number): number =>
		Math.min(Math.max(value, minimum), maximum);

	const getViewportTopWorld = (): number => {
		const cameraState = cameraControls.getState();
		return -cameraState.y / cameraState.zoom;
	};

	const getViewportLeftWorld = (): number => {
		const cameraState = cameraControls.getState();
		return -cameraState.x / cameraState.zoom;
	};

	const getThumbOffsetForViewportTop = (
		metrics: VerticalScrollbarMetrics,
		viewportTop: number,
	): number => {
		if (metrics.scrollableWorldRange <= 0 || metrics.maxThumbTravelPx <= 0) {
			return 0;
		}

		const viewportOffset = clamp(
			viewportTop - metrics.rangeTop,
			0,
			metrics.scrollableWorldRange,
		);
		return (viewportOffset / metrics.scrollableWorldRange) * metrics.maxThumbTravelPx;
	};

	const getThumbOffsetForViewportLeft = (
		metrics: HorizontalScrollbarMetrics,
		viewportLeft: number,
	): number => {
		if (metrics.scrollableWorldRange <= 0 || metrics.maxThumbTravelPx <= 0) {
			return 0;
		}

		const viewportOffset = clamp(
			viewportLeft - metrics.rangeLeft,
			0,
			metrics.scrollableWorldRange,
		);
		return (viewportOffset / metrics.scrollableWorldRange) * metrics.maxThumbTravelPx;
	};

	const setViewportTopWorld = (nextViewportTop: number): void => {
		const cameraState = cameraControls.getState();
		const targetCameraY = -nextViewportTop * cameraState.zoom;
		const viewportDeltaY = targetCameraY - cameraState.y;
		if (viewportDeltaY === 0) {
			return;
		}

		cameraControls.stopWheelPanAnimation();
		cameraControls.panBy(0, viewportDeltaY, false);
	};

	const setViewportLeftWorld = (nextViewportLeft: number): void => {
		const cameraState = cameraControls.getState();
		const targetCameraX = -nextViewportLeft * cameraState.zoom;
		const viewportDeltaX = targetCameraX - cameraState.x;
		if (viewportDeltaX === 0) {
			return;
		}

		cameraControls.stopWheelPanAnimation();
		cameraControls.panBy(viewportDeltaX, 0, false);
	};

	const setViewportFromVerticalThumbOffset = (
		thumbOffsetPx: number,
		metricsOverride?: VerticalScrollbarMetrics,
	): void => {
		const metrics = metricsOverride ?? verticalScrollbarMetrics;
		if (!metrics || metrics.scrollableWorldRange <= 0 || metrics.maxThumbTravelPx <= 0) {
			return;
		}

		const clampedThumbOffset = clamp(thumbOffsetPx, 0, metrics.maxThumbTravelPx);
		const thumbProgress = clampedThumbOffset / metrics.maxThumbTravelPx;
		const viewportTop = metrics.rangeTop + thumbProgress * metrics.scrollableWorldRange;
		setViewportTopWorld(viewportTop);
	};

	const setViewportFromHorizontalThumbOffset = (
		thumbOffsetPx: number,
		metricsOverride?: HorizontalScrollbarMetrics,
	): void => {
		const metrics = metricsOverride ?? horizontalScrollbarMetrics;
		if (!metrics || metrics.scrollableWorldRange <= 0 || metrics.maxThumbTravelPx <= 0) {
			return;
		}

		const clampedThumbOffset = clamp(thumbOffsetPx, 0, metrics.maxThumbTravelPx);
		const thumbProgress = clampedThumbOffset / metrics.maxThumbTravelPx;
		const viewportLeft = metrics.rangeLeft + thumbProgress * metrics.scrollableWorldRange;
		setViewportLeftWorld(viewportLeft);
	};

	const beginVerticalScrollbarDrag = (
		pointerId: number,
		pointerStartY: number,
		thumbStartOffsetPx: number,
		metrics: VerticalScrollbarMetrics,
	): void => {
		verticalScrollbarDragState = {
			pointerId,
			pointerStartY,
			thumbStartOffsetPx,
			frozenMetrics: { ...metrics },
		};
		verticalScrollbarThumb.classList.add("is-dragging");
		verticalScrollbar.setPointerCapture(pointerId);
	};

	const beginHorizontalScrollbarDrag = (
		pointerId: number,
		pointerStartX: number,
		thumbStartOffsetPx: number,
		metrics: HorizontalScrollbarMetrics,
	): void => {
		horizontalScrollbarDragState = {
			pointerId,
			pointerStartX,
			thumbStartOffsetPx,
			frozenMetrics: { ...metrics },
		};
		horizontalScrollbarThumb.classList.add("is-dragging");
		horizontalScrollbar.setPointerCapture(pointerId);
	};

	const endVerticalScrollbarDrag = (pointerId?: number): boolean => {
		if (!verticalScrollbarDragState) {
			return false;
		}
		if (typeof pointerId === "number" && verticalScrollbarDragState.pointerId !== pointerId) {
			return false;
		}

		const capturedPointerId = verticalScrollbarDragState.pointerId;
		verticalScrollbarDragState = null;
		verticalScrollbarThumb.classList.remove("is-dragging");
		if (verticalScrollbar.hasPointerCapture(capturedPointerId)) {
			verticalScrollbar.releasePointerCapture(capturedPointerId);
		}
		return true;
	};

	const endHorizontalScrollbarDrag = (pointerId?: number): boolean => {
		if (!horizontalScrollbarDragState) {
			return false;
		}
		if (
			typeof pointerId === "number" &&
			horizontalScrollbarDragState.pointerId !== pointerId
		) {
			return false;
		}

		const capturedPointerId = horizontalScrollbarDragState.pointerId;
		horizontalScrollbarDragState = null;
		horizontalScrollbarThumb.classList.remove("is-dragging");
		if (horizontalScrollbar.hasPointerCapture(capturedPointerId)) {
			horizontalScrollbar.releasePointerCapture(capturedPointerId);
		}
		return true;
	};

	const hideVerticalScrollbar = (): void => {
		verticalScrollbarMetrics = null;
		endVerticalScrollbarDrag();
		verticalScrollbar.classList.remove("is-visible");
		verticalScrollbarThumb.style.removeProperty("height");
		verticalScrollbarThumb.style.removeProperty("transform");
	};

	const hideHorizontalScrollbar = (): void => {
		horizontalScrollbarMetrics = null;
		endHorizontalScrollbarDrag();
		horizontalScrollbar.classList.remove("is-visible");
		horizontalScrollbarThumb.style.removeProperty("width");
		horizontalScrollbarThumb.style.removeProperty("transform");
	};

	const getBoardVerticalBounds = (): { top: number; bottom: number } | null => {
		const items = getItems();
		if (items.length === 0) {
			return null;
		}

		let top = Number.POSITIVE_INFINITY;
		let bottom = Number.NEGATIVE_INFINITY;
		for (const item of items) {
			const size = getItemSize(item);
			top = Math.min(top, item.y);
			bottom = Math.max(bottom, item.y + size.height);
		}
		return { top, bottom };
	};

	const getBoardHorizontalBounds = (): { left: number; right: number } | null => {
		const items = getItems();
		if (items.length === 0) {
			return null;
		}

		let left = Number.POSITIVE_INFINITY;
		let right = Number.NEGATIVE_INFINITY;
		for (const item of items) {
			const size = getItemSize(item);
			left = Math.min(left, item.x);
			right = Math.max(right, item.x + size.width);
		}
		return { left, right };
	};

	const refreshVerticalScrollbar = (): void => {
		if (verticalScrollbarDragState) {
			const metrics = verticalScrollbarDragState.frozenMetrics;
			const thumbOffsetPx = getThumbOffsetForViewportTop(
				metrics,
				getViewportTopWorld(),
			);
			verticalScrollbarThumb.style.height = `${metrics.thumbHeightPx}px`;
			verticalScrollbarThumb.style.transform = `translateY(${thumbOffsetPx}px)`;
			verticalScrollbar.classList.add("is-visible");
			return;
		}

		const boardBounds = getBoardVerticalBounds();
		if (!boardBounds) {
			hideVerticalScrollbar();
			return;
		}

		const viewportHeightPx = canvas.clientHeight;
		const trackHeightPx = verticalScrollbar.clientHeight;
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

		verticalScrollbarThumb.style.height = `${thumbHeightPx}px`;
		verticalScrollbarThumb.style.transform = `translateY(${thumbOffsetPx}px)`;
		verticalScrollbar.classList.add("is-visible");
	};

	const refreshHorizontalScrollbar = (): void => {
		if (horizontalScrollbarDragState) {
			const metrics = horizontalScrollbarDragState.frozenMetrics;
			const thumbOffsetPx = getThumbOffsetForViewportLeft(
				metrics,
				getViewportLeftWorld(),
			);
			horizontalScrollbarThumb.style.width = `${metrics.thumbWidthPx}px`;
			horizontalScrollbarThumb.style.transform = `translateX(${thumbOffsetPx}px)`;
			horizontalScrollbar.classList.add("is-visible");
			return;
		}

		const boardBounds = getBoardHorizontalBounds();
		if (!boardBounds) {
			hideHorizontalScrollbar();
			return;
		}

		const viewportWidthPx = canvas.clientWidth;
		const trackWidthPx = horizontalScrollbar.clientWidth;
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

		horizontalScrollbarThumb.style.width = `${thumbWidthPx}px`;
		horizontalScrollbarThumb.style.transform = `translateX(${thumbOffsetPx}px)`;
		horizontalScrollbar.classList.add("is-visible");
	};

	const scheduleVerticalScrollbarRefresh = (): void => {
		if (verticalScrollbarAnimationFrame !== null) {
			return;
		}

		verticalScrollbarAnimationFrame = window.requestAnimationFrame(() => {
			verticalScrollbarAnimationFrame = null;
			refreshVerticalScrollbar();
		});
	};

	const scheduleHorizontalScrollbarRefresh = (): void => {
		if (horizontalScrollbarAnimationFrame !== null) {
			return;
		}

		horizontalScrollbarAnimationFrame = window.requestAnimationFrame(() => {
			horizontalScrollbarAnimationFrame = null;
			refreshHorizontalScrollbar();
		});
	};

	const scheduleRefresh = (): void => {
		scheduleVerticalScrollbarRefresh();
		scheduleHorizontalScrollbarRefresh();
	};

	const handleVerticalPointerDown = (event: PointerEvent): void => {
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
		const scrollbarRect = verticalScrollbar.getBoundingClientRect();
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
			target instanceof HTMLElement && target.closest("#canvas-vertical-scrollbar-thumb");
		if (!hitThumb) {
			thumbStartOffsetPx = clamp(
				pointerOffsetY - verticalScrollbarMetrics.thumbHeightPx / 2,
				0,
				verticalScrollbarMetrics.maxThumbTravelPx,
			);
			setViewportFromVerticalThumbOffset(thumbStartOffsetPx);
		}

		beginVerticalScrollbarDrag(
			event.pointerId,
			event.clientY,
			thumbStartOffsetPx,
			verticalScrollbarMetrics,
		);
	};

	const handleHorizontalPointerDown = (event: PointerEvent): void => {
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
		const scrollbarRect = horizontalScrollbar.getBoundingClientRect();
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
			target instanceof HTMLElement && target.closest("#canvas-horizontal-scrollbar-thumb");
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
	};

	const handlePointerMove = (event: PointerEvent): boolean => {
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
			setViewportFromVerticalThumbOffset(nextThumbOffsetPx, metrics);
			return true;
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
			return true;
		}

		return false;
	};

	const releasePointer = (pointerId?: number): void => {
		const endedVerticalDrag = endVerticalScrollbarDrag(pointerId);
		const endedHorizontalDrag = endHorizontalScrollbarDrag(pointerId);
		if (endedVerticalDrag || endedHorizontalDrag) {
			scheduleRefresh();
		}
	};

	return {
		scheduleRefresh,
		handleVerticalPointerDown,
		handleHorizontalPointerDown,
		handlePointerMove,
		releasePointer,
	};
}
