import { describe, expect, it } from "vitest";
import {
	buildPublicBoardShareUrl,
	buildUrlWithBoardId,
	buildUrlWithPersistenceContext,
	buildUrlWithPageTitle,
	normalizeBoardId,
	normalizeOwnerUserId,
	normalizeWorkspaceId,
	parseBoardIdFromUrl,
	parsePersistenceContextFromUrl,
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

describe("parsePersistenceContextFromUrl", () => {
	it("reads workspace and owner context from query", () => {
		expect(
			parsePersistenceContextFromUrl(
				"https://notes.darketomaly.com/?workspaceId=team&ownerUserId=42",
			),
		).toEqual({
			workspaceId: "team",
			ownerUserId: "42",
		});
	});

	it("normalizes invalid values to null", () => {
		expect(
			parsePersistenceContextFromUrl(
				"https://notes.darketomaly.com/?workspaceId=%20%20&ownerUserId=abc",
			),
		).toEqual({
			workspaceId: null,
			ownerUserId: null,
		});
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

describe("buildUrlWithPageTitle", () => {
	it("writes the title query parameter", () => {
		expect(
			buildUrlWithPageTitle("https://notes.darketomaly.com/?board=board-99", "Notes | Home"),
		).toBe("https://notes.darketomaly.com/?board=board-99&title=Notes+%7C+Home");
	});

	it("preserves hash fragments", () => {
		expect(buildUrlWithPageTitle("https://notes.darketomaly.com/#tools", "Home")).toBe(
			"https://notes.darketomaly.com/?title=Home#tools",
		);
	});

	it("returns the same URL for invalid title values", () => {
		expect(buildUrlWithPageTitle("https://notes.darketomaly.com/?board=x", "   ")).toBe(
			"https://notes.darketomaly.com/?board=x",
		);
	});
});

describe("buildUrlWithPersistenceContext", () => {
	it("writes workspace and owner context query parameters", () => {
		expect(
			buildUrlWithPersistenceContext(
				"https://notes.darketomaly.com/?board=board-99",
				{ workspaceId: "team", ownerUserId: "42" },
			),
		).toBe(
			"https://notes.darketomaly.com/?board=board-99&workspaceId=team&ownerUserId=42",
		);
	});

	it("removes workspace and owner context when null", () => {
		expect(
			buildUrlWithPersistenceContext(
				"https://notes.darketomaly.com/?board=board-99&workspaceId=team&ownerUserId=42",
				{ workspaceId: null, ownerUserId: null },
			),
		).toBe("https://notes.darketomaly.com/?board=board-99");
	});
});

describe("buildPublicBoardShareUrl", () => {
	it("keeps only board/title sharing context and strips owner/workspace params", () => {
		expect(
			buildPublicBoardShareUrl(
				"https://notes.darketomaly.com/?board=old&title=Old&workspaceId=team&ownerUserId=42",
				"board-99",
				"Notes | Company",
			),
		).toBe("https://notes.darketomaly.com/?board=board-99&title=Notes+%7C+Company");
	});

	it("preserves hash fragments while stripping owner/workspace params", () => {
		expect(
			buildPublicBoardShareUrl(
				"https://notes.darketomaly.com/?workspaceId=team&ownerUserId=42#tools",
				"board-99",
				"Company",
			),
		).toBe("https://notes.darketomaly.com/?board=board-99&title=Company#tools");
	});
});

describe("workspace and owner normalizers", () => {
	it("normalizes workspace ids", () => {
		expect(normalizeWorkspaceId(" team ")).toBe("team");
		expect(normalizeWorkspaceId("")).toBeNull();
	});

	it("normalizes owner user ids", () => {
		expect(normalizeOwnerUserId(" 42 ")).toBe("42");
		expect(normalizeOwnerUserId(77)).toBe("77");
		expect(normalizeOwnerUserId("abc")).toBeNull();
		expect(normalizeOwnerUserId("0")).toBeNull();
	});
});
