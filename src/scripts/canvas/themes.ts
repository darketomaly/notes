type Rgb = readonly [number, number, number];

interface ThemeCursor {
	readonly image: string;
	readonly hotspot: readonly [number, number];
	readonly size?: number;
}

interface ThemeHandCursor extends ThemeCursor {
	readonly heldImage: string;
}

export interface CanvasThemeDefinition {
	readonly id: string;
	readonly label: string;
	readonly colors: {
		readonly glow: Rgb;
		readonly focus: Rgb;
		readonly checklist: Rgb;
		readonly activeBorder: string;
		readonly activeBackground: string;
		readonly progress: string;
		readonly accessHoverBorder: string;
		readonly accessHoverBackground: string;
	};
	readonly cursors: {
		readonly size: number;
		readonly normal: ThemeCursor;
		readonly click: ThemeHandCursor;
		readonly scrollbar: ThemeHandCursor;
		readonly resize: ThemeCursor;
		readonly move: ThemeCursor;
	};
}

const CANVAS_CURSOR_EDGE_INSET = 24;

export function defineCanvasTheme({ id, label, colors, cursors }: CanvasThemeDefinition) {
	if (!Number.isInteger(cursors.size) || cursors.size <= 0) {
		throw new Error(`Invalid cursor size for canvas theme "${id}".`);
	}
	for (const cursor of [cursors.normal, cursors.click, cursors.scrollbar, cursors.resize, cursors.move]) {
		const size = cursor.size ?? cursors.size;
		if (!Number.isInteger(size) || size <= 0) {
			throw new Error(`Invalid cursor size for canvas theme "${id}".`);
		}
		if (cursor.hotspot.some(coordinate => !Number.isInteger(coordinate) || coordinate < 0 || coordinate >= size)) {
			throw new Error(`Invalid cursor hotspot for canvas theme "${id}".`);
		}
	}
	const cursorValue = (cursor: ThemeCursor, fallback: string): string =>
		`url("${cursor.image}") ${cursor.hotspot.join(" ")}, ${fallback}`;
	const handValue = (image: string, hotspot: string, fallback: string): string =>
		`url("${image}") var(${hotspot}), ${fallback}`;
	return {
		id,
		label,
		cursorSize: cursors.size,
		cursorEdgeInset: CANVAS_CURSOR_EDGE_INSET,
		cursorPreloads: [cursors.click.heldImage, cursors.scrollbar.heldImage],
		style: {
			"--glow-rgb": colors.glow.join(", "),
			"--canvas-focus-ring-rgb": colors.focus.join(", "),
			"--checklist-checked-rgb": colors.checklist.join(", "),
			"--canvas-active-border": colors.activeBorder,
			"--canvas-active-background": colors.activeBackground,
			"--canvas-progress-accent": colors.progress,
			"--canvas-access-hover-border": colors.accessHoverBorder,
			"--canvas-access-hover-background": colors.accessHoverBackground,
			"--canvas-cursor-edge-inset": `${CANVAS_CURSOR_EDGE_INSET}px`,
			"--canvas-cursor-click-hotspot": cursors.click.hotspot.join(" "),
			"--canvas-cursor-scrollbar-hotspot": cursors.scrollbar.hotspot.join(" "),
			"--canvas-cursor-default": cursorValue(cursors.normal, "default"),
			"--canvas-cursor-click": handValue(cursors.click.image, "--canvas-cursor-click-hotspot", "pointer"),
			"--canvas-cursor-click-held": handValue(cursors.click.heldImage, "--canvas-cursor-click-hotspot", "pointer"),
			"--canvas-cursor-scrollbar": handValue(cursors.scrollbar.image, "--canvas-cursor-scrollbar-hotspot", "grab"),
			"--canvas-cursor-scrollbar-held": handValue(cursors.scrollbar.heldImage, "--canvas-cursor-scrollbar-hotspot", "grabbing"),
			"--canvas-cursor-resize": cursorValue(cursors.resize, "nwse-resize"),
			"--canvas-cursor-move": cursorValue(cursors.move, "move"),
		},
	} as const;
}

export type CanvasTheme = ReturnType<typeof defineCanvasTheme>;

const BLUE_CURSORS = {
	size: 24,
	normal: { image: "/cursors/normal.png", hotspot: [5, 2] },
	click: { image: "/cursors/click.png", heldImage: "/cursors/click-held.png", hotspot: [8, 2] },
	scrollbar: { image: "/cursors/scrollbar-hover.png", heldImage: "/cursors/scrollbar-held.png", hotspot: [12, 16] },
	resize: { image: "/cursors/resize.png", hotspot: [12, 12] },
	move: { image: "/cursors/move.png", hotspot: [12, 12] },
} as const;

export const DEFAULT_CANVAS_THEME = defineCanvasTheme({
	id: "blue",
	label: "Frost",
	colors: {
		glow: [36, 74, 114],
		focus: [126, 166, 255],
		checklist: [53, 103, 158],
		activeBorder: "#8eb3ff",
		activeBackground: "#344667",
		progress: "#aac3ff",
		accessHoverBorder: "#5f79ad",
		accessHoverBackground: "#263248",
	},
	cursors: BLUE_CURSORS,
});

export const PINK_CANVAS_THEME = defineCanvasTheme({
	id: "pink",
	label: "Barbie",
	colors: {
		glow: [168, 54, 113],
		focus: [255, 142, 210],
		checklist: [161, 59, 117],
		activeBorder: "#ff8ed2",
		activeBackground: "#65334f",
		progress: "#ffafd9",
		accessHoverBorder: "#a85c87",
		accessHoverBackground: "#482638",
	},
	cursors: {
		size: 24,
		normal: { image: "/cursors/pink/normal.png", hotspot: [5, 2] },
		click: { image: "/cursors/pink/click.png", heldImage: "/cursors/pink/click-held.png", hotspot: [9, 2] },
		scrollbar: {
			image: "/cursors/pink/scrollbar-hover.png",
			heldImage: "/cursors/pink/scrollbar-held.png", hotspot: [12, 16],
		},
		resize: { image: "/cursors/pink/resize.png", hotspot: [12, 12] },
		move: { image: "/cursors/pink/move.png", hotspot: [12, 12] },
	},
});

export const RED_CANVAS_THEME = defineCanvasTheme({
	id: "red",
	label: "Demon",
	colors: {
		glow: [168, 54, 54],
		focus: [255, 143, 143],
		checklist: [161, 59, 59],
		activeBorder: "#ff8f8f",
		activeBackground: "#653333",
		progress: "#ffb0b0",
		accessHoverBorder: "#a85c5c",
		accessHoverBackground: "#482626",
	},
	cursors: {
		size: 31,
		normal: { image: "/cursors/red/normal.png", hotspot: [7, 2] },
		click: { image: "/cursors/red/click.png", heldImage: "/cursors/red/click-held.png", hotspot: [14, 3], size: 37 },
		scrollbar: {
			image: "/cursors/red/scrollbar-hover.png",
			heldImage: "/cursors/red/scrollbar-held.png", hotspot: [19, 20], size: 37,
		},
		resize: { image: "/cursors/red/resize.png", hotspot: [15, 15] },
		move: { image: "/cursors/red/move.png", hotspot: [15, 15] },
	},
});

export const CANVAS_THEMES: readonly CanvasTheme[] = [DEFAULT_CANVAS_THEME, PINK_CANVAS_THEME, RED_CANVAS_THEME];
