import type { CameraControls } from "./camera-controls";
import { createTouchGestures, TOUCH_GESTURE_DEFAULTS } from "./touch-gestures";
import { getCanvasTouchSurface, type CanvasTouchSurface } from "./touch-surfaces";
import type { Point } from "../model";

interface TouchControlsOptions {
	canvas: HTMLElement;
	camera: CameraControls;
	getScope: () => string | null;
	canEdit: () => boolean;
	isChrome: (element: Element) => boolean;
	onTap: (surface: CanvasTouchSurface, point: Point) => void;
	onDoubleTap: (surface: CanvasTouchSurface, point: Point) => void;
	onLongPress: (surface: CanvasTouchSurface, point: Point) => void;
	cancelStructural: () => void;
	onBeforeCanvasGesture?: () => void;
	isSelecting?: () => boolean;
	isConnecting?: () => boolean;
	onMarqueeStart?: (point: Point) => void;
	onMarqueeMove?: (point: Point) => void;
	onMarqueeEnd?: () => void;
}

export function createCanvasTouchControls({
	canvas, camera, getScope, canEdit, isChrome, onTap, onDoubleTap, onLongPress, cancelStructural, onBeforeCanvasGesture,
	isSelecting, isConnecting, onMarqueeStart, onMarqueeMove, onMarqueeEnd,
}: TouchControlsOptions) {
	const events = new AbortController();
	const compatibility: { id: number; point: Point; expires: number; owned: boolean }[] = [];
	const recordCompatibility = (id: number, point: Point, owned: boolean): void => {
		compatibility.push({ id, point, owned, expires: performance.now() + 800 });
		if (compatibility.length > 32) compatibility.shift();
	};
	const gestures = createTouchGestures({
		camera, getScope,
		isCurrent: (surface: CanvasTouchSurface) => surface.element.isConnected &&
			!surface.element.closest(".item.is-editing"),
		onTap, onDoubleTap, onLongPress, cancelStructural,
		onMarqueeStart, onMarqueeMove, onMarqueeEnd,
		capture: (id, surface) => { surface.element.setPointerCapture(id); },
		release: (id, surface) => {
			if (surface.element.hasPointerCapture(id)) surface.element.releasePointerCapture(id);
		},
		consume: (id, _surface, point) => recordCompatibility(id, point, true),
	});
	const clientPoint = (event: PointerEvent): Point => camera.getViewportPoint(event.clientX, event.clientY);
	const suppressCompatibility = (event: MouseEvent): void => {
		const target = event.target;
		const native = target instanceof Element && Boolean(target.closest(
			".item.is-editing, input, textarea, select, button, [contenteditable='true']",
		));
		const point = camera.getViewportPoint(event.clientX, event.clientY);
		const now = performance.now();
		const pointerId = event instanceof PointerEvent ? event.pointerId : null;
		if (target instanceof Element && (native || isChrome(target)) &&
			compatibility.some(record => !record.owned && record.expires >= now &&
				(pointerId === null || pointerId === record.id) &&
				Math.hypot(point.x - record.point.x, point.y - record.point.y) <= TOUCH_GESTURE_DEFAULTS.tapDistance)) return;
		const match = compatibility.some(record => record.owned && record.expires >= now &&
			(pointerId === record.id || (!native && target instanceof Node && canvas.contains(target) &&
				Math.hypot(point.x - record.point.x, point.y - record.point.y) <= TOUCH_GESTURE_DEFAULTS.tapDistance)));
		if (!match) return;
		event.preventDefault();
		event.stopImmediatePropagation();
	};
	document.addEventListener("pointerdown", event => {
		if (event.pointerType !== "touch") {
			gestures.reset();
			compatibility.length = 0;
			return;
		}
		let surface = getCanvasTouchSurface(canvas, event.target,
			{ x: event.clientX, y: event.clientY }, canEdit(), isChrome);
		if (surface && isSelecting?.()) surface = { ...surface, selection: true, draggable: false, doubleTap: false };
		else if (surface && isConnecting?.()) surface = { ...surface, draggable: false, doubleTap: false };
		if (surface?.cameraEligible && !gestures.hasContacts()) {
			onBeforeCanvasGesture?.();
			const active = document.activeElement;
			if (active instanceof HTMLInputElement && canvas.contains(active) &&
				active.closest(".group-item.is-editing, .organizer-item.is-editing") && getScope() !== null) {
				active.blur();
			}
		}
		const point = clientPoint(event);
		if (!surface) recordCompatibility(event.pointerId, point, false);
		if (gestures.pointerDown(event.pointerId, point, surface)) event.preventDefault();
	}, { capture: true, signal: events.signal });
	for (const name of ["touchstart", "touchmove"] as const) {
		document.addEventListener(name, event => {
			if (event.cancelable && gestures.ownsTouchDefaults()) event.preventDefault();
		}, { capture: true, passive: false, signal: events.signal });
	}
	document.addEventListener("pointermove", event => {
		if (event.pointerType === "touch" && gestures.pointerMove(event.pointerId, clientPoint(event))) event.preventDefault();
	}, { capture: true, signal: events.signal });
	document.addEventListener("pointerup", event => {
		if (event.pointerType === "touch" && gestures.pointerUp(event.pointerId, clientPoint(event))) event.preventDefault();
	}, { capture: true, signal: events.signal });
	document.addEventListener("pointercancel", event => {
		if (event.pointerType === "touch") gestures.pointerUp(event.pointerId, clientPoint(event), true);
	}, { capture: true, signal: events.signal });
	document.addEventListener("lostpointercapture", event => {
		if (event.pointerType === "touch") gestures.pointerUp(event.pointerId, clientPoint(event), true);
	}, { capture: true, signal: events.signal });
	for (const name of ["click", "dblclick"] as const) {
		document.addEventListener(name, suppressCompatibility, { capture: true, signal: events.signal });
	}
	document.addEventListener("contextmenu", event => {
		if (gestures.longPress() || gestures.ownsContextMenu()) {
			event.preventDefault();
			event.stopImmediatePropagation();
		} else suppressCompatibility(event);
	}, { capture: true, signal: events.signal });
	window.addEventListener("blur", gestures.reset, { signal: events.signal });
	window.addEventListener("pagehide", gestures.reset, { signal: events.signal });
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState !== "visible") gestures.reset();
	}, { signal: events.signal });
	return {
		reset: gestures.reset,
		syncScope: gestures.syncScope,
		isCameraActive: gestures.isCameraActive,
		getStructuralSurface: gestures.getStructuralSurface,
		dispose: () => { gestures.reset(); events.abort(); },
	};
}
