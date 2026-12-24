import type { CanvasThemeDefinition } from "../../src/scripts/canvas/themes";

export function createTestCanvasTheme(size = 24): CanvasThemeDefinition {
	const center = Math.floor(size / 2);
	return {
		id: "test-pink",
		label: "Test pink",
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
			size,
			normal: { image: "/cursors/theme-fixture/normal.png", hotspot: [3, 2] },
			click: { image: "/cursors/theme-fixture/click.png", heldImage: "/cursors/theme-fixture/click-held.png", hotspot: [6, 2] },
			scrollbar: {
				image: "/cursors/theme-fixture/scrollbar-hover.png",
				heldImage: "/cursors/theme-fixture/scrollbar-held.png", hotspot: [center, center],
			},
			resize: { image: "/cursors/theme-fixture/resize.png", hotspot: [center, center] },
			move: { image: "/cursors/theme-fixture/move.png", hotspot: [center, center] },
		},
	};
}
