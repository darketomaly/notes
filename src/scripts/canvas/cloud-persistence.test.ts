import { describe, expect, it, vi } from "vitest";
import { CANVAS_DOCUMENT_VERSION, type CanvasDocument } from "./document";
import { createCanvasPermissionsController } from "./permissions";
import {
	CanvasCloudAuthError,
	CanvasCloudConflictError,
	CanvasCloudRequestError,
	createAuthAwareCanvasDocumentPersistenceAdapter,
	createCanvasCloudDocumentPersistenceAdapter,
	createCanvasCloudSessionClient,
	type CanvasCloudSessionClient,
} from "./cloud-persistence";

describe("createCanvasCloudSessionClient", () => {
	it("treats a 401 session response as logged out", async () => {
		const client = createCanvasCloudSessionClient({
			fetchImpl: async () => new Response(null, { status: 401 }),
		});
		await expect(client.getSession()).resolves.toEqual({ authenticated: false });
	});

	it("reads authenticated session payload from backend endpoint", async () => {
		const fetchImpl = vi.fn(async () =>
			new Response(JSON.stringify({ authenticated: true }), { status: 200 }),
		);
		const sessionClient = createCanvasCloudSessionClient({
			apiBaseUrl: "https://api.test",
			fetchImpl,
		});

		const session = await sessionClient.getSession();

		expect(session.authenticated).toBe(true);
		expect(fetchImpl).toHaveBeenCalledTimes(1);
	});
});

