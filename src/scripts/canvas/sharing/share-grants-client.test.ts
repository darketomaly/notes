import { describe, expect, it, vi } from "vitest";
import {
	NotesShareGrantsAuthError,
	NotesShareGrantsRequestError,
	createNotesShareGrantsClient,
} from "./share-grants-client";

describe("createNotesShareGrantsClient", () => {
	it("lists grants with workspace and board query params", async () => {
		const controller = new AbortController();
		const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			expect(init?.signal).toBe(controller.signal);
			expect(String(input)).toBe(
				"https://api.test/v1/notes/share/grants?workspaceId=default&boardId=company",
			);
			return new Response(
				JSON.stringify({
					workspaceId: "default",
					ownerUserId: 9001,
					boardId: "company",
					grants: [
						{
							grantId: "11",
							workspaceId: "default",
							scopeRootBoardId: "company",
							role: "editor",
							principalUserId: 9101,
							principalLogin: "octocat",
							principalAvatarUrl: null,
							createdAt: "2026-01-02T03:04:05.000Z",
							updatedAt: "2026-01-02T03:04:05.000Z",
							revokedAt: null,
						},
					],
				}),
				{ status: 200 },
			);
		});

		const client = createNotesShareGrantsClient({
			apiBaseUrl: "https://api.test",
			fetchImpl,
		});

		const grants = await client.listGrants(
			{ workspaceId: "default", boardId: "company" },
			{ signal: controller.signal },
		);

		expect(grants).toEqual([
			{
				grantId: "11",
				workspaceId: "default",
				scopeRootBoardId: "company",
				role: "editor",
				principalUserId: 9101,
				principalLogin: "octocat",
				principalAvatarUrl: null,
				createdAt: "2026-01-02T03:04:05.000Z",
				updatedAt: "2026-01-02T03:04:05.000Z",
				revokedAt: null,
			},
		]);
	});

	it("lists grants with owner scope query when ownerUserId is provided", async () => {
		const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
			expect(String(input)).toBe(
				"https://api.test/v1/notes/share/grants?workspaceId=default&boardId=company&ownerUserId=9001",
			);
			return new Response(
				JSON.stringify({
					workspaceId: "default",
					ownerUserId: 9001,
					boardId: "company",
					grants: [],
				}),
				{ status: 200 },
			);
		});
		const client = createNotesShareGrantsClient({
			apiBaseUrl: "https://api.test",
			fetchImpl,
		});

		await client.listGrants({
			workspaceId: "default",
			boardId: "company",
			ownerUserId: "9001",
		});
	});

	it("creates a grant and returns parsed payload", async () => {
		const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
			expect(init?.method).toBe("POST");
			expect(init?.body).toBe(
				JSON.stringify({
					workspaceId: "default",
					scopeRootBoardId: "company",
					role: "editor",
					inviteeLogin: "octocat",
				}),
			);
			return new Response(
				JSON.stringify({
					grant: {
						grantId: "22",
						workspaceId: "default",
						scopeRootBoardId: "company",
						role: "editor",
						principalUserId: 9101,
						principalLogin: "octocat",
						principalAvatarUrl: "https://avatars.githubusercontent.com/u/9101",
						createdAt: "2026-01-02T03:04:05.000Z",
						updatedAt: "2026-01-02T03:04:05.000Z",
						revokedAt: null,
					},
				}),
				{ status: 200 },
			);
		});
		const client = createNotesShareGrantsClient({
			apiBaseUrl: "https://api.test",
			fetchImpl,
		});

		const grant = await client.createGrant({
			workspaceId: "default",
			scopeRootBoardId: "company",
			role: "editor",
			inviteeLogin: "octocat",
		});

		expect(grant.grantId).toBe("22");
		expect(grant.principalLogin).toBe("octocat");
	});

	it("creates a grant with owner scope query when ownerUserId is provided", async () => {
		const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			expect(String(input)).toBe(
				"https://api.test/v1/notes/share/grants?ownerUserId=9001",
			);
			expect(init?.method).toBe("POST");
			expect(init?.body).toBe(
				JSON.stringify({
					workspaceId: "default",
					scopeRootBoardId: "company",
					role: "editor",
					inviteeLogin: "octocat",
				}),
			);
			return new Response(
				JSON.stringify({
					grant: {
						grantId: "22",
						workspaceId: "default",
						scopeRootBoardId: "company",
						role: "editor",
						principalUserId: 9101,
						principalLogin: "octocat",
						principalAvatarUrl: null,
						createdAt: "2026-01-02T03:04:05.000Z",
						updatedAt: "2026-01-02T03:04:05.000Z",
						revokedAt: null,
					},
				}),
				{ status: 200 },
			);
		});
		const client = createNotesShareGrantsClient({
			apiBaseUrl: "https://api.test",
			fetchImpl,
		});

		await client.createGrant({
			workspaceId: "default",
			scopeRootBoardId: "company",
			role: "editor",
			inviteeLogin: "octocat",
			ownerUserId: "9001",
		});
	});

	it("revokes a grant via path id and query workspace", async () => {
		const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			expect(String(input)).toBe(
				"https://api.test/v1/notes/share/grants/22?workspaceId=default",
			);
			expect(init?.method).toBe("DELETE");
			return new Response(
				JSON.stringify({
					grant: {
						grantId: "22",
						workspaceId: "default",
						scopeRootBoardId: "company",
						role: "editor",
						principalUserId: 9101,
						principalLogin: "octocat",
						principalAvatarUrl: null,
						createdAt: "2026-01-02T03:04:05.000Z",
						updatedAt: "2026-01-02T03:05:05.000Z",
						revokedAt: "2026-01-02T03:05:05.000Z",
					},
				}),
				{ status: 200 },
			);
		});
		const client = createNotesShareGrantsClient({
			apiBaseUrl: "https://api.test",
			fetchImpl,
		});

		const grant = await client.revokeGrant({
			workspaceId: "default",
			grantId: "22",
		});
		expect(grant.revokedAt).toBe("2026-01-02T03:05:05.000Z");
	});

	it("revokes a grant with owner scope query when ownerUserId is provided", async () => {
		const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			expect(String(input)).toBe(
				"https://api.test/v1/notes/share/grants/22?workspaceId=default&ownerUserId=9001",
			);
			expect(init?.method).toBe("DELETE");
			return new Response(
				JSON.stringify({
					grant: {
						grantId: "22",
						workspaceId: "default",
						scopeRootBoardId: "company",
						role: "editor",
						principalUserId: 9101,
						principalLogin: "octocat",
						principalAvatarUrl: null,
						createdAt: "2026-01-02T03:04:05.000Z",
						updatedAt: "2026-01-02T03:05:05.000Z",
						revokedAt: "2026-01-02T03:05:05.000Z",
					},
				}),
				{ status: 200 },
			);
		});
		const client = createNotesShareGrantsClient({
			apiBaseUrl: "https://api.test",
			fetchImpl,
		});

		const grant = await client.revokeGrant({
			workspaceId: "default",
			grantId: "22",
			ownerUserId: "9001",
		});
		expect(grant.revokedAt).toBe("2026-01-02T03:05:05.000Z");
	});

	it("throws auth error for 401 responses", async () => {
		const fetchImpl = vi.fn(async () => new Response("{}", { status: 401 }));
		const client = createNotesShareGrantsClient({
			apiBaseUrl: "https://api.test",
			fetchImpl,
		});

		await expect(
			client.listGrants({ workspaceId: "default", boardId: "home" }),
		).rejects.toBeInstanceOf(NotesShareGrantsAuthError);
	});

	it("throws request error with backend error envelope", async () => {
		const fetchImpl = vi.fn(async () =>
			new Response(
				JSON.stringify({
					error: "forbidden",
					message: "You cannot manage grants for this board scope.",
				}),
				{ status: 403 },
			),
		);
		const client = createNotesShareGrantsClient({
			apiBaseUrl: "https://api.test",
			fetchImpl,
		});

		await expect(
			client.createGrant({
				workspaceId: "default",
				scopeRootBoardId: "home",
				role: "editor",
				inviteeLogin: "octocat",
			}),
		).rejects.toMatchObject({
			name: "NotesShareGrantsRequestError",
			status: 403,
			code: "forbidden",
			message: "You cannot manage grants for this board scope.",
		} satisfies Partial<NotesShareGrantsRequestError>);
	});

	it("supports localhost mock grants lifecycle without backend", async () => {
		const client = createNotesShareGrantsClient({
			isLocalhostOverride: true,
		});

		const created = await client.createGrant({
			workspaceId: "default",
			scopeRootBoardId: "company",
			role: "editor",
			inviteeLogin: "octocat",
		});
		expect(created.grantId).toBe("1");
		expect(created.principalLogin).toBe("octocat");

		const listedAfterCreate = await client.listGrants({
			workspaceId: "default",
			boardId: "company",
		});
		expect(listedAfterCreate).toHaveLength(1);
		expect(listedAfterCreate[0].grantId).toBe("1");

		const revoked = await client.revokeGrant({
			workspaceId: "default",
			grantId: created.grantId,
		});
		expect(revoked.revokedAt).not.toBeNull();

		const listedAfterRevoke = await client.listGrants({
			workspaceId: "default",
			boardId: "company",
		});
		expect(listedAfterRevoke).toHaveLength(0);
	});
});
