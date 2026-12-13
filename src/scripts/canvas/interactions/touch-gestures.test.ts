import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCameraControls } from "./camera-controls";
import { createTouchGestures, type TouchSurface } from "./touch-gestures";

const background: TouchSurface = { key: "background", kind: "background", cameraEligible: true, draggable: false, doubleTap: true };
const item: TouchSurface = { key: "item", kind: "item", cameraEligible: true, draggable: true, doubleTap: true };
const body: TouchSurface = { ...item, cameraEligible: false, draggable: false };

function setup(zoom = 1) {
	const canvas = {
		style: { setProperty: vi.fn() }, classList: { add: vi.fn(), remove: vi.fn() },
		clientWidth: 390, clientHeight: 844,
		getBoundingClientRect: () => ({ x: 0, y: 0, left: 0, top: 0, right: 390, bottom: 844,
			width: 390, height: 844, toJSON: () => ({}) }),
	};
	const itemsLayer = { style: { transform: "" } };
	const connectionsCameraLayer = { setAttribute: vi.fn() };
	const onChange = vi.fn();
	const onTransform = vi.fn();
	const camera = createCameraControls({ canvas, itemsLayer, connectionsCameraLayer, onChange, onTransform });
	camera.setState({ x: 30, y: 40, zoom });
	onTransform.mockClear();
	let scope: string | null = "owner:board";
	let current = true;
	const callbacks = {
		onTap: vi.fn(), onDoubleTap: vi.fn(), onLongPress: vi.fn(), cancelStructural: vi.fn(),
		capture: vi.fn(), release: vi.fn(), consume: vi.fn(),
	};
	const gestures = createTouchGestures({
		camera, getScope: () => scope, isCurrent: () => current, ...callbacks, now: () => Date.now(),
	});
	const tap = (surface = background, point = { x: 100, y: 100 }) => {
		gestures.pointerDown(1, point, surface);
		gestures.pointerUp(1, point);
	};
	return { camera, gestures, callbacks, onChange, onTransform, tap,
		setScope: (next: string | null) => { scope = next; }, removeTarget: () => { current = false; } };
}

