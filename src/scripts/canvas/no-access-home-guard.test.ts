import { describe, expect, it } from "vitest";
import {
	isDismissedBoardRequest,
	normalizeBoardRequestId,
} from "./no-access-home-guard";

describe("normalizeBoardRequestId", () => {
	it("normalizes board request ids", () => {
		expect(normalizeBoardRequestId(" board-123 ")).toBe("board-123");
	});

	it("returns null for invalid board request ids", () => {
		expect(normalizeBoardRequestId("   ")).toBeNull();
		expect(normalizeBoardRequestId(null)).toBeNull();
		expect(normalizeBoardRequestId(undefined)).toBeNull();
	});
});

describe("isDismissedBoardRequest", () => {
	it("matches when the requested board id equals the dismissed board id", () => {
		expect(isDismissedBoardRequest(" board-123 ", "board-123")).toBe(true);
	});

	it("does not match when the ids differ", () => {
		expect(isDismissedBoardRequest("board-123", "board-456")).toBe(false);
	});

	it("does not match when either side is invalid", () => {
		expect(isDismissedBoardRequest("board-123", null)).toBe(false);
		expect(isDismissedBoardRequest("   ", "board-123")).toBe(false);
	});
});
