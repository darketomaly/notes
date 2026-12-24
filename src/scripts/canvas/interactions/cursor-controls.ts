const CURSOR_IMAGE_SIZE = 24;

const HELD_CURSORS = new Map([
	["pointer", "click"],
	["grab", "scrollbar"],
	["move", "move"],
	["nwse-resize", "resize"],
]);

export function createCanvasCursorControls(canvas: HTMLElement) {
	const events = new AbortController();
	const capture = { capture: true, signal: events.signal };
	let pointerId: number | null = null;
	let pressedTarget: Element | null = null;

	const syncEdgeInset = (): void => {
		const inset = `${Math.ceil(CURSOR_IMAGE_SIZE * Math.max(1, window.devicePixelRatio))}px`;
		if (canvas.style.getPropertyValue("--canvas-cursor-edge-inset") !== inset) {
			canvas.style.setProperty("--canvas-cursor-edge-inset", inset);
		}
	};
	syncEdgeInset();
	window.addEventListener("resize", syncEdgeInset, { signal: events.signal });

	const reset = (): void => {
		pointerId = null;
		pressedTarget = null;
		canvas.removeAttribute("data-cursor-held");
	};
	const release = (event: PointerEvent): void => {
		if (event.pointerId === pointerId) reset();
	};

	canvas.addEventListener("pointerdown", event => {
		if (event.pointerType !== "mouse" || event.button !== 0 || !event.isPrimary) return;
		reset();
		const target = event.target;
		if (!(target instanceof Element) || target.closest("button:disabled, [aria-disabled='true']")) return;
		// The native fallback keyword also identifies the shared cursor's semantic state.
		const keyword = getComputedStyle(target).cursor.split(",").at(-1)?.trim();
		const held = keyword ? HELD_CURSORS.get(keyword) : undefined;
		if (!held) return;
		pointerId = event.pointerId;
		pressedTarget = target;
		canvas.dataset.cursorHeld = held;
	}, capture);
	document.addEventListener("pointerup", release, capture);
	document.addEventListener("pointercancel", release, capture);
	canvas.addEventListener("lostpointercapture", release, capture);
	window.addEventListener("blur", reset, { signal: events.signal });
	window.addEventListener("pagehide", reset, { signal: events.signal });
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "hidden") reset();
	}, { signal: events.signal });

	return {
		reset,
		releaseElement: (element: Element): void => {
			if (pressedTarget && element.contains(pressedTarget)) reset();
		},
		dispose: (): void => {
			reset();
			events.abort();
		},
	};
}