describe("touch recognition and camera ownership", () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => setTimeout(() => callback(performance.now()), 16));
		vi.stubGlobal("cancelAnimationFrame", (id: ReturnType<typeof setTimeout>) => clearTimeout(id));
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it.each([299, 300, 301])("recognizes double tap at the %i ms boundary", delay => {
		const { tap, callbacks } = setup();
		tap();
		vi.advanceTimersByTime(delay);
		tap();
		expect(callbacks.onDoubleTap).toHaveBeenCalledTimes(delay <= 300 ? 1 : 0);
		expect(callbacks.onTap).toHaveBeenCalledTimes(delay <= 300 ? 1 : 2);
	});

	it.each([19.9, 20, 20.1])("uses viewport proximity %s without merging different targets", offset => {
		const { tap, callbacks } = setup();
		tap();
		tap(background, { x: 100 + offset, y: 100 });
		expect(callbacks.onDoubleTap).toHaveBeenCalledTimes(offset <= 20 ? 1 : 0);
		tap(item);
		expect(callbacks.onDoubleTap).toHaveBeenCalledTimes(offset <= 20 ? 1 : 0);
	});

	it.each([499, 500, 501])("opens long press at %i ms without a follow-up tap", delay => {
		const { gestures, callbacks } = setup();
		gestures.pointerDown(1, { x: 100, y: 100 }, item);
		vi.advanceTimersByTime(delay);
		expect(callbacks.onLongPress).toHaveBeenCalledTimes(delay >= 500 ? 1 : 0);
		gestures.pointerUp(1, { x: 100, y: 100 });
		expect(callbacks.onTap).toHaveBeenCalledTimes(delay >= 500 ? 0 : 1);
		expect(callbacks.onDoubleTap).not.toHaveBeenCalled();
		expect(vi.getTimerCount()).toBe(0);
	});

	it.each([7.9, 8, 8.1])("keeps long press within %s pixels of movement", movement => {
		const { gestures, callbacks, camera } = setup();
		gestures.pointerDown(1, { x: 100, y: 100 }, background);
		gestures.pointerMove(1, { x: 100 + movement, y: 100 });
		vi.advanceTimersByTime(500);
		gestures.pointerUp(1, { x: 100 + movement, y: 100 });
		expect(callbacks.onLongPress).toHaveBeenCalledTimes(movement <= 8 ? 1 : 0);
		expect(camera.getState().x).toBeCloseTo(movement <= 8 ? 30 : 30 + movement);
		expect(callbacks.onTap).not.toHaveBeenCalled();
	});

	it("pans the whole displacement, then tracks subpixel motion without tapping", () => {
		const { gestures, camera, callbacks } = setup(0.5);
		gestures.pointerDown(1, { x: 100, y: 100 }, background);
		gestures.pointerMove(1, { x: 110, y: 112 });
		gestures.pointerMove(1, { x: 110.25, y: 112.5 });
		expect(camera.getState()).toEqual({ x: 40.25, y: 52.5, zoom: 0.5 });
		gestures.pointerUp(1, { x: 110.25, y: 112.5 });
		expect(callbacks.onTap).not.toHaveBeenCalled();
		expect(callbacks.release).toHaveBeenCalledOnce();
	});

	it("applies final pointer coordinates even when move events were coalesced", () => {
		const { gestures, camera, callbacks } = setup();
		gestures.pointerDown(1, { x: 100, y: 100 }, background);
		gestures.pointerUp(1, { x: 130, y: 120 });
		expect(camera.getState()).toEqual({ x: 60, y: 60, zoom: 1 });
		expect(callbacks.onTap).not.toHaveBeenCalled();
		gestures.pointerDown(2, { x: 100, y: 100 }, background);
		gestures.pointerMove(2, { x: 120, y: 100 });
		gestures.pointerUp(2, { x: 125, y: 105 });
		expect(camera.getState()).toEqual({ x: 85, y: 65, zoom: 1 });
	});

	it("does not let an early native context menu bypass the long-press threshold", () => {
		const { gestures, callbacks } = setup();
		gestures.pointerDown(1, { x: 100, y: 100 }, item);
		vi.advanceTimersByTime(499);
		expect(gestures.longPress()).toBe(false);
		expect(gestures.ownsContextMenu()).toBe(true);
		vi.advanceTimersByTime(1);
		expect(callbacks.onLongPress).toHaveBeenCalledOnce();
		expect(gestures.longPress()).toBe(false);
		gestures.pointerUp(1, { x: 100, y: 100 });
		expect(gestures.ownsContextMenu()).toBe(false);
		expect(callbacks.onTap).not.toHaveBeenCalled();
	});

	it("zooms with distance and midpoint motion while retaining the world anchor", () => {
		const { gestures, camera } = setup(0.5);
		gestures.pointerDown(1, { x: 100, y: 100 }, background);
		gestures.pointerDown(2, { x: 200, y: 100 }, background);
		const anchor = camera.viewportToWorldPoint({ x: 150, y: 100 });
		gestures.pointerMove(1, { x: 80, y: 140 });
		gestures.pointerMove(2, { x: 220, y: 140 });
		expect(camera.getState().zoom).toBeCloseTo(0.7);
		expect(camera.worldToViewportPoint(anchor)).toEqual({ x: 150, y: 140 });
		gestures.pointerMove(1, { x: 120, y: 140 });
		gestures.pointerMove(2, { x: 180, y: 140 });
		expect(camera.getState().zoom).toBeCloseTo(0.3);
		expect(camera.worldToViewportPoint(anchor)).toEqual({ x: 150, y: 140 });
	});

	it("applies midpoint translation at unchanged zoom with one notification per contact move", () => {
		const { gestures, camera, onChange, onTransform } = setup(0.5);
		gestures.pointerDown(1, { x: 100, y: 100 }, background);
		gestures.pointerDown(2, { x: 200, y: 100 }, background);
		gestures.pointerMove(1, { x: 120, y: 130 });
		gestures.pointerMove(2, { x: 220, y: 130 });
		expect(camera.getState()).toEqual({ x: 50, y: 70, zoom: 0.5 });
		expect(onChange).toHaveBeenCalledTimes(2);
		expect(onTransform).not.toHaveBeenCalled();
		vi.advanceTimersByTime(16);
		expect(onTransform).toHaveBeenCalledOnce();
	});

	it("does not render an outgoing pinch frame after camera restoration", () => {
		const { gestures, camera, onTransform } = setup();
		gestures.pointerDown(1, { x: 100, y: 100 }, background);
		gestures.pointerDown(2, { x: 200, y: 100 }, background);
		gestures.pointerMove(2, { x: 250, y: 120 });
		gestures.reset();
		camera.setState({ x: 0, y: 0, zoom: 1 });
		vi.advanceTimersByTime(16);
		expect(camera.getState()).toEqual({ x: 0, y: 0, zoom: 1 });
		expect(onTransform).toHaveBeenCalledOnce();
	});

	it.each([0.1, 0.5, 1.01, 8])("keeps zoom limits/snap and anchor at ratio %s", ratio => {
		const { gestures, camera } = setup();
		gestures.pointerDown(1, { x: 100, y: 100 }, background);
		gestures.pointerDown(2, { x: 200, y: 100 }, background);
		const anchor = camera.viewportToWorldPoint({ x: 150, y: 100 });
		gestures.pointerMove(2, { x: 100 + 100 * ratio, y: 100 });
		expect(camera.getState().zoom).toBe(ratio < 0.25 ? 0.25 : ratio > 4 ? 4 : ratio === 1.01 ? 1 : ratio);
		const actual = camera.worldToViewportPoint(anchor);
		if (ratio === 1.01) expect(Math.abs(actual.x - (100 + 50 * ratio))).toBeLessThanOrEqual(0.5);
		else expect(actual.x).toBeCloseTo(100 + 50 * ratio);
		expect(actual.y).toBe(100);
	});

	it("rebases added/lifted contacts without resuming an item drag or jumping", () => {
		const { gestures, camera, callbacks } = setup();
		gestures.pointerDown(1, { x: 100, y: 100 }, item);
		gestures.pointerMove(1, { x: 120, y: 100 });
		expect(gestures.getStructuralSurface(1)).toBe(item);
		const before = camera.getState();
		gestures.pointerDown(2, { x: 220, y: 100 }, background);
		expect(camera.getState()).toEqual(before);
		expect(gestures.getStructuralSurface(1)).toBeNull();
		expect(callbacks.cancelStructural).toHaveBeenCalledTimes(2);
		gestures.pointerMove(2, { x: 240, y: 100 });
		gestures.pointerDown(3, { x: 300, y: 100 }, background);
		const held = camera.getState();
		gestures.pointerUp(1, { x: 120, y: 100 });
		expect(camera.getState()).toEqual(held);
		gestures.pointerUp(3, { x: 300, y: 100 });
		expect(camera.getState()).toEqual(held);
		gestures.pointerMove(2, { x: 250, y: 110 });
		expect(camera.getState()).toEqual({ ...held, x: held.x + 10, y: held.y + 10 });
		gestures.pointerUp(2, { x: 250, y: 110 });
		expect(callbacks.onTap).not.toHaveBeenCalled();
	});

	it("does not steal native controls or overflowing text for a camera gesture", () => {
		const { gestures, camera, callbacks } = setup();
		const initial = camera.getState();
		gestures.pointerDown(1, { x: 100, y: 100 }, body);
		gestures.pointerDown(2, { x: 200, y: 100 }, background);
		gestures.pointerMove(2, { x: 300, y: 150 });
		vi.advanceTimersByTime(600);
		expect(camera.getState()).toEqual(initial);
		expect(callbacks.onLongPress).not.toHaveBeenCalled();
		gestures.reset();
		gestures.pointerDown(3, { x: 100, y: 100 }, null);
		gestures.pointerDown(4, { x: 200, y: 100 }, background);
		gestures.pointerMove(4, { x: 300, y: 150 });
		expect(camera.getState()).toEqual(initial);
	});

	it.each(["scope", "target", "cancel", "reset"] as const)("clears capture/timers on %s without stale activation", reason => {
		const { gestures, callbacks, setScope, removeTarget } = setup();
		gestures.pointerDown(1, { x: 100, y: 100 }, item);
		if (reason === "scope") setScope("other:board");
		if (reason === "target") removeTarget();
		if (reason === "cancel") gestures.pointerUp(1, { x: 100, y: 100 }, true);
		if (reason === "reset") gestures.reset();
		vi.advanceTimersByTime(600);
		gestures.pointerMove(1, { x: 130, y: 130 });
		gestures.pointerUp(1, { x: 130, y: 130 });
		expect(callbacks.onTap).not.toHaveBeenCalled();
		expect(callbacks.onLongPress).not.toHaveBeenCalled();
		expect(callbacks.release).toHaveBeenCalledOnce();
		expect(vi.getTimerCount()).toBe(0);
	});
});
