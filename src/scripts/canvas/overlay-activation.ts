const ACTIVATION_CHAIN_MAX_MS = 800;
const ACTIVATION_CHAIN_SLOP = 8;

export function createCanvasOverlayActivationGuard(canvas: HTMLElement, overlay: HTMLElement, signal: AbortSignal) {
	let activation: { x: number; y: number; at: number } | null = null;
	for (const name of ["mousedown", "click", "dblclick"] as const) {
		canvas.addEventListener(name, event => {
			if (name === "mousedown" && event.detail === 1) activation = null;
			if (!overlay.hidden || !activation || event.detail < 2 ||
				event.timeStamp - activation.at > ACTIVATION_CHAIN_MAX_MS ||
				Math.hypot(event.clientX - activation.x, event.clientY - activation.y) > ACTIVATION_CHAIN_SLOP) return;
			// A repeated click must not reach canvas content exposed by a closing overlay.
			event.preventDefault();
			event.stopImmediatePropagation();
		}, { capture: true, signal });
	}
	return (event: MouseEvent): void => {
		activation = event.detail > 0 ? { x: event.clientX, y: event.clientY, at: event.timeStamp } : null;
	};
}
