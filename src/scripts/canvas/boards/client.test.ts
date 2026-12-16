import { describe, expect, it, vi } from "vitest";
import { createAccessibleBoardsClient } from "./client";
import { CanvasCloudAuthError } from "../cloud-persistence";

const response = (boards: unknown[] = [], nextCursor: string | null = null) =>
	new Response(JSON.stringify({ contractVersion: "notes-accessible-boards.v1", boards, nextCursor }));
const request = { userId: "7", query: "  100%_done  ", signal: new AbortController().signal };

describe("accessible boards client", () => {
	it("requests literal search and pagination with cookies, no cache and no actor/owner hints", async () => {
		const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = new URL(String(input));
			expect(url.pathname).toBe("/v1/notes/boards");
			expect([...url.searchParams]).toEqual([["limit", "50"], ["query", "100%_done"], ["cursor", "first"]]);
			expect(init).toMatchObject({ method: "GET", credentials: "include", cache: "no-store" });
			expect(init?.signal?.aborted).toBe(false);
			return response([], null);
		});
		await createAccessibleBoardsClient({ fetchImpl, development: false }).list({ ...request, cursor: "first" });
		expect(fetchImpl).toHaveBeenCalledTimes(1);
	});

	it("rejects authorization loss, invalid success and nonadvancing cursors", async () => {
		await expect(createAccessibleBoardsClient({ development: false, fetchImpl: async () => new Response(null, { status: 401 }) })
			.list(request)).rejects.toBeInstanceOf(CanvasCloudAuthError);
		await expect(createAccessibleBoardsClient({ development: false, fetchImpl: async () => new Response("{}") })
			.list(request)).rejects.toThrow("invalid response");
		await expect(createAccessibleBoardsClient({ development: false, fetchImpl: async () => response([
			{ ownerUserId: 7, workspaceId: "default", boardId: "home", boardTitle: "Home", effectiveRole: "owner" },
		], "same") }).list({ ...request, cursor: "same" })).rejects.toThrow("invalid response");
	});

	it("cancels a pending read without retrying it", async () => {
		const controller = new AbortController();
		const fetchImpl = vi.fn(async () => new Promise<Response>(() => {}));
		const pending = createAccessibleBoardsClient({ development: false, fetchImpl }).list({ ...request, signal: controller.signal });
		controller.abort(new Error("Closed"));
		await expect(pending).rejects.toThrow("Closed");
		expect(fetchImpl).toHaveBeenCalledTimes(1);
	});

	it.each(["x".repeat(121), "bad\nquery", "bad\u0085query"])("rejects invalid search before fetching %#", async query => {
		const fetchImpl = vi.fn();
		await expect(createAccessibleBoardsClient({ development: false, fetchImpl }).list({ ...request, query })).rejects.toThrow("Search must");
		expect(fetchImpl).not.toHaveBeenCalled();
	});

	it("lists only live own development boards and paginates without any cloud calls", async () => {
		const fetchImpl = vi.fn();
		const boards = Array.from({ length: 52 }, (_, index) => ({
			ownerUserId: "7", workspaceId: "default", boardId: `board-${index}`, boardTitle: "100%_done", effectiveRole: "owner" as const,
		}));
		const client = createAccessibleBoardsClient({
			development: true, fetchImpl,
			getDevelopmentBoards: () => [...boards, { ...boards[0], ownerUserId: "42" }],
		});
		const first = await client.list(request);
		const second = await client.list({ ...request, cursor: first.nextCursor });
		expect(first.boards).toHaveLength(50);
		expect(second.boards).toHaveLength(2);
		expect(second.nextCursor).toBeNull();
		expect(new Set([...first.boards, ...second.boards].map(board => board.boardId)).size).toBe(52);
		expect(fetchImpl).not.toHaveBeenCalled();
	});

	it("does not fabricate an empty development directory without a live source", async () => {
		await expect(createAccessibleBoardsClient({ development: true }).list(request)).rejects.toThrow("requires live board metadata");
	});
});
