import type { Point } from "./model";

export function getCanvasVisibleBounds(canvas: HTMLElement) {
	const rect = canvas.getBoundingClientRect();
	const viewport = window.visualViewport;
	const styles = getComputedStyle(canvas);
	const inset = (side: string): number => parseFloat(styles.getPropertyValue(`--canvas-safe-${side}`)) || 0;
	return {
		left: Math.max(0, (viewport?.offsetLeft ?? 0) - rect.left) + inset("left") + 8,
		top: Math.max(0, (viewport?.offsetTop ?? 0) - rect.top) + inset("top") + 8,
		right: Math.min(rect.width, (viewport?.offsetLeft ?? 0) + (viewport?.width ?? innerWidth) - rect.left) - inset("right") - 8,
		bottom: Math.min(rect.height, (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight) - rect.top) - inset("bottom") - 8,
	};
}

export function positionCanvasOverlay(canvas: HTMLElement, overlay: HTMLElement, point: Point): void {
	const bounds = getCanvasVisibleBounds(canvas);
	const rect = canvas.getBoundingClientRect();
	const header = canvas.querySelector(".canvas-top-chrome")?.getBoundingClientRect();
	const footer = canvas.querySelector(".canvas-chrome-footer")?.getBoundingClientRect();
	const top = Math.max(bounds.top, header ? header.bottom - rect.top + 6 : bounds.top);
	const bottom = Math.min(bounds.bottom, footer ? footer.top - rect.top - 6 : bounds.bottom);
	// A short keyboard viewport may not leave a content strip; keep the panel scrollable and reachable.
	const minimumTop = bottom - top >= 44 ? top : bounds.top;
	const maximumBottom = bottom - top >= 44 ? bottom : bounds.bottom;
	overlay.style.maxWidth = `${Math.max(0, bounds.right - bounds.left)}px`;
	overlay.style.maxHeight = `${Math.max(0, maximumBottom - minimumTop)}px`;
	const hidden = overlay.hidden;
	overlay.hidden = false;
	const width = overlay.offsetWidth;
	const height = overlay.offsetHeight;
	overlay.hidden = hidden;
	overlay.style.left = `${Math.max(bounds.left, Math.min(point.x, bounds.right - width))}px`;
	overlay.style.top = `${Math.max(minimumTop, Math.min(point.y, maximumBottom - height))}px`;
	overlay.style.right = "auto";
}
