import { describe, expect, it, vi } from "vitest";
import {
	NotesBoardLinkResolverRequestError,
	createNotesBoardLinkResolverClient,
} from "./board-link-resolver-client";

describe("createNotesBoardLinkResolverClient", () => {
	it("resolves board links with boardId query parameter", async () => {
		const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
			expect(String(input)).toBe(
				"https://api.test/v1/notes/share/resolve-board-link?boardId=company",
			);
			return new Response(
				JSON.stringify({
					workspaceId: "default",
					ownerUserId: 9001,
					boardId: "company",
					boardTitle: "Company",
				}),
				{ status: 200 },
			);
		});
		const client = createNotesBoardLinkResolverClient({
			apiBaseUrl: "https://api.test",
			fetchImpl,
		});

		const resolved = await client.resolveBoardLink({ boardId: "company" });

		expect(resolved).toEqual({
			workspaceId: "default",
			ownerUserId: 9001,
			boardId: "company",
			boardTitle: "Company",
		});
	});

	it("throws request error when backend returns an error envelope", async () => {
		const fetchImpl = vi.fn(async () =>
			new Response(
				JSON.stringify({
					error: "board_not_found",
					message: "No board exists for the provided boardId.",
				}),
				{ status: 404 },
			),
		);
		const client = createNotesBoardLinkResolverClient({
			apiBaseUrl: "https://api.test",
			fetchImpl,
		});

		await expect(client.resolveBoardLink({ boardId: "missing" })).rejects.toMatchObject({
			name: "NotesBoardLinkResolverRequestError",
			status: 404,
			code: "board_not_found",
			message: "No board exists for the provided boardId.",
		} satisfies Partial<NotesBoardLinkResolverRequestError>);
	});

	it("throws request error when boardId is empty", async () => {
		const client = createNotesBoardLinkResolverClient({
			apiBaseUrl: "https://api.test",
			fetchImpl: vi.fn(),
		});

		await expect(client.resolveBoardLink({ boardId: "   " })).rejects.toMatchObject({
			name: "NotesBoardLinkResolverRequestError",
			status: 400,
			code: "invalid_board_id",
			message: "boardId is required.",
		} satisfies Partial<NotesBoardLinkResolverRequestError>);
	});

	it("throws request error when success payload is malformed", async () => {
		const fetchImpl = vi.fn(async () =>
			new Response(
				JSON.stringify({
					workspaceId: "default",
				}),
				{ status: 200 },
			),
		);
		const client = createNotesBoardLinkResolverClient({
			apiBaseUrl: "https://api.test",
			fetchImpl,
		});

		await expect(client.resolveBoardLink({ boardId: "company" })).rejects.toMatchObject({
			name: "NotesBoardLinkResolverRequestError",
			status: 500,
			message: "Board-link resolve response payload is invalid.",
		} satisfies Partial<NotesBoardLinkResolverRequestError>);
	});
});
