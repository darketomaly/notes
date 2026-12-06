import { describe, expect, it } from "vitest";
import {
	buildUrlWithBoardId,
	normalizeBoardId,
	parseBoardIdFromUrl,
} from "./url-state";

describe("normalizeBoardId", () => {
	it("normalizes non-empty board IDs", () => {
		expect(normalizeBoardId("  board-1  ")).toBe("board-1");
	});

	it("returns null for invalid board IDs", () => {
		expect(normalizeBoardId("   ")).toBeNull();
		expect(normalizeBoardId(null)).toBeNull();
	});
});

describe("parseBoardIdFromUrl", () => {
	it("reads board ID from URL query", () => {
		expect(parseBoardIdFromUrl("https://notes.darketomaly.com/?board=abc123")).toBe("abc123");
	});

	it("falls back to hash board ID", () => {
		expect(parseBoardIdFromUrl("https://notes.darketomaly.com/#board=hash-1")).toBe("hash-1");
		expect(parseBoardIdFromUrl("https://notes.darketomaly.com/#hash-direct-2")).toBe(
			"hash-direct-2",
		);
	});

	it("returns null when board query is missing", () => {
		expect(parseBoardIdFromUrl("https://notes.darketomaly.com/?foo=bar")).toBeNull();
	});
});

describe("buildUrlWithBoardId", () => {
	it("writes the board ID query parameter", () => {
		expect(buildUrlWithBoardId("https://notes.darketomaly.com/?foo=bar", "board-99")).toBe(
			"https://notes.darketomaly.com/?foo=bar&board=board-99",
		);
	});

	it("preserves hash fragments", () => {
		expect(buildUrlWithBoardId("https://notes.darketomaly.com/#tools", "board-99")).toBe(
			"https://notes.darketomaly.com/?board=board-99#tools",
		);
	});
});
