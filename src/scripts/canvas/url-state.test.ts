import { afterEach, describe, expect, it, vi } from "vitest";
import {
	buildUrlWithoutBoardShareContext,
	buildPublicBoardShareUrl,
	buildUrlWithBoardId,
	buildUrlWithPageTitle,
	hasBoardShareContextInUrl,
	createCanvasUrlStateController,
	normalizeBoardId,
	parseBoardIdFromUrl,
} from "./url-state";

afterEach(() => {
	vi.unstubAllGlobals();
});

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

describe("buildUrlWithoutBoardShareContext", () => {
	it("removes board/title and legacy owner/workspace query params", () => {
		expect(
			buildUrlWithoutBoardShareContext(
				"https://notes.darketomaly.com/?board=company&title=Notes+%7C+Company&workspaceId=team&ownerUserId=42&foo=bar",
			),
		).toBe("https://notes.darketomaly.com/?foo=bar");
	});

	it("preserves hash fragments while stripping share context", () => {
		expect(
			buildUrlWithoutBoardShareContext(
				"https://notes.darketomaly.com/?board=company&title=Company#tools",
			),
		).toBe("https://notes.darketomaly.com/#tools");
	});

	it("removes board/title and legacy owner/workspace hash query context", () => {
		expect(
			buildUrlWithoutBoardShareContext(
				"https://notes.darketomaly.com/#board=company&title=Company&workspaceId=team&ownerUserId=42",
			),
		).toBe("https://notes.darketomaly.com/");
	});

	it("preserves non-share hash query params", () => {
		expect(
			buildUrlWithoutBoardShareContext(
				"https://notes.darketomaly.com/?board=company#foo=bar&title=Company",
			),
		).toBe("https://notes.darketomaly.com/#foo=bar");
	});

	it("clears direct hash board ID when provided as explicit boardIdToClear", () => {
		expect(
			buildUrlWithoutBoardShareContext(
				"https://notes.darketomaly.com/#company",
				"board",
				"title",
				"workspaceId",
				"ownerUserId",
				"company",
			),
		).toBe("https://notes.darketomaly.com/");
	});

	it("preserves direct hash values that do not match boardIdToClear", () => {
		expect(
			buildUrlWithoutBoardShareContext(
				"https://notes.darketomaly.com/#tools",
				"board",
				"title",
				"workspaceId",
				"ownerUserId",
				"company",
			),
		).toBe("https://notes.darketomaly.com/#tools");
	});

	it("clears any direct hash token when clearDirectHashToken is enabled", () => {
		expect(
			buildUrlWithoutBoardShareContext(
				"https://notes.darketomaly.com/#tools",
				"board",
				"title",
				"workspaceId",
				"ownerUserId",
				null,
				true,
			),
		).toBe("https://notes.darketomaly.com/");
	});
});

describe("hasBoardShareContextInUrl", () => {
	it("detects board share context in query", () => {
		expect(
			hasBoardShareContextInUrl(
				"https://notes.darketomaly.com/?board=company&title=Company",
			),
		).toBe(true);
	});

	describe("canvas URL controller Home transition", () => {
		function createWindow(href: string) {
			const location = { href, assign: vi.fn() };
			const parent = { postMessage: vi.fn() };
			const replaceState = vi.fn((_state, _unused, url: string) => {
				location.href = url;
			});
			vi.stubGlobal("window", {
				location,
				parent,
				document: { title: "Notes | Home" },
				history: { state: null, replaceState },
				addEventListener: vi.fn(),
				removeEventListener: vi.fn(),
			});
			return { location, parent, replaceState };
		}

		it("clears the shared URL without navigation or another ready handshake", () => {
			const { location, parent, replaceState } = createWindow(
				"https://notes.test/?board=company&title=Company&ownerUserId=42#board=company",
			);
			const controller = createCanvasUrlStateController();
			controller.clearBoardShareContext();

			expect(location.href).toBe("https://notes.test/");
			expect(replaceState).toHaveBeenCalledOnce();
			expect(location.assign).not.toHaveBeenCalled();
			expect(parent.postMessage).toHaveBeenCalledOnce();

			controller.replaceBoardId("guest-home");
			expect(new URL(location.href).searchParams.get("board")).toBe("guest-home");
			expect(parent.postMessage).toHaveBeenLastCalledWith({
				namespace: "notes-canvas-url-sync.v1",
				kind: "board-changed",
				boardId: "guest-home",
				pageTitle: "Notes | Home",
			}, "*");
			controller.dispose();
		});

		it("republishes Home even when its ID was synced before URL cleanup", () => {
			const { location, parent } = createWindow("https://notes.test/?board=guest-home");
			const controller = createCanvasUrlStateController();
			controller.clearBoardShareContext();
			controller.replaceBoardId("guest-home");

			expect(new URL(location.href).searchParams.get("board")).toBe("guest-home");
			expect(parent.postMessage).toHaveBeenCalledTimes(2);
			controller.dispose();
		});
	});

	it("detects board share context in hash query", () => {
		expect(
			hasBoardShareContextInUrl(
				"https://notes.darketomaly.com/#board=company&title=Company",
			),
		).toBe(true);
	});

	it("detects direct hash board id when provided explicit boardIdToClear", () => {
		expect(
			hasBoardShareContextInUrl(
				"https://notes.darketomaly.com/#company",
				"board",
				"title",
				"workspaceId",
				"ownerUserId",
				"company",
			),
		).toBe(true);
	});

	it("does not treat unrelated hash anchor as share context", () => {
		expect(
			hasBoardShareContextInUrl(
				"https://notes.darketomaly.com/#tools",
				"board",
				"title",
				"workspaceId",
				"ownerUserId",
				"company",
			),
		).toBe(false);
	});

	it("treats direct hash token as share context when clearDirectHashToken is enabled", () => {
		expect(
			hasBoardShareContextInUrl(
				"https://notes.darketomaly.com/#tools",
				"board",
				"title",
				"workspaceId",
				"ownerUserId",
				null,
				true,
			),
		).toBe(true);
	});
});
