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
				"https://api.test/v1/notes/share/grants?workspaceId=default&boardId=company&view=effective-v1",
			);
			return new Response(
				JSON.stringify({
					contractVersion: "notes-effective-collaborators.v1",
					workspaceId: "default",
					ownerUserId: 9001,
					boardId: "company",
					canManageSharing: true,
					collaborators: [
						{
							principalUserId: 9101,
							principalLogin: "octocat",
							principalAvatarUrl: null,
							effectiveRole: "editor",
							grants: [{
								grantId: "11", role: "editor", isInherited: false, canManage: true,
								grantingScope: { boardId: "company", boardTitle: "Company" },
							}],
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

		const grants = await client.listCollaborators(
			{ workspaceId: "default", boardId: "company" },
			{ signal: controller.signal },
		);

		expect(grants).toEqual([
			{
				principalUserId: 9101,
				principalLogin: "octocat",
				principalAvatarUrl: null,
				effectiveRole: "editor",
				grants: [{
					grantId: "11", role: "editor", isInherited: false, canManage: true,
					grantingScope: { boardId: "company", boardTitle: "Company" },
				}],
			},
		]);
	});

	it("lists grants with owner scope query when ownerUserId is provided", async () => {
		const fetchImpl = vi.fn(async (input: RequestInfo | URL) => {
			expect(String(input)).toBe(
				"https://api.test/v1/notes/share/grants?workspaceId=default&boardId=company&ownerUserId=9001&view=effective-v1",
			);
			return new Response(
				JSON.stringify({
					contractVersion: "notes-effective-collaborators.v1",
					workspaceId: "default",
					ownerUserId: 9001,
					boardId: "company",
					canManageSharing: true,
					collaborators: [],
				}),
				{ status: 200 },
			);
		});
		const client = createNotesShareGrantsClient({
			apiBaseUrl: "https://api.test",
			fetchImpl,
		});

		await client.listCollaborators({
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
			client.listCollaborators({ workspaceId: "default", boardId: "home" }),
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
			resolveLocalBoardPath: (boardId) => [{ boardId, boardTitle: "Company" }],
		});

		const created = await client.createGrant({
			workspaceId: "default",
			scopeRootBoardId: "company",
			role: "editor",
			inviteeLogin: "octocat",
		});
		expect(created.grantId).toBe("1");
		expect(created.principalLogin).toBe("octocat");

		const listedAfterCreate = await client.listCollaborators({
			workspaceId: "default",
			boardId: "company",
		});
		expect(listedAfterCreate).toHaveLength(1);
		expect(listedAfterCreate[0].grants[0].grantId).toBe("1");

		const revoked = await client.revokeGrant({
			workspaceId: "default",
			grantId: created.grantId,
		});
		expect(revoked.revokedAt).not.toBeNull();

		const listedAfterRevoke = await client.listCollaborators({
			workspaceId: "default",
			boardId: "company",
		});
		expect(listedAfterRevoke).toHaveLength(0);
	});

	it("models nested effective roles and source-specific revocation with case-insensitive principals locally", async () => {
		const client = createNotesShareGrantsClient({
			isLocalhostOverride: true,
			resolveLocalBoardPath: (boardId) => [
				{ boardId: "home", boardTitle: "Home" },
				...(boardId === "child" ? [{ boardId: "child", boardTitle: "Child" }] : []),
			],
		});
		const inherited = await client.createGrant({
			workspaceId: "default", scopeRootBoardId: "home", role: "editor", inviteeLogin: "Octocat",
		});
		await client.createGrant({
			workspaceId: "default", scopeRootBoardId: "child", role: "viewer", inviteeLogin: "octocat",
		});
		const request = { workspaceId: "default", boardId: "child" };
		const effective = await client.listCollaborators(request);
		expect(effective).toHaveLength(1);
		expect(effective[0].effectiveRole).toBe("editor");
		expect(effective[0].grants.map((grant) => grant.isInherited)).toEqual([false, true]);
		await client.revokeGrant({ workspaceId: "default", grantId: inherited.grantId });
		const remaining = await client.listCollaborators(request);
		expect(remaining).toHaveLength(1);
		expect(remaining[0].effectiveRole).toBe("viewer");
		expect(remaining[0].grants).toHaveLength(1);
		const collisionIds = [];
		for (const login of ["ar", "c0"]) {
			const grant = await client.createGrant({
				workspaceId: "default", scopeRootBoardId: "child", role: "viewer", inviteeLogin: login,
			});
			collisionIds.push(grant.principalUserId);
		}
		expect(new Set(collisionIds).size).toBe(2);
		expect(await client.listCollaborators(request)).toHaveLength(3);
		await expect(client.listCollaborators({ ...request, ownerUserId: "42" }))
			.rejects.toMatchObject({ status: 403, code: "forbidden" });
	});
});
