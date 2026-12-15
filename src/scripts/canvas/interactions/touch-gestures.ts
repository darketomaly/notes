import type { Point } from "../model";
import type { CameraControls } from "./camera-controls";

export const TOUCH_GESTURE_DEFAULTS = {
	doubleTapMs: 300,
	tapDistance: 20,
	longPressMs: 500,
	movementSlop: 8,
};

export interface TouchSurface {
	key: string;
	kind: "background" | "connection" | "item" | "resize";
	cameraEligible: boolean;
	pinchEligible?: boolean;
	draggable: boolean;
	doubleTap: boolean;
	selection?: boolean;
}

interface TouchGestureOptions<Surface extends TouchSurface> {
	camera: Pick<CameraControls, "stopAllPan" | "getState" | "viewportToWorldPoint" |
		"setZoomAtViewportPoint" | "panBy">;
	getScope: () => string | null;
	isCurrent: (surface: Surface) => boolean;
	onTap: (surface: Surface, point: Point) => void;
	onDoubleTap: (surface: Surface, point: Point) => void;
	onLongPress: (surface: Surface, point: Point) => void;
	cancelStructural: () => void;
	capture: (id: number, surface: Surface) => void;
	release: (id: number, surface: Surface) => void;
	consume: (id: number, surface: Surface, point: Point) => void;
	onMarqueeStart?: (point: Point) => void;
	onMarqueeMove?: (point: Point) => void;
	onMarqueeEnd?: () => void;
	now?: () => number;
	thresholds?: Partial<typeof TOUCH_GESTURE_DEFAULTS>;
}

interface Contact<Surface> {
	surface: Surface | null;
	start: Point;
	point: Point;
	at: number;
}

