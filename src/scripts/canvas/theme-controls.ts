import type { CanvasTheme } from "./themes";

interface CanvasThemeControlsOptions {
	canvas: HTMLElement;
	theme: CanvasTheme;
	onDidChange?: () => void;
}

export function createCanvasThemeControls({ canvas, theme, onDidChange }: CanvasThemeControlsOptions) {
	const events = new AbortController();
	const cursorEdgeInset = theme.cursorEdgeInset;
	const existingPreloads = document.head.querySelectorAll<HTMLLinkElement>("link[data-canvas-cursor-preload]");
	const ownedPreloads: HTMLLinkElement[] = [];
	const preloads = theme.cursorPreloads.map((image, index) => {
		const existing = existingPreloads[index];
		if (existing) return existing;
		const link = document.createElement("link");
		link.rel = "preload";
		link.as = "image";
		link.href = image;
		link.dataset.canvasCursorPreload = "";
		ownedPreloads.push(link);
		document.head.appendChild(link);
		return link;
	});
	let activeTheme = theme;
	let disposed = false;

	const syncEdgeInset = (): boolean => {
		const inset = `${Math.ceil(cursorEdgeInset * Math.max(1, window.devicePixelRatio))}px`;
		if (canvas.style.getPropertyValue("--canvas-cursor-edge-inset") === inset) return false;
		canvas.style.setProperty("--canvas-cursor-edge-inset", inset);
		return true;
	};
	const setTheme = (next: CanvasTheme): void => {
		if (disposed) throw new Error("Canvas theme controls are disposed.");
		let changed = canvas.dataset.canvasTheme !== next.id;
		activeTheme = next;
		canvas.dataset.canvasTheme = next.id;
		for (const [property, value] of Object.entries(next.style)) {
			if (property === "--canvas-cursor-edge-inset" || canvas.style.getPropertyValue(property) === value) continue;
			canvas.style.setProperty(property, value);
			changed = true;
		}
		for (const [index, image] of next.cursorPreloads.entries()) {
			const link = preloads[index];
			if (link.getAttribute("href") !== image) link.setAttribute("href", image);
		}
		const insetChanged = syncEdgeInset();
		if (changed || insetChanged) onDidChange?.();
	};
	setTheme(theme);
	window.addEventListener("resize", () => {
		if (syncEdgeInset()) onDidChange?.();
	}, { signal: events.signal });

	return {
		setTheme,
		cycleTheme: (themes: readonly CanvasTheme[]): void => {
			const index = themes.findIndex(candidate => candidate.id === activeTheme.id);
			if (index === -1) throw new Error("Cannot cycle an unregistered canvas theme.");
			setTheme(themes[(index + 1) % themes.length]);
		},
		dispose: (): void => {
			disposed = true;
			events.abort();
			for (const link of ownedPreloads) link.remove();
		},
	};
}
