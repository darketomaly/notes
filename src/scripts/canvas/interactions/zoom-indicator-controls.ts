import type { CameraControls } from "./camera-controls";

interface CreateZoomIndicatorControlsOptions {
	canvas: HTMLElement;
	zoomIndicator: HTMLElement;
	zoomMenu: HTMLElement;
	cameraControls: Pick<CameraControls, "getState" | "setZoomAtViewportPoint">;
}

export interface ZoomIndicatorControls {
	refresh: () => void;
	closeMenu: () => void;
	handleIndicatorClick: (event: MouseEvent) => void;
	handleMenuPointerDown: (event: PointerEvent) => void;
	handleResetClick: (event: MouseEvent) => void;
	handleDocumentPointerDown: (target: EventTarget | null) => void;
}

export function createZoomIndicatorControls({
	canvas,
	zoomIndicator,
	zoomMenu,
	cameraControls,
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

		const horizontalPadding = 8;
		const verticalGap = 8;
		const viewport = window.visualViewport;
		const minimumLeft = Math.max(horizontalPadding,
			(viewport?.offsetLeft ?? 0) - canvasRect.left + horizontalPadding);
		const maximumLeft = Math.max(
			minimumLeft,
			Math.min(canvasRect.width, (viewport?.offsetLeft ?? 0) +
				(viewport?.width ?? window.innerWidth) - canvasRect.left) - menuWidth - horizontalPadding,
		);
		const desiredLeft = indicatorRect.right - canvasRect.left - menuWidth;
		const left = Math.min(Math.max(desiredLeft, minimumLeft), maximumLeft);

		const minimumTop = Math.max(horizontalPadding,
			(viewport?.offsetTop ?? 0) - canvasRect.top + horizontalPadding);
		const maximumTop = Math.max(minimumTop,
			Math.min(canvasRect.height, (viewport?.offsetTop ?? 0) +
				(viewport?.height ?? window.innerHeight) - canvasRect.top) - menuHeight - horizontalPadding);
		let top = indicatorRect.top - canvasRect.top - menuHeight - verticalGap;
		if (top < minimumTop) top = indicatorRect.bottom - canvasRect.top + verticalGap;
		top = Math.min(Math.max(top, minimumTop), maximumTop);

		zoomMenu.style.left = `${left}px`;
		zoomMenu.style.top = `${top}px`;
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