const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
const midpoint = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export function createTouchGestures<Surface extends TouchSurface>({
	camera, getScope, isCurrent, onTap, onDoubleTap, onLongPress, cancelStructural,
	capture, release, consume, onMarqueeStart, onMarqueeMove, onMarqueeEnd, now = () => performance.now(), thresholds,
}: TouchGestureOptions<Surface>) {
	const config = { ...TOUCH_GESTURE_DEFAULTS, ...thresholds };
	const contacts = new Map<number, Contact<Surface>>();
	let scope: string | null = null;
	let mode: "pending" | "pan" | "pinch" | "structural" | "marquee" | "selection" | "long-press" | "blocked" = "pending";
	let timer: ReturnType<typeof setTimeout> | null = null;
	let lastTap: { key: string; scope: string; point: Point; at: number } | null = null;
	let pinch: { distance: number; zoom: number; anchor: Point } | null = null;

	const clearTimer = (): void => {
		if (timer !== null) clearTimeout(timer);
		timer = null;
	};
	const reset = (): void => {
		clearTimer();
		const outgoing = [...contacts];
		contacts.clear();
		scope = null;
		pinch = null;
		lastTap = null;
		mode = "pending";
		cancelStructural();
		for (const [id, contact] of outgoing) {
			if (!contact.surface) continue;
			consume(id, contact.surface, contact.point);
			release(id, contact.surface);
		}
	};
	const syncScope = (): boolean => {
		if (contacts.size && (scope !== getScope() ||
			[...contacts.values()].some(contact => contact.surface && !isCurrent(contact.surface)))) {
			reset();
			return false;
		}
		return true;
	};
	const rebasePinch = (): void => {
		const pair = [...contacts.values()].slice(0, 2);
		if (pair.length !== 2) { pinch = null; return; }
		pinch = {
			distance: distance(pair[0].point, pair[1].point),
			zoom: camera.getState().zoom,
			anchor: camera.viewportToWorldPoint(midpoint(pair[0].point, pair[1].point)),
		};
	};
	const longPress = (): boolean => {
		if (!syncScope() || mode !== "pending" || contacts.size !== 1) return false;
		const [id, contact] = [...contacts][0];
		if (!contact.surface || contact.surface.kind === "resize" ||
			now() - contact.at < config.longPressMs) return false;
		clearTimer();
		lastTap = null;
		mode = "long-press";
		cancelStructural();
		consume(id, contact.surface, contact.point);
		onLongPress(contact.surface, contact.point);
		return true;
	};
	const pointerMove = (id: number, point: Point): boolean => {
		if (!syncScope()) return false;
		const contact = contacts.get(id);
		if (!contact?.surface) return false;
		const previous = contact.point;
		contact.point = point;
		if (mode === "pinch") {
			const pair = [...contacts.values()].slice(0, 2);
			if (!pinch || pinch.distance === 0) { rebasePinch(); return true; }
			const center = midpoint(pair[0].point, pair[1].point);
			camera.setZoomAtViewportPoint(center, pinch.zoom * distance(pair[0].point, pair[1].point) / pinch.distance, pinch.anchor);
			return true;
		}
		if (mode === "blocked") return false;
		if (mode === "long-press") return contact.surface.cameraEligible;
		if (mode === "pending") {
			if (distance(contact.start, point) <= config.movementSlop) return contact.surface.cameraEligible;
			clearTimer();
			lastTap = null;
			if (contact.surface.selection) {
				if (contact.surface.kind === "background" || contact.surface.kind === "connection") {
					mode = "marquee";
					onMarqueeStart?.(contact.start);
				} else mode = "selection";
			} else if (contact.surface.draggable) mode = "structural";
			else if (contact.surface.kind === "background" || contact.surface.kind === "connection") {
				mode = "pan";
				camera.stopAllPan();
				camera.panBy(point.x - contact.start.x, point.y - contact.start.y, false);
				return true;
			} else mode = "blocked";
		}
		if (mode === "pan") camera.panBy(point.x - previous.x, point.y - previous.y, false);
		if (mode === "marquee") onMarqueeMove?.(point);
		return mode === "pan" || contact.surface.cameraEligible;
	};

	return {
		reset,
		syncScope,
		longPress,
		ownsContextMenu: () => mode !== "blocked" && [...contacts.values()].some(contact => contact.surface),
		isCameraActive: () => mode === "pan" || mode === "pinch",
		ownsTouchDefaults: () => mode === "pan" || mode === "pinch" ||
			(mode !== "blocked" && contacts.size === 1 &&
				Boolean(contacts.values().next().value?.surface?.cameraEligible)),
		hasContacts: () => contacts.size > 0,
		getStructuralSurface: (id: number): Surface | null =>
			mode === "structural" && contacts.size === 1 ? contacts.get(id)?.surface ?? null : null,
		pointerDown: (id: number, point: Point, surface: Surface | null): boolean => {
			syncScope();
			const nextScope = getScope();
			if (!contacts.size) { scope = nextScope; mode = "pending"; }
			const usable = nextScope !== null && surface && isCurrent(surface) ? surface : null;
			contacts.set(id, { surface: usable, start: point, point, at: now() });
			if (!usable || [...contacts.values()].some(contact => !contact.surface)) {
				clearTimer();
				lastTap = null;
				mode = "blocked";
				cancelStructural();
				return false;
			}
			if (usable.cameraEligible) capture(id, usable);
			if (contacts.size > 1) {
				clearTimer();
				lastTap = null;
				cancelStructural();
				if ([...contacts.values()].every(contact =>
					contact.surface?.cameraEligible || contact.surface?.pinchEligible)) {
					camera.stopAllPan();
					mode = "pinch";
					for (const [id, contact] of contacts) {
						if (contact.surface && !contact.surface.cameraEligible) capture(id, contact.surface);
					}
					rebasePinch();
				} else mode = "blocked";
			} else {
				cancelStructural();
				if (usable.cameraEligible) camera.stopAllPan();
				if (usable.kind !== "resize") timer = setTimeout(longPress, config.longPressMs);
			}
			return mode === "pinch" || usable.cameraEligible;
		},
		pointerMove,
		pointerUp: (id: number, point: Point, cancelled = false): boolean => {
			if (!syncScope()) return false;
			const contact = contacts.get(id);
			if (!contact) return false;
			if (cancelled) {
				const owned = mode === "pan" || mode === "pinch" || Boolean(contact.surface?.cameraEligible);
				reset();
				return owned;
			}
			pointerMove(id, point);
			clearTimer();
			contact.point = point;
			const gesture = mode;
			if (gesture === "marquee") onMarqueeEnd?.();
			contacts.delete(id);
			if (contact.surface) {
				consume(id, contact.surface, point);
				release(id, contact.surface);
			}
			if (contacts.size) {
				if (gesture === "pinch" && contacts.size >= 2) rebasePinch();
				else if (gesture === "pinch") { mode = "pan"; pinch = null; }
				return gesture === "pinch" || gesture === "pan" || Boolean(contact.surface?.cameraEligible);
			}
			const tapScope = scope;
			scope = null;
			mode = "pending";
			pinch = null;
			if (contact.surface && tapScope && gesture === "pending" &&
				distance(contact.start, point) <= config.movementSlop) {
				const at = now();
				const double = contact.surface.doubleTap && lastTap?.key === contact.surface.key &&
					lastTap.scope === tapScope && at - lastTap.at <= config.doubleTapMs &&
					distance(lastTap.point, point) <= config.tapDistance;
				if (double) {
					lastTap = null;
					onDoubleTap(contact.surface, point);
				} else {
					lastTap = { key: contact.surface.key, scope: tapScope, point, at };
					onTap(contact.surface, point);
				}
			}
			return gesture === "pinch" || gesture === "pan" || Boolean(contact.surface?.cameraEligible);
		},
	};
}