describe("createCanvasCloudDocumentPersistenceAdapter", () => {
	it("loads cloud document and saves with returned version as baseVersion", async () => {
		const document = createDocument("Cloud v1", "2026-01-01T00:00:00.000Z");
		const requests: Array<{ url: string; method: string; body?: unknown }> = [];
		const fetchImpl = vi.fn(
			async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
				const requestUrl = String(input);
				const requestMethod = init?.method ?? "GET";
				let requestBody: unknown;
				if (typeof init?.body === "string") {
					requestBody = JSON.parse(init.body);
				}
				requests.push({ url: requestUrl, method: requestMethod, body: requestBody });

				if (requestMethod === "GET") {
					return new Response(
						JSON.stringify({
							workspaceId: "default",
							version: 4,
							updatedAt: "2026-01-01T00:00:00.000Z",
							document,
						}),
						{ status: 200 },
					);
				}

				return new Response(
					JSON.stringify({
						workspaceId: "default",
						version: 5,
						updatedAt: "2026-01-01T00:00:01.000Z",
						document,
					}),
					{ status: 200 },
				);
			},
		);
		const cloudAdapter = createCanvasCloudDocumentPersistenceAdapter({
			apiBaseUrl: "https://api.test",
			fetchImpl,
		});

		const loadedDocument = await cloudAdapter.loadDocument();
		await cloudAdapter.saveDocument(document);

		expect(loadedDocument).toEqual(document);
		expect(requests).toHaveLength(2);
		expect(requests[0].url).toBe("https://api.test/v1/notes/document?workspaceId=default");
		expect(requests[1].method).toBe("PUT");
		expect((requests[1].body as { baseVersion: number }).baseVersion).toBe(4);
	});

	it("throws a conflict error with latest snapshot details on stale save", async () => {
		const document = createDocument("Local", "2026-01-01T00:00:00.000Z");
		const currentDocument = createDocument("Server", "2026-01-01T00:00:01.000Z");
		const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
			if ((init?.method ?? "GET") === "GET") {
				return new Response(
					JSON.stringify({
						workspaceId: "default",
						version: 1,
						updatedAt: "2026-01-01T00:00:00.000Z",
						document,
					}),
					{ status: 200 },
				);
			}

			return new Response(
				JSON.stringify({
					error: "version_conflict",
					current: {
						workspaceId: "default",
						version: 2,
						updatedAt: "2026-01-01T00:00:01.000Z",
						document: currentDocument,
					},
				}),
				{ status: 409 },
			);
		});
		const cloudAdapter = createCanvasCloudDocumentPersistenceAdapter({
			apiBaseUrl: "https://api.test",
			fetchImpl,
		});

		await cloudAdapter.loadDocument();

		await expect(cloudAdapter.saveDocument(document)).rejects.toMatchObject({
			name: "CanvasCloudConflictError",
			currentVersion: 2,
			currentDocument,
		} satisfies Partial<CanvasCloudConflictError>);
	});

	it("uses URL-scoped owner/workspace context and resets baseVersion across context switches", async () => {
		const document = createDocument("Scoped owner", "2026-01-01T00:00:00.000Z");
		const requests: Array<{ url: string; method: string; body?: unknown }> = [];
		let requestContext = {
			workspaceId: "default",
			ownerUserId: "42",
			boardId: "company",
		};
		const fetchImpl = vi.fn(
			async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
				const requestUrl = String(input);
				const requestMethod = init?.method ?? "GET";
				let requestBody: unknown;
				if (typeof init?.body === "string") {
					requestBody = JSON.parse(init.body);
				}
				requests.push({ url: requestUrl, method: requestMethod, body: requestBody });

				if (requestMethod === "GET") {
					return new Response(
						JSON.stringify({
							workspaceId: requestContext.workspaceId,
							version: 4,
							document,
						}),
						{ status: 200 },
					);
				}

				return new Response(
					JSON.stringify({
						workspaceId: requestContext.workspaceId,
						version: 1,
						document,
					}),
					{ status: 200 },
				);
			},
		);
		const cloudAdapter = createCanvasCloudDocumentPersistenceAdapter({
			apiBaseUrl: "https://api.test",
			requestContextProvider: () => requestContext,
			fetchImpl,
		});

		await cloudAdapter.loadDocument();
		requestContext = {
			workspaceId: "team-space",
			ownerUserId: "77",
			boardId: "team-root",
		};
		await cloudAdapter.saveDocument(document);

		expect(requests).toHaveLength(2);
		expect(requests[0].url).toBe(
			"https://api.test/v1/notes/document?workspaceId=default&ownerUserId=42&boardId=company",
		);
		expect((requests[1].body as { workspaceId: string }).workspaceId).toBe("team-space");
		expect((requests[1].body as { ownerUserId: number }).ownerUserId).toBe(77);
		expect((requests[1].body as { scopeRootBoardId: string }).scopeRootBoardId).toBe(
			"team-root",
		);
		expect((requests[1].body as { baseVersion: number }).baseVersion).toBe(0);
	});

	it("captures scoped cloud access metadata from load responses", async () => {
		const document = createDocument("Scoped viewer", "2026-01-01T00:00:00.000Z");
		const fetchImpl = vi.fn(async () => {
			return new Response(
				JSON.stringify({
					workspaceId: "default",
					version: 3,
					scope: {
						boardId: "company",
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
					document,
				}),
				{ status: 200 },
			);
		});
		const cloudAdapter = createCanvasCloudDocumentPersistenceAdapter({
			apiBaseUrl: "https://api.test",
			fetchImpl,
		});

		await cloudAdapter.loadDocument();

		expect(cloudAdapter.getLastAccessState()).toEqual({
			source: "cloud",
			workspaceId: "default",
			isWorkspaceOwner: false,
			canRead: true,
			canEdit: false,
			scopeBoardId: "company",
			effectiveScopeRootBoardIds: ["company"],
		});
	});

	it.each([
		{ name: "inherited viewer", scopeBoardId: "project", canRead: true, canEdit: false, allowed: true },
		{ name: "inherited editor", scopeBoardId: "project", canRead: true, canEdit: true, allowed: true },
		{ name: "mismatched projection", scopeBoardId: "company", canRead: true, canEdit: true, allowed: false },
		{ name: "denied projection", scopeBoardId: "project", canRead: false, canEdit: false, allowed: false },
	])("bounds directly projected access for $name", async ({ scopeBoardId, canRead, canEdit, allowed }) => {
		const document = createDocument("Project", "2026-01-01T00:00:00.000Z");
		document.rootBoard.id = "project";
		document.boardPathIds = ["project"];
		document.rootBoard.items.push({
			id: "tasks-group", type: "group", title: "Tasks", x: 0, y: 0,
			board: { id: "tasks", title: "Tasks", items: [], connections: [] },
		});
		const adapter = createCanvasCloudDocumentPersistenceAdapter({
			requestContextProvider: () => ({ workspaceId: "default", ownerUserId: "42", boardId: "project" }),
			fetchImpl: async () => new Response(JSON.stringify({
				workspaceId: "default", version: 1, document,
				scope: {
					boardId: scopeBoardId, ancestryBoardIds: ["home", "company", "project"],
					readableAncestors: scopeBoardId === "project" ? [{ boardId: "company", boardTitle: "Company" }] : [],
				},
				access: {
					workspaceId: "default", isWorkspaceOwner: false, canRead, canEdit,
					effectiveRole: canRead ? canEdit ? "editor" : "viewer" : null,
					effectiveScopes: [{ workspaceId: "default", scopeRootBoardId: "company", includesDescendants: true }],
				},
			})),
		});
		const loaded = await adapter.loadDocument();
		const access = adapter.getLastAccessState();
		if (!loaded || !access) throw new Error("Missing projected document access.");
		const permissions = createCanvasPermissionsController(access);
		expect(permissions.getAccessState().readableAncestors ?? []).toEqual(allowed
			? [{ boardId: "company", boardTitle: "Company" }] : []);
		for (const boardId of ["project", "tasks"]) {
			expect(permissions.canReadBoard(loaded.rootBoard, boardId)).toBe(allowed);
			expect(permissions.canEditBoard(loaded.rootBoard, boardId)).toBe(allowed && canEdit);
		}
		expect(permissions.canReadBoard(loaded.rootBoard, "company")).toBe(false);
		expect(permissions.canReadBoard(loaded.rootBoard, "sibling")).toBe(false);
	});
});

