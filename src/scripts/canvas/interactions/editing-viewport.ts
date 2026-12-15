import type { CameraControls } from "./camera-controls";
import { getEditingCaretBounds, getEditingRevealOffset } from "./editing-geometry";
import { getCanvasVisibleBounds, positionCanvasOverlay } from "../overlay-position";

const EDITING_VIEWPORT = { padding: 12, shortHeight: 320, compactHeight: 220 };

interface EditingViewportOptions {
	canvas: HTMLElement;
	footer: HTMLElement;
	toolbar: HTMLElement;
	camera: CameraControls;
	getEditor: () => HTMLElement | null;
	onDock: (docked: boolean) => void;
}

export function createEditingViewport({ canvas, footer, toolbar, camera, getEditor, onDock }: EditingViewportOptions) {
	let frame: number | null = null;
	let suspended = false;
	let initialSize: { width: number; height: number } | null = null;
	let reconsiderLayout = true;
	const update = (): void => {
		frame = null;
		const editor = getEditor();
		if (!editor) return;
		const rect = canvas.getBoundingClientRect();
		const viewport = window.visualViewport;
		if (viewport && Math.abs(viewport.scale - 1) > 0.01) return;
		const visible = getCanvasVisibleBounds(canvas);
		if (!initialSize || rect.width !== initialSize.width) initialSize = { width: rect.width, height: rect.height };
		const occlusion = Math.max(0, rect.height - ((viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight) - rect.top));
		const visibleHeight = visible.bottom - visible.top;
		const docked = occlusion > 0 || visibleHeight + 16 < initialSize.height - 1 || visibleHeight < EDITING_VIEWPORT.shortHeight;
		onDock(docked);
		canvas.style.setProperty("--canvas-editing-visible-height", `${visible.bottom - visible.top}px`);
		canvas.classList.toggle("canvas-editing-keyboard", docked);
		canvas.classList.toggle("canvas-editing-short", visible.bottom - visible.top < EDITING_VIEWPORT.compactHeight);
		const header = canvas.querySelector<HTMLElement>(".canvas-top-chrome");
		const headerRect = header?.getBoundingClientRect();
		const top = Math.max(visible.top, headerRect?.height ? headerRect.bottom - rect.top + 6 : visible.top);
		const caret = getEditingCaretBounds(editor);
		if (!docked) canvas.classList.remove("canvas-editing-condensed");
		else if (reconsiderLayout || !canvas.classList.contains("canvas-editing-condensed")) {
			canvas.classList.remove("canvas-editing-condensed");
			const available = Math.min(visible.bottom, footer.getBoundingClientRect().top - rect.top - 6) - top;
			canvas.classList.toggle("canvas-editing-condensed", available < caret.bottom - caret.top + EDITING_VIEWPORT.padding * 2);
		}
		reconsiderLayout = false;
		const bounds = {
			...visible,
			top,
			bottom: Math.min(visible.bottom, footer.getBoundingClientRect().top - rect.top - 6),
		};
		if (!suspended) camera.setViewportOffset(getEditingRevealOffset({
			left: caret.left - rect.left, right: caret.right - rect.left,
			top: caret.top - rect.top, bottom: caret.bottom - rect.top,
		}, bounds, camera.getViewportOffset(), EDITING_VIEWPORT.padding));
		if (!docked) {
			const editorRect = editor.getBoundingClientRect();
			positionCanvasOverlay(canvas, toolbar, {
				x: editorRect.left - rect.left + editorRect.width / 2 - toolbar.offsetWidth / 2,
				y: editorRect.top - rect.top - toolbar.offsetHeight - 18,
			});
		}
	};
	const schedule = (): void => {
		if (frame === null) frame = requestAnimationFrame(update);
	};
	return {
		schedule,
		observeSize: (size: { width: number; height: number }) => {
			// Chrome supplies its existing measurement; active editing keeps the pre-keyboard baseline.
			if (!getEditor()) initialSize = { width: size.width, height: size.height };
		},
		start: () => {
			initialSize = { width: canvas.clientWidth, height: canvas.clientHeight };
			reconsiderLayout = true;
			suspended = false;
			schedule();
		},
		resume: () => { suspended = false; schedule(); },
		viewportChanged: () => { reconsiderLayout = true; suspended = false; schedule(); },
		suspend: () => { suspended = true; camera.setViewportOffset({ x: 0, y: 0 }); },
		reset: () => {
			if (frame !== null) cancelAnimationFrame(frame);
			frame = null;
			suspended = false;
			reconsiderLayout = true;
			canvas.style.removeProperty("--canvas-editing-visible-height");
			canvas.classList.remove("canvas-editing-keyboard", "canvas-editing-short", "canvas-editing-condensed");
			camera.setViewportOffset({ x: 0, y: 0 });
		},
	};
}
