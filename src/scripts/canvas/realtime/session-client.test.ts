import { describe, expect, it, vi } from "vitest";
import {
	NotesRealtimeSessionAuthError,
	NotesRealtimeSessionRequestError,
	createNotesRealtimeSessionClient,
} from "./session-client";

describe("createNotesRealtimeSessionClient", () => {
	it("requests realtime session and parses response envelope", async () => {
		const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
			expect(String(input)).toBe(
				"https://api.test/v1/notes/realtime/session?workspaceId=default&ownerUserId=9001&boardId=company",
			);
			return new Response(
				JSON.stringify({
					workspaceId: "default",
					ownerUserId: 9001,
					version: 4,
					updatedAt: "2026-01-02T03:04:05.000Z",
					scope: {
						boardId: "company",
						ancestryBoardIds: ["home", "company"],
					},
					access: {
						workspaceId: "default",
						isWorkspaceOwner: false,
						effectiveRole: "viewer",
						canRead: true,
						canEdit: false,
						effectiveScopes: [
							{
								workspaceId: "default",
								scopeRootBoardId: "company",
								includesDescendants: true,
							},
						],
					},
					realtime: {
						protocolVersion: "notes-realtime.v1",
						sessionId: "session-1",
						actorUserId: 9002,
						issuedAt: "2026-01-02T03:04:05.000Z",
						expiresAt: "2026-01-02T03:34:05.000Z",
						heartbeatIntervalMs: 15000,
						idleTimeoutMs: 60000,
						capabilities: {
							cursorPresence: true,
							textCaretPresence: true,
							textRangePresence: true,
							realtimeDocumentOps: false,
						},
					},
				}),
				{ status: 200 },
			);
		});
		const client = createNotesRealtimeSessionClient({
			apiBaseUrl: "https://api.test",
			fetchImpl,
		});

		const session = await client.getSession({
			workspaceId: "default",
			ownerUserId: 9001,
			boardId: "company",
		});

		expect(session.scope.boardId).toBe("company");
		expect(session.access.canEdit).toBe(false);
		expect(session.realtime.protocolVersion).toBe("notes-realtime.v1");
	});

	it("throws auth error for 401 responses", async () => {
		const fetchImpl = vi.fn(async () => new Response("{}", { status: 401 }));
		const client = createNotesRealtimeSessionClient({
			apiBaseUrl: "https://api.test",
			fetchImpl,
		});

		await expect(client.getSession()).rejects.toBeInstanceOf(
			NotesRealtimeSessionAuthError,
		);
	});

	it("throws request error with backend message for non-2xx responses", async () => {
		const fetchImpl = vi.fn(async () =>
			new Response(
				JSON.stringify({
					error: "forbidden",
					message: "You do not have read access to that board scope.",
				}),
				{ status: 403 },
			),
		);
		const client = createNotesRealtimeSessionClient({
			apiBaseUrl: "https://api.test",
			fetchImpl,
		});

		await expect(client.getSession()).rejects.toMatchObject({
			name: "NotesRealtimeSessionRequestError",
			status: 403,
			message: "You do not have read access to that board scope.",
		} satisfies Partial<NotesRealtimeSessionRequestError>);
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
		const client = createNotesRealtimeSessionClient({
			apiBaseUrl: "https://api.test",
			fetchImpl,
		});

		await expect(client.getSession()).rejects.toMatchObject({
			name: "NotesRealtimeSessionRequestError",
			status: 500,
			message: "Realtime session response payload is invalid.",
		} satisfies Partial<NotesRealtimeSessionRequestError>);
	});
});
