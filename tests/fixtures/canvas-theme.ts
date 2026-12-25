import type { Locator } from "@playwright/test";
import type { CanvasThemeDefinition } from "../../src/scripts/canvas/themes";

export async function selectCanvasTheme(canvas: Locator, id: string) {
	await canvas.locator("#theme-picker-button").click();
	await canvas.locator(`[data-canvas-theme-choice="${id}"]`).click();
}

export async function readCanvasCursorAssets(canvas: Locator) {
	return canvas.evaluate(async element => {
		const style = getComputedStyle(element);
		return Promise.all(["default", "click", "click-held", "scrollbar", "scrollbar-held", "resize", "move"].map(async name => {
			const value = style.getPropertyValue(`--canvas-cursor-${name}`);
			const match = /url\(["']?([^"')]+)["']?\)\s+(\d+)\s+(\d+)/.exec(value);
			if (!match) throw new Error(`Missing cursor URL/hotspot: ${name}.`);
			const image = new Image();
			image.src = match[1];
			await image.decode();
			const surface = document.createElement("canvas");
			surface.width = image.naturalWidth;
			surface.height = image.naturalHeight;
			const context = surface.getContext("2d");
			if (!context) throw new Error("Missing cursor image context.");
			context.drawImage(image, 0, 0);
			const pixels = context.getImageData(0, 0, surface.width, surface.height).data;
			let opaquePixels = 0;
			let pinkPixels = 0;
			let redPixels = 0;
			let borderAlpha = 0;
			for (let y = 0; y < surface.height; y++) {
				for (let x = 0; x < surface.width; x++) {
					const offset = (y * surface.width + x) * 4;
					const [red, green, blue, alpha] = pixels.slice(offset, offset + 4);
					if (alpha >= 128) {
						opaquePixels++;
						if (red > green * 1.5 && blue > green * 1.3) pinkPixels++;
						if (red > green * 1.5 && red > blue * 1.5) redPixels++;
					}
					if (x === 0 || y === 0 || x === surface.width - 1 || y === surface.height - 1) {
						borderAlpha = Math.max(borderAlpha, alpha);
					}
				}
			}
			return {
				name, path: new URL(match[1], location.href).pathname,
				hotspotX: Number(match[2]), hotspotY: Number(match[3]),
				width: image.naturalWidth, height: image.naturalHeight,
				cornerAlpha: pixels[3], borderAlpha, opaquePixels, pinkPixels, redPixels,
				hotspotAlpha: context.getImageData(Number(match[2]), Number(match[3]), 1, 1).data[3],
			};
		}));
	});
}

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
