import { getRelativePoint, type Point } from "../model";

const WHEEL_PAN_EASING = 0.26;
const WHEEL_PAN_SNAP_DISTANCE = 0.45;
const ZOOM_WHEEL_SENSITIVITY = 0.0015;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;
const ZOOM_SNAP_TO_ONE_THRESHOLD = 0.02;

interface CreateCameraControlsOptions {
	canvas: Pick<HTMLElement, "clientWidth" | "clientHeight" | "getBoundingClientRect"> & {
		style: Pick<CSSStyleDeclaration, "setProperty">;
		classList: Pick<DOMTokenList, "add" | "remove">;
	};
	itemsLayer: { style: Pick<CSSStyleDeclaration, "transform"> };
	connectionsCameraLayer: Pick<SVGGElement, "setAttribute">;
	onTransform?: () => void;
	onChange?: (camera: CameraState) => void;
}

export interface CameraState {
	x: number;
	y: number;
	zoom: number;
}

export interface CameraControls {
	applyTransform: () => void;
	getViewportPoint: (clientX: number, clientY: number) => Point;
	viewportToWorldPoint: (point: Point) => Point;
	worldToViewportPoint: (point: Point) => Point;
	getWorldPoint: (clientX: number, clientY: number) => Point;
	getState: () => CameraState;
	getViewportOffset: () => Point;
	setViewportOffset: (offset: Point) => void;
	setState: (state: CameraState) => void;
	getWheelPixelDeltas: (event: WheelEvent) => Point;
	setZoomAtViewportPoint: (viewportPoint: Point, zoom: number, worldAnchor?: Point) => boolean;
	zoomAtViewportPoint: (
		viewportPoint: Point,
		wheelDeltaY: number,
	) => boolean;
	panBy: (viewportDeltaX: number, viewportDeltaY: number, snapToInteger?: boolean) => void;
	queueSmoothPan: (viewportDeltaX: number, viewportDeltaY: number) => void;
	stopWheelPanAnimation: () => void;
	beginMiddlePan: (pointerId: number, clientX: number, clientY: number) => void;
	updateMiddlePan: (pointerId: number, clientX: number, clientY: number) => void;
	endMiddlePan: (pointerId: number) => void;
	stopMiddlePan: () => void;
	stopAllPan: () => void;
	isMiddlePanning: () => boolean;
}

