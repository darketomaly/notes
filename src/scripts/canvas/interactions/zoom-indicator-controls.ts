import type { CameraControls } from "./camera-controls";
import { positionCanvasOverlay } from "../overlay-position";
import type { Point } from "../model";

interface CreateZoomIndicatorControlsOptions {
	canvas: HTMLElement;
	zoomIndicator: HTMLElement;
	zoomMenu: HTMLElement;
	cameraControls: Pick<CameraControls, "getState" | "setZoomAtViewportPoint" | "stopAllPan" | "panBy">;
	getItemElements: () => Iterable<HTMLElement>;
}

export interface ZoomIndicatorControls {
	refresh: () => void;
	closeMenu: () => void;
	handleIndicatorClick: (event: MouseEvent) => void;
	handleMenuPointerDown: (event: PointerEvent) => void;
	handleResetClick: (event: MouseEvent) => void;
	handleCenterClick: (event: MouseEvent) => void;
	handleDocumentPointerDown: (target: EventTarget | null) => void;
}

export function createZoomIndicatorControls({
	canvas,
	zoomIndicator,
	zoomMenu,
	cameraControls,
	getItemElements,
}: CreateZoomIndicatorControlsOptions): ZoomIndicatorControls {
	let isMenuOpen = false;

	const setExpandedState = (expanded: boolean): void => {
		zoomIndicator.setAttribute("aria-expanded", expanded ? "true" : "false");
	};

	const positionMenu = (): void => {
		const canvasRect = canvas.getBoundingClientRect();
		const indicatorRect = zoomIndicator.getBoundingClientRect();
		const previousHidden = zoomMenu.hidden;
		zoomMenu.hidden = false;
		const menuWidth = zoomMenu.offsetWidth || 160;
		const menuHeight = zoomMenu.offsetHeight || 48;
		zoomMenu.hidden = previousHidden;

		const verticalGap = 8;
		positionCanvasOverlay(canvas, zoomMenu, {
			x: indicatorRect.right - canvasRect.left - menuWidth,
			y: indicatorRect.top - canvasRect.top - menuHeight - verticalGap,
		});
	};

	const openMenu = (): void => {
		positionMenu();
		zoomMenu.hidden = false;
		isMenuOpen = true;
		setExpandedState(true);
	};

	const closeMenu = (): void => {
		zoomMenu.hidden = true;
		isMenuOpen = false;
		setExpandedState(false);
	};

	const getCanvasCenterViewportPoint = (): { x: number; y: number } => ({
		x: canvas.clientWidth / 2,
		y: canvas.clientHeight / 2,
	});

	const getCentralItemCenter = (): Point | null => {
		const centers: Point[] = [];
		let left = Infinity;
		let top = Infinity;
		let right = -Infinity;
		let bottom = -Infinity;
		for (const element of getItemElements()) {
			const x = element.offsetLeft;
			const y = element.offsetTop;
			const width = element.offsetWidth;
			const height = element.offsetHeight;
			left = Math.min(left, x);
			top = Math.min(top, y);
			right = Math.max(right, x + width);
			bottom = Math.max(bottom, y + height);
			centers.push({ x: x + width / 2, y: y + height / 2 });
		}
		if (centers.length === 0) return null;
		const center = { x: (left + right) / 2, y: (top + bottom) / 2 };
		let closest: Point | null = null;
		let closestDistance = Infinity;
		for (const point of centers) {
			const distance = (point.x - center.x) ** 2 + (point.y - center.y) ** 2;
			if (distance < closestDistance) {
				closest = point;
				closestDistance = distance;
			}
		}
		return closest;
	};

	const refresh = (): void => {
		const zoomPercent = Math.round(cameraControls.getState().zoom * 100);
		const label = `${zoomPercent}%`;
		zoomIndicator.textContent = label;
		zoomIndicator.setAttribute("aria-label", `Zoom level ${label}`);
		if (isMenuOpen) {
			positionMenu();
		}
	};

	refresh();
	closeMenu();

	return {
		refresh,
		closeMenu,
		handleIndicatorClick: (event): void => {
			event.preventDefault();
			event.stopPropagation();
			if (isMenuOpen) {
				closeMenu();
				return;
			}
			openMenu();
		},
		handleMenuPointerDown: (event): void => {
			event.stopPropagation();
		},
		handleResetClick: (event): void => {
			event.preventDefault();
			event.stopPropagation();
			cameraControls.setZoomAtViewportPoint(getCanvasCenterViewportPoint(), 1);
			closeMenu();
		},
		handleCenterClick: (event): void => {
			event.preventDefault();
			event.stopPropagation();
			const target = getCentralItemCenter();
			if (target) {
				cameraControls.stopAllPan();
				const camera = cameraControls.getState();
				const center = getCanvasCenterViewportPoint();
				cameraControls.panBy(
					center.x - (target.x * camera.zoom + camera.x),
					center.y - (target.y * camera.zoom + camera.y),
					false,
				);
			}
			closeMenu();
		},
		handleDocumentPointerDown: (target): void => {
			if (!isMenuOpen) {
				return;
			}

			if (
				target instanceof HTMLElement &&
				(target.closest("#zoom-menu") || target.closest("#zoom-indicator"))
			) {
				return;
			}
			closeMenu();
		},
	};
}