describe("createAuthAwareCanvasDocumentPersistenceAdapter", () => {
	it.each(["load", "save"] as const)("requires login after a cloud %s returns 401", async (operation) => {
		const failure = new CanvasCloudAuthError();
		const onResolvedAccessState = vi.fn();
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			cloudAdapter: {
				loadDocument: async () => { throw failure; },
				saveDocument: async () => { throw failure; },
			},
			sessionClient: createSessionClient(true),
			onResolvedAccessState,
		});
		if (operation === "load") {
			await expect(adapter.loadDocument()).resolves.toBeNull();
		} else {
			await expect(
				adapter.saveDocument(createDocument("Edit", "2026-01-01T00:00:00.000Z")),
			).rejects.toBe(failure);
		}
		expect(onResolvedAccessState).toHaveBeenCalledWith(expect.objectContaining({
			canRead: false,
			canEdit: false,
			unavailableReason: "login-required",
		}));
	});

	it("ignores an in-flight cloud snapshot after the observed session changes", async () => {
		let releaseLoad = (_document: CanvasDocument) => {};
		const loading = new Promise<CanvasDocument>((resolve) => { releaseLoad = resolve; });
		const onResolvedAccessState = vi.fn();
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			cloudAdapter: { loadDocument: () => loading, saveDocument: async () => {} },
			onResolvedAccessState,
		});
		adapter.setSession({ authenticated: true, userId: 7 });
		const pending = adapter.loadDocument();
		await Promise.resolve();
		adapter.setSession({ authenticated: false });
		releaseLoad(createDocument("Previous user", "2026-01-01T00:00:00.000Z"));

		await expect(pending).rejects.toThrow("session changed");
		expect(onResolvedAccessState).not.toHaveBeenCalled();
	});

	it("reuses an observed session for cloud loads and saves without another auth request", async () => {
		const document = createDocument("Cloud", "2026-01-01T00:00:00.000Z");
		const cloudLoad = vi.fn(async () => document);
		const cloudSave = vi.fn(async () => {});
		const getSession = vi.fn(async () => ({ authenticated: false }));
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			cloudAdapter: { loadDocument: cloudLoad, saveDocument: cloudSave },
			sessionClient: { getSession },
		});

		adapter.setSession({ authenticated: true, userId: 7 });
		await expect(adapter.loadDocument()).resolves.toEqual(document);
		await adapter.saveDocument(document);

		expect(getSession).not.toHaveBeenCalled();
		expect(cloudLoad).toHaveBeenCalledOnce();
		expect(cloudSave).toHaveBeenCalledExactlyOnceWith(document, expect.any(AbortSignal), undefined);
	});

	it("uses an observed logout immediately instead of waiting for the old auth cache to expire", async () => {
		const document = createDocument("Cloud", "2026-01-01T00:00:00.000Z");
		const cloudLoad = vi.fn(async () => null);
		const cloudSave = vi.fn(async () => {});
		const getSession = vi.fn(async () => ({ authenticated: true, userId: 7 }));
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			cloudAdapter: { loadDocument: cloudLoad, saveDocument: cloudSave },
			sessionClient: { getSession },
		});
		adapter.setSession({ authenticated: true, userId: 7 });

		adapter.setSession({ authenticated: false });
		await expect(adapter.loadDocument()).resolves.toBeNull();
		await expect(adapter.saveDocument(document)).rejects.toBeInstanceOf(CanvasCloudAuthError);

		expect(getSession).not.toHaveBeenCalled();
		expect(cloudLoad).not.toHaveBeenCalled();
		expect(cloudSave).not.toHaveBeenCalled();
	});

	it("still checks authentication again when an observed session expires", async () => {
		const now = vi.spyOn(Date, "now").mockReturnValue(1_000);
		try {
			const getSession = vi.fn(async () => ({ authenticated: false }));
			const cloudLoad = vi.fn(async () => null);
			const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
				cloudAdapter: { loadDocument: cloudLoad, saveDocument: async () => {} },
				sessionClient: { getSession },
				authCacheMs: 100,
			});
			adapter.setSession({ authenticated: true, userId: 7 });
			now.mockReturnValue(1_101);

			await expect(adapter.loadDocument()).resolves.toBeNull();
			expect(getSession).toHaveBeenCalledOnce();
			expect(cloudLoad).not.toHaveBeenCalled();
		} finally {
			now.mockRestore();
		}
	});

	it("requires login for load/save when not authenticated", async () => {
		const cloudLoad = vi.fn(async () => createDocument("Cloud", "2026-01-01T00:00:00.000Z"));
		const cloudSave = vi.fn(async () => {});
		const onResolvedAccessState = vi.fn();
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			cloudAdapter: { loadDocument: cloudLoad, saveDocument: cloudSave },
			sessionClient: createSessionClient(false),
			onResolvedAccessState,
		});

		await expect(adapter.loadDocument()).resolves.toBeNull();
		await expect(
			adapter.saveDocument(createDocument("Write", "2026-01-01T00:00:00.000Z")),
		).rejects.toBeInstanceOf(CanvasCloudAuthError);

		expect(cloudLoad).toHaveBeenCalledTimes(0);
		expect(cloudSave).toHaveBeenCalledTimes(0);
		expect(onResolvedAccessState).toHaveBeenCalledWith(
			expect.objectContaining({
				source: "cloud",
				canRead: false,
				canEdit: false,
				unavailableReason: "login-required",
			}),
		);
	});

	it("routes only to cloud when authenticated", async () => {
		const cloudDocument = createDocument("Cloud", "2026-01-01T00:00:00.000Z");
		const cloudLoad = vi.fn(async () => cloudDocument);
		const cloudSave = vi.fn(async () => {});
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			cloudAdapter: { loadDocument: cloudLoad, saveDocument: cloudSave },
			sessionClient: createSessionClient(true),
		});

		const loaded = await adapter.loadDocument();
		await adapter.saveDocument(createDocument("Write", "2026-01-01T00:00:02.000Z"));

		expect(loaded).toEqual(cloudDocument);
		expect(cloudLoad).toHaveBeenCalledTimes(1);
		expect(cloudSave).toHaveBeenCalledTimes(1);
	});

	it("forwards scoped cloud access state through auth-aware loads", async () => {
		const cloudDocument = createDocument("Scoped cloud", "2026-01-01T00:00:00.000Z");
		const onResolvedAccessState = vi.fn();
		const cloudAdapter = {
			loadDocument: async () => cloudDocument,
			saveDocument: async () => {},
			getLastAccessState: () => ({
				source: "cloud" as const,
				workspaceId: "default",
				isWorkspaceOwner: false,
				canRead: true,
				canEdit: false,
				scopeBoardId: "company",
				effectiveScopeRootBoardIds: ["company"],
			}),
		};
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			cloudAdapter,
			sessionClient: createSessionClient(true),
			onResolvedAccessState,
		});

		await adapter.loadDocument();

		expect(onResolvedAccessState).toHaveBeenCalledWith({
			source: "cloud",
			workspaceId: "default",
			isWorkspaceOwner: false,
			canRead: true,
			canEdit: false,
			scopeBoardId: "company",
			effectiveScopeRootBoardIds: ["company"],
		});
	});

	it("keeps empty cloud as empty when authenticated (strict cloud source of truth)", async () => {
		const cloudLoad = vi.fn(async () => null);
		const cloudSave = vi.fn(async () => {});
		const onDocumentLoaded = vi.fn();
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			cloudAdapter: { loadDocument: cloudLoad, saveDocument: cloudSave },
			sessionClient: createSessionClient(true),
			onDocumentLoaded,
		});

		const loaded = await adapter.loadDocument();

		expect(loaded).toBeNull();
		expect(cloudLoad).toHaveBeenCalledTimes(1);
		expect(cloudSave).toHaveBeenCalledTimes(0);
		expect(onDocumentLoaded).toHaveBeenCalledTimes(1);
		expect(onDocumentLoaded).toHaveBeenCalledWith("cloud");
	});

	it("fails closed and reports the error when cloud load fails", async () => {
		const cloudLoad = vi.fn(async () => {
			throw new Error("network timeout");
		});
		const onDocumentLoaded = vi.fn();
		const onCloudSyncError = vi.fn();
		const onResolvedAccessState = vi.fn();
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			cloudAdapter: {
				loadDocument: cloudLoad,
				saveDocument: async () => {},
			},
			sessionClient: createSessionClient(true),
			onDocumentLoaded,
			onCloudSyncError,
			onResolvedAccessState,
		});

		await expect(adapter.loadDocument()).rejects.toThrow("network timeout");

		expect(cloudLoad).toHaveBeenCalledTimes(1);
		expect(onCloudSyncError).toHaveBeenCalledTimes(1);
		expect(onDocumentLoaded).not.toHaveBeenCalled();
		expect(onResolvedAccessState).toHaveBeenCalledWith(expect.objectContaining({
			canRead: false,
			canEdit: false,
			unavailableReason: "load-failed",
		}));
	});

	it("fails closed with denied access state when cloud load is forbidden", async () => {
		const cloudLoad = vi.fn(async () => {
			throw new CanvasCloudRequestError(403, "forbidden");
		});
		const onDocumentLoaded = vi.fn();
		const onResolvedAccessState = vi.fn();
		const onCloudSyncError = vi.fn();
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			cloudAdapter: { loadDocument: cloudLoad, saveDocument: async () => {} },
			sessionClient: createSessionClient(true),
			onDocumentLoaded,
			onResolvedAccessState,
			onCloudSyncError,
		});

		const loaded = await adapter.loadDocument();

		expect(loaded).toBeNull();
		expect(cloudLoad).toHaveBeenCalledTimes(1);
		expect(onDocumentLoaded).not.toHaveBeenCalled();
		expect(onCloudSyncError).toHaveBeenCalledTimes(0);
		expect(onResolvedAccessState).toHaveBeenCalledWith(
			expect.objectContaining({
				source: "cloud",
				isWorkspaceOwner: false,
				canRead: false,
				canEdit: false,
			}),
		);
	});

	it("does not trust an expired authenticated session when the session check fails", async () => {
		const cloudLoad = vi.fn(async () => null);
		const onResolvedAccessState = vi.fn();
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			cloudAdapter: {
				loadDocument: cloudLoad,
				saveDocument: async () => {},
			},
			sessionClient: { getSession: async () => { throw new Error("session unavailable"); } },
			authCacheMs: 0,
			onResolvedAccessState,
		});
		adapter.setSession({ authenticated: true, userId: 7 });

		await expect(adapter.loadDocument()).rejects.toThrow("session unavailable");
		expect(cloudLoad).not.toHaveBeenCalled();
		expect(onResolvedAccessState).toHaveBeenCalledWith(expect.objectContaining({
			canRead: false,
			canEdit: false,
			unavailableReason: "load-failed",
		}));
	});

	it("rejects failed cloud saves instead of silently saving locally", async () => {
		const cloudSave = vi.fn(async () => {
			throw new Error("network timeout");
		});
		const onCloudSyncError = vi.fn();
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			cloudAdapter: { loadDocument: async () => null, saveDocument: cloudSave },
			sessionClient: createSessionClient(true),
			onCloudSyncError,
		});

		await expect(
			adapter.saveDocument(createDocument("Write", "2026-01-01T00:00:03.000Z")),
		).rejects.toThrow("network timeout");

		expect(cloudSave).toHaveBeenCalledTimes(1);
		expect(onCloudSyncError).toHaveBeenCalledTimes(1);
	});

	it("does not replay a real conflict even when the local timestamp is newer", async () => {
		const localDocument = createDocument("Local newer", "2026-01-01T00:00:10.000Z");
		const remoteOlderDocument = createDocument("Remote older", "2026-01-01T00:00:05.000Z");
		const cloudSave = vi
			.fn(async () => {})
			.mockRejectedValueOnce(new CanvasCloudConflictError(2, remoteOlderDocument))
			.mockResolvedValueOnce(undefined);
		const onRemoteDocument = vi.fn();
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			cloudAdapter: { loadDocument: async () => remoteOlderDocument, saveDocument: cloudSave },
			sessionClient: createSessionClient(true),
			onRemoteDocument,
		});

		await expect(adapter.saveDocument(localDocument)).rejects.toBeInstanceOf(CanvasCloudConflictError);

		expect(cloudSave).toHaveBeenCalledTimes(1);
		expect(onRemoteDocument).toHaveBeenCalledWith(remoteOlderDocument);
	});

	it("reports a newer remote conflict without acknowledging discarded local edits as saved", async () => {
		const localDocument = createDocument("Local older", "2026-01-01T00:00:01.000Z");
		const remoteNewerDocument = createDocument("Remote newer", "2026-01-01T00:00:08.000Z");
		const cloudSave = vi.fn(async () => {
			throw new CanvasCloudConflictError(3, remoteNewerDocument);
		});
		const onRemoteDocument = vi.fn(async () => {});
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			cloudAdapter: { loadDocument: async () => remoteNewerDocument, saveDocument: cloudSave },
			sessionClient: createSessionClient(true),
			onRemoteDocument,
		});

		await expect(adapter.saveDocument(localDocument)).rejects.toBeInstanceOf(CanvasCloudConflictError);

		expect(cloudSave).toHaveBeenCalledTimes(1);
		expect(onRemoteDocument).toHaveBeenCalledTimes(1);
		expect(onRemoteDocument).toHaveBeenCalledWith(remoteNewerDocument);
	});

	it("locks the document after logout instead of loading guest notes", async () => {
		const cloudDocument = createDocument("Account cloud", "2026-01-01T00:00:05.000Z");
		let isAuthenticated = true;

		const cloudLoad = vi.fn(async () => cloudDocument);
		const cloudSave = vi.fn(async () => {});
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			cloudAdapter: { loadDocument: cloudLoad, saveDocument: cloudSave },
			sessionClient: {
				getSession: async () => ({ authenticated: isAuthenticated, userId: "49377081" }),
			},
			authCacheMs: 0,
		});

		const loadedCloud = await adapter.loadDocument();
		await adapter.saveDocument(createDocument("Account edit", "2026-01-01T00:00:06.000Z"));

		isAuthenticated = false;
		const loadedAfterLogout = await adapter.loadDocument();

		expect(loadedCloud).toEqual(cloudDocument);
		expect(loadedAfterLogout).toBeNull();
		expect(cloudLoad).toHaveBeenCalledOnce();
	});
});

function createDocument(title: string, updatedAt: string): CanvasDocument {
	return {
		version: CANVAS_DOCUMENT_VERSION,
		rootBoard: {
			id: "root",
			title,
			items: [],
			connections: [],
		},
		boardPathIds: ["root"],
		selectedItemIds: [],
		metadata: {
			ownerId: null,
			workspaceId: null,
			updatedAt,
		},
	};
}

function createSessionClient(authenticated: boolean): CanvasCloudSessionClient {
	return {
		getSession: async () => ({ authenticated }),
	};
}