export function createCameraControls({
	canvas,
	itemsLayer,
	connectionsCameraLayer,
	onTransform,
	onChange,
}: CreateCameraControlsOptions): CameraControls {
	const camera = { x: 0, y: 0, zoom: 1 };
	let viewportOffset: Point = { x: 0, y: 0 };
	let middlePanPointerId: number | null = null;
	let middlePanLastPoint: Point | null = null;
	let wheelPanTarget: Point | null = null;
	let wheelPanAnimationFrame: number | null = null;
	let transformFrame: number | null = null;

	const applyTransform = (): void => {
		if (transformFrame !== null) cancelAnimationFrame(transformFrame);
		transformFrame = null;
		const x = camera.x + viewportOffset.x;
		const y = camera.y + viewportOffset.y;
		const translateScale = `translate(${x}px, ${y}px) scale(${camera.zoom})`;
		itemsLayer.style.transform = translateScale;
		connectionsCameraLayer.setAttribute(
			"transform",
			`translate(${x} ${y}) scale(${camera.zoom})`,
		);
		canvas.style.setProperty("--canvas-grid-offset-x", `${x}px`);
		canvas.style.setProperty("--canvas-grid-offset-y", `${y}px`);
		canvas.style.setProperty("--canvas-grid-scale", `${camera.zoom}`);
		onTransform?.();
	};

	const getViewportPoint = (clientX: number, clientY: number): Point =>
		getRelativePoint(canvas, clientX, clientY);

	const viewportToWorldPoint = (point: Point): Point => ({
		x: (point.x - camera.x - viewportOffset.x) / camera.zoom,
		y: (point.y - camera.y - viewportOffset.y) / camera.zoom,
	});

	const worldToViewportPoint = (point: Point): Point => ({
		x: point.x * camera.zoom + camera.x + viewportOffset.x,
		y: point.y * camera.zoom + camera.y + viewportOffset.y,
	});

	const getWorldPoint = (clientX: number, clientY: number): Point =>
		viewportToWorldPoint(getViewportPoint(clientX, clientY));

	const stopWheelPanAnimation = (): void => {
		if (wheelPanAnimationFrame !== null) {
			cancelAnimationFrame(wheelPanAnimationFrame);
			wheelPanAnimationFrame = null;
		}
		wheelPanTarget = null;
	};

	const clampZoom = (zoom: number): number => Math.min(Math.max(zoom, MIN_ZOOM), MAX_ZOOM);

	const normalizeZoom = (zoom: number): number =>
		Math.abs(zoom - 1) <= ZOOM_SNAP_TO_ONE_THRESHOLD ? 1 : zoom;

	const applyZoomAtViewportPoint = (
		viewportPoint: Point,
		requestedZoom: number,
		worldAnchor?: Point,
	): boolean => {
		const nextZoom = normalizeZoom(clampZoom(requestedZoom));
		if (nextZoom === camera.zoom && !worldAnchor) {
			return false;
		}

		const anchor = worldAnchor ?? viewportToWorldPoint(viewportPoint);
		const nextCameraX = viewportPoint.x - anchor.x * nextZoom - viewportOffset.x;
		const nextCameraY = viewportPoint.y - anchor.y * nextZoom - viewportOffset.y;
		if (nextZoom === camera.zoom && nextCameraX === camera.x && nextCameraY === camera.y) return false;
		camera.zoom = nextZoom;
		setCameraPosition(nextCameraX, nextCameraY, nextZoom === 1, true, worldAnchor !== undefined);
		return true;
	};

	const setCameraPosition = (
		positionX: number,
		positionY: number,
		snapToInteger: boolean,
		notifyChange = true,
		deferTransform = false,
	): void => {
		camera.x = snapToInteger ? Math.round(positionX) : positionX;
		camera.y = snapToInteger ? Math.round(positionY) : positionY;
		if (!deferTransform) applyTransform();
		else if (transformFrame === null) transformFrame = requestAnimationFrame(applyTransform);
		if (notifyChange) onChange?.({ ...camera });
	};

	const panBy = (
		viewportDeltaX: number,
		viewportDeltaY: number,
		snapToInteger = camera.zoom === 1,
	): void => {
		if (viewportDeltaX === 0 && viewportDeltaY === 0) {
			return;
		}
		setCameraPosition(
			camera.x + viewportDeltaX,
			camera.y + viewportDeltaY,
			snapToInteger,
		);
	};

	const zoomAtViewportPoint = (
		viewportPoint: Point,
		wheelDeltaY: number,
	): boolean => {
		if (wheelDeltaY === 0) {
			return false;
		}

		const zoomFactor = Math.exp(-wheelDeltaY * ZOOM_WHEEL_SENSITIVITY);
		const targetZoom = camera.zoom * zoomFactor;
		if (
			(camera.zoom < 1 && targetZoom > 1) ||
			(camera.zoom > 1 && targetZoom < 1)
		) {
			return applyZoomAtViewportPoint(viewportPoint, 1);
		}

		return applyZoomAtViewportPoint(viewportPoint, targetZoom);
	};

	const scheduleSmoothWheelPan = (): void => {
		if (wheelPanAnimationFrame !== null) {
			return;
		}

		const step = () => {
			if (!wheelPanTarget) {
				wheelPanAnimationFrame = null;
				return;
			}

			const remainingX = wheelPanTarget.x - camera.x;
			const remainingY = wheelPanTarget.y - camera.y;
			if (
				Math.abs(remainingX) <= WHEEL_PAN_SNAP_DISTANCE &&
				Math.abs(remainingY) <= WHEEL_PAN_SNAP_DISTANCE
			) {
				setCameraPosition(wheelPanTarget.x, wheelPanTarget.y, camera.zoom === 1);
				wheelPanTarget = null;
				wheelPanAnimationFrame = null;
				return;
			}

			panBy(
				remainingX * WHEEL_PAN_EASING,
				remainingY * WHEEL_PAN_EASING,
				false,
			);
			wheelPanAnimationFrame = requestAnimationFrame(step);
		};

		wheelPanAnimationFrame = requestAnimationFrame(step);
	};

	const queueSmoothPan = (viewportDeltaX: number, viewportDeltaY: number): void => {
		if (viewportDeltaX === 0 && viewportDeltaY === 0) {
			return;
		}

		if (!wheelPanTarget) {
			wheelPanTarget = { x: camera.x, y: camera.y };
		}
		wheelPanTarget.x += viewportDeltaX;
		wheelPanTarget.y += viewportDeltaY;
		scheduleSmoothWheelPan();
	};

	const getWheelPixelDeltas = (event: WheelEvent): Point => {
		if (event.deltaMode === WheelEvent.DOM_DELTA_PIXEL) {
			return { x: event.deltaX, y: event.deltaY };
		}
		if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) {
			const lineHeight = 16;
			return { x: event.deltaX * lineHeight, y: event.deltaY * lineHeight };
		}
		return {
			x: event.deltaX * canvas.clientWidth,
			y: event.deltaY * canvas.clientHeight,
		};
	};

	const beginMiddlePan = (pointerId: number, clientX: number, clientY: number): void => {
		middlePanPointerId = pointerId;
		middlePanLastPoint = getViewportPoint(clientX, clientY);
		canvas.classList.add("is-middle-panning");
	};

	const updateMiddlePan = (pointerId: number, clientX: number, clientY: number): void => {
		if (middlePanPointerId === null || middlePanLastPoint === null) {
			return;
		}
		if (pointerId !== middlePanPointerId) {
			return;
		}

		const nextPoint = getViewportPoint(clientX, clientY);
		const viewportDeltaX = nextPoint.x - middlePanLastPoint.x;
		const viewportDeltaY = nextPoint.y - middlePanLastPoint.y;
		if (viewportDeltaX === 0 && viewportDeltaY === 0) {
			middlePanLastPoint = nextPoint;
			return;
		}

		panBy(viewportDeltaX, viewportDeltaY);
		middlePanLastPoint = nextPoint;
	};

	const stopMiddlePan = (): void => {
		if (middlePanPointerId === null) {
			return;
		}
		middlePanPointerId = null;
		middlePanLastPoint = null;
		canvas.classList.remove("is-middle-panning");
	};

	const endMiddlePan = (pointerId: number): void => {
		if (middlePanPointerId === pointerId) {
			stopMiddlePan();
		}
	};

	const stopAllPan = (): void => {
		stopMiddlePan();
		stopWheelPanAnimation();
	};

	return {
		applyTransform,
		getViewportPoint,
		viewportToWorldPoint,
		worldToViewportPoint,
		getWorldPoint,
		getState: () => ({ ...camera }),
		getViewportOffset: () => ({ ...viewportOffset }),
		setViewportOffset: (offset) => {
			if (offset.x === viewportOffset.x && offset.y === viewportOffset.y) return;
			// Keyboard reveal changes rendering/projection, never the saved camera or its change callback.
			viewportOffset = { ...offset };
			applyTransform();
		},
		setState: (state) => {
			stopAllPan();
			viewportOffset = { x: 0, y: 0 };
			camera.zoom = normalizeZoom(clampZoom(state.zoom));
			setCameraPosition(state.x, state.y, camera.zoom === 1, false);
		},
		getWheelPixelDeltas,
		setZoomAtViewportPoint: applyZoomAtViewportPoint,
		zoomAtViewportPoint,
		panBy,
		queueSmoothPan,
		stopWheelPanAnimation,
		beginMiddlePan,
		updateMiddlePan,
		endMiddlePan,
		stopMiddlePan,
		stopAllPan,
		isMiddlePanning: () => middlePanPointerId !== null,
	};
}
