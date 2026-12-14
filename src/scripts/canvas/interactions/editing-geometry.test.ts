import { describe, expect, it } from "vitest";
import { getEditingRevealOffset } from "./editing-geometry";

describe("display-only editing reveal", () => {
	const bounds = { left: 8, top: 60, right: 312, bottom: 240 };
	it("uses the minimum shift to reveal a keyboard-obscured caret and remains stable on the next frame", () => {
		const anchor = { left: 100, right: 100, top: 410, bottom: 432 };
		const offset = getEditingRevealOffset(anchor, bounds, { x: 0, y: 0 }, 12);
		expect(offset).toEqual({ x: 0, y: -204 });
		expect(getEditingRevealOffset({ ...anchor, top: 206, bottom: 228 }, bounds, offset, 12)).toEqual(offset);
	});
	it("restores the original view when a new caret fits without a reveal", () => {
		expect(getEditingRevealOffset({ left: 100, right: 100, top: -84, bottom: -62 },
			bounds, { x: 0, y: -204 }, 12)).toEqual({ x: 0, y: 0 });
	});
	it("shrinks padding to retain the whole caret in a short rotated viewport", () => {
		expect(getEditingRevealOffset({ left: 100, right: 100, top: 180, bottom: 202 },
			{ ...bounds, top: 8, bottom: 32 }, { x: 0, y: 0 }, 12)).toEqual({ x: 0, y: -171 });
	});
	it("respects horizontal visual viewport offsets without touching item coordinates", () => {
		expect(getEditingRevealOffset({ left: 320, right: 320, top: 100, bottom: 122 },
			bounds, { x: 0, y: 0 }, 12)).toEqual({ x: -20, y: 0 });
	});
});
