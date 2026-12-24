import { describe, expect, it } from "vitest";
import { createTestCanvasTheme } from "../../../tests/fixtures/canvas-theme";
import { defineCanvasTheme } from "./themes";

describe("canvas theme definitions", () => {
	it.each([0, -1, 24.5, Infinity])("rejects invalid cursor dimensions %s", size => {
		expect(() => defineCanvasTheme(createTestCanvasTheme(size))).toThrow("Invalid cursor size");
	});

	it.each([-1, 24, 2.5])("rejects hotspots outside whole image coordinates %s", coordinate => {
		const theme = createTestCanvasTheme();
		expect(() => defineCanvasTheme({
			...theme, cursors: { ...theme.cursors, click: { ...theme.cursors.click, hotspot: [coordinate, 2] } },
		})).toThrow("Invalid cursor hotspot");
	});
});
