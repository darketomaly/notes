import type { CameraControls } from "./camera-controls";

interface CreateZoomIndicatorControlsOptions {
	zoomIndicator: HTMLElement;
	cameraControls: Pick<CameraControls, "getState">;
}

export interface ZoomIndicatorControls {
	refresh: () => void;
}

export function createZoomIndicatorControls({
	zoomIndicator,
	cameraControls,
}: CreateZoomIndicatorControlsOptions): ZoomIndicatorControls {
	const refresh = (): void => {
		const zoomPercent = Math.round(cameraControls.getState().zoom * 100);
		const label = `${zoomPercent}%`;
		zoomIndicator.textContent = label;
		zoomIndicator.setAttribute("aria-label", `Zoom level ${label}`);
	};

	refresh();
	return { refresh };
}
