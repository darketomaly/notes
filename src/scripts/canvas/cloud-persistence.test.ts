import { describe, expect, it, vi } from "vitest";
import { CANVAS_DOCUMENT_VERSION, type CanvasDocumentV1 } from "./document";
import {
	CanvasCloudConflictError,
	CanvasCloudRequestError,
	createAuthAwareCanvasDocumentPersistenceAdapter,
	createCanvasCloudDocumentPersistenceAdapter,
	createCanvasCloudSessionClient,
	type CanvasCloudSessionClient,
} from "./cloud-persistence";

describe("createCanvasCloudSessionClient", () => {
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
});

describe("createAuthAwareCanvasDocumentPersistenceAdapter", () => {
	it("reuses an observed session for cloud loads and saves without another auth request", async () => {
		const document = createDocument("Cloud", "2026-01-01T00:00:00.000Z");
		const cloudLoad = vi.fn(async () => document);
		const cloudSave = vi.fn(async () => {});
		const getSession = vi.fn(async () => ({ authenticated: false }));
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			localAdapter: { loadDocument: async () => null, saveDocument: async () => {} },
			cloudAdapter: { loadDocument: cloudLoad, saveDocument: cloudSave },
			sessionClient: { getSession },
		});

		adapter.setSession({ authenticated: true, userId: 7 });
		await expect(adapter.loadDocument()).resolves.toEqual(document);
		await adapter.saveDocument(document);

		expect(getSession).not.toHaveBeenCalled();
		expect(cloudLoad).toHaveBeenCalledOnce();
		expect(cloudSave).toHaveBeenCalledExactlyOnceWith(document);
	});

	it("uses an observed logout immediately instead of waiting for the old auth cache to expire", async () => {
		const document = createDocument("Guest", "2026-01-01T00:00:00.000Z");
		const localLoad = vi.fn(async () => document);
		const localSave = vi.fn(async () => {});
		const cloudLoad = vi.fn(async () => null);
		const cloudSave = vi.fn(async () => {});
		const getSession = vi.fn(async () => ({ authenticated: true, userId: 7 }));
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			localAdapter: { loadDocument: localLoad, saveDocument: localSave },
			cloudAdapter: { loadDocument: cloudLoad, saveDocument: cloudSave },
			sessionClient: { getSession },
		});
		adapter.setSession({ authenticated: true, userId: 7 });

		adapter.setSession({ authenticated: false });
		await expect(adapter.loadDocument()).resolves.toEqual(document);
		await adapter.saveDocument(document);

		expect(getSession).not.toHaveBeenCalled();
		expect(cloudLoad).not.toHaveBeenCalled();
		expect(cloudSave).not.toHaveBeenCalled();
		expect(localLoad).toHaveBeenCalledOnce();
		expect(localSave).toHaveBeenCalledExactlyOnceWith(document);
	});

	it("still checks authentication again when an observed session expires", async () => {
		const now = vi.spyOn(Date, "now").mockReturnValue(1_000);
		try {
			const guestDocument = createDocument("Guest", "2026-01-01T00:00:00.000Z");
			const getSession = vi.fn(async () => ({ authenticated: false }));
			const cloudLoad = vi.fn(async () => null);
			const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
				localAdapter: { loadDocument: async () => guestDocument, saveDocument: async () => {} },
				cloudAdapter: { loadDocument: cloudLoad, saveDocument: async () => {} },
				sessionClient: { getSession },
				authCacheMs: 100,
			});
			adapter.setSession({ authenticated: true, userId: 7 });
			now.mockReturnValue(1_101);

			await expect(adapter.loadDocument()).resolves.toEqual(guestDocument);
			expect(getSession).toHaveBeenCalledOnce();
			expect(cloudLoad).not.toHaveBeenCalled();
		} finally {
			now.mockRestore();
		}
	});

	it("routes load/save to local adapter when not authenticated", async () => {
		const localLoad = vi.fn(async () => createDocument("Local", "2026-01-01T00:00:00.000Z"));
		const localSave = vi.fn(async () => {});
		const cloudLoad = vi.fn(async () => createDocument("Cloud", "2026-01-01T00:00:00.000Z"));
		const cloudSave = vi.fn(async () => {});
		const onResolvedAccessState = vi.fn();
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			localAdapter: { loadDocument: localLoad, saveDocument: localSave },
			cloudAdapter: { loadDocument: cloudLoad, saveDocument: cloudSave },
			sessionClient: createSessionClient(false),
			onResolvedAccessState,
		});

		await adapter.loadDocument();
		await adapter.saveDocument(createDocument("Write", "2026-01-01T00:00:00.000Z"));

		expect(localLoad).toHaveBeenCalledTimes(1);
		expect(localSave).toHaveBeenCalledTimes(1);
		expect(cloudLoad).toHaveBeenCalledTimes(0);
		expect(cloudSave).toHaveBeenCalledTimes(0);
		expect(onResolvedAccessState).toHaveBeenCalledTimes(1);
		expect(onResolvedAccessState).toHaveBeenCalledWith(
			expect.objectContaining({
				source: "local",
				canRead: true,
				canEdit: true,
			}),
		);
	});

	it("routes to cloud when authenticated and refreshes local cache", async () => {
		const cloudDocument = createDocument("Cloud", "2026-01-01T00:00:00.000Z");
		const localSave = vi.fn(async () => {});
		const cloudLoad = vi.fn(async () => cloudDocument);
		const cloudSave = vi.fn(async () => {});
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			localAdapter: { loadDocument: async () => null, saveDocument: localSave },
			cloudAdapter: { loadDocument: cloudLoad, saveDocument: cloudSave },
			sessionClient: createSessionClient(true),
		});

		const loaded = await adapter.loadDocument();
		await adapter.saveDocument(createDocument("Write", "2026-01-01T00:00:02.000Z"));

		expect(loaded).toEqual(cloudDocument);
		expect(cloudLoad).toHaveBeenCalledTimes(1);
		expect(cloudSave).toHaveBeenCalledTimes(1);
		expect(localSave).toHaveBeenCalledTimes(2);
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
			localAdapter: { loadDocument: async () => null, saveDocument: async () => {} },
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
		const guestLoad = vi.fn(async () => createDocument("Guest local", "2026-01-01T00:00:00.000Z"));
		const guestSave = vi.fn(async () => {});
		const cloudCacheLoad = vi.fn(async () =>
			createDocument("Cloud cache", "2026-01-01T00:00:00.000Z"),
		);
		const cloudCacheSave = vi.fn(async () => {});
		const cloudLoad = vi.fn(async () => null);
		const cloudSave = vi.fn(async () => {});
		const onDocumentLoaded = vi.fn();
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			guestLocalAdapter: { loadDocument: guestLoad, saveDocument: guestSave },
			cloudCacheAdapter: {
				loadDocument: cloudCacheLoad,
				saveDocument: cloudCacheSave,
			},
			cloudAdapter: { loadDocument: cloudLoad, saveDocument: cloudSave },
			sessionClient: createSessionClient(true),
			onDocumentLoaded,
		});

		const loaded = await adapter.loadDocument();

		expect(loaded).toBeNull();
		expect(cloudLoad).toHaveBeenCalledTimes(1);
		expect(cloudSave).toHaveBeenCalledTimes(0);
		expect(cloudCacheLoad).toHaveBeenCalledTimes(0);
		expect(cloudCacheSave).toHaveBeenCalledTimes(0);
		expect(guestLoad).toHaveBeenCalledTimes(0);
		expect(guestSave).toHaveBeenCalledTimes(0);
		expect(onDocumentLoaded).toHaveBeenCalledTimes(1);
		expect(onDocumentLoaded).toHaveBeenCalledWith("cloud");
	});

	it("falls back to local load and reports local source when cloud load fails", async () => {
		const cloudCachedDocument = createDocument("Cloud cache", "2026-01-01T00:00:02.000Z");
		const guestDocument = createDocument("Guest local", "2026-01-01T00:00:01.000Z");
		const cloudLoad = vi.fn(async () => {
			throw new Error("network timeout");
		});
		const cloudCacheLoad = vi.fn(async () => cloudCachedDocument);
		const onDocumentLoaded = vi.fn();
		const onCloudSyncError = vi.fn();
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			guestLocalAdapter: {
				loadDocument: async () => guestDocument,
				saveDocument: async () => {},
			},
			cloudCacheAdapter: {
				loadDocument: cloudCacheLoad,
				saveDocument: async () => {},
			},
			cloudAdapter: {
				loadDocument: cloudLoad,
				saveDocument: async () => {},
			},
			sessionClient: createSessionClient(true),
			onDocumentLoaded,
			onCloudSyncError,
		});

		const loaded = await adapter.loadDocument();

		expect(loaded).toEqual(cloudCachedDocument);
		expect(cloudLoad).toHaveBeenCalledTimes(1);
		expect(cloudCacheLoad).toHaveBeenCalledTimes(1);
		expect(onCloudSyncError).toHaveBeenCalledTimes(1);
		expect(onDocumentLoaded).toHaveBeenCalledTimes(1);
		expect(onDocumentLoaded).toHaveBeenCalledWith("local");
	});

	it("fails closed with denied access state when cloud load is forbidden", async () => {
		const guestLoad = vi.fn(async () => createDocument("Guest local", "2026-01-01T00:00:01.000Z"));
		const cloudCacheLoad = vi.fn(async () =>
			createDocument("Cloud cache", "2026-01-01T00:00:02.000Z"),
		);
		const cloudLoad = vi.fn(async () => {
			throw new CanvasCloudRequestError(403, "forbidden");
		});
		const onDocumentLoaded = vi.fn();
		const onResolvedAccessState = vi.fn();
		const onCloudSyncError = vi.fn();
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			guestLocalAdapter: { loadDocument: guestLoad, saveDocument: async () => {} },
			cloudCacheAdapter: { loadDocument: cloudCacheLoad, saveDocument: async () => {} },
			cloudAdapter: { loadDocument: cloudLoad, saveDocument: async () => {} },
			sessionClient: createSessionClient(true),
			onDocumentLoaded,
			onResolvedAccessState,
			onCloudSyncError,
		});

		const loaded = await adapter.loadDocument();

		expect(loaded).toBeNull();
		expect(cloudLoad).toHaveBeenCalledTimes(1);
		expect(cloudCacheLoad).toHaveBeenCalledTimes(0);
		expect(guestLoad).toHaveBeenCalledTimes(0);
		expect(onDocumentLoaded).toHaveBeenCalledWith("cloud");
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

	it("does not revive stale cloud cache after cloud was observed empty", async () => {
		let cloudLoadCount = 0;
		const cloudLoad = vi.fn(async () => {
			cloudLoadCount += 1;
			if (cloudLoadCount === 1) {
				return null;
			}
			throw new Error("network timeout");
		});
		const cloudCacheLoad = vi.fn(async () =>
			createDocument("Stale cache", "2026-01-01T00:00:00.000Z"),
		);
		const guestDocument = createDocument("Guest local", "2026-01-01T00:00:01.000Z");
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			guestLocalAdapter: {
				loadDocument: async () => guestDocument,
				saveDocument: async () => {},
			},
			cloudCacheAdapter: {
				loadDocument: cloudCacheLoad,
				saveDocument: async () => {},
			},
			cloudAdapter: {
				loadDocument: cloudLoad,
				saveDocument: async () => {},
			},
			sessionClient: createSessionClient(true),
		});

		await expect(adapter.loadDocument()).resolves.toBeNull();
		await expect(adapter.loadDocument()).resolves.toEqual(guestDocument);
		expect(cloudCacheLoad).toHaveBeenCalledTimes(0);
	});

	it("falls back to local cache save when cloud save fails temporarily", async () => {
		const localSave = vi.fn(async () => {});
		const cloudSave = vi.fn(async () => {
			throw new Error("network timeout");
		});
		const onCloudSyncError = vi.fn();
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			localAdapter: { loadDocument: async () => null, saveDocument: localSave },
			cloudAdapter: { loadDocument: async () => null, saveDocument: cloudSave },
			sessionClient: createSessionClient(true),
			onCloudSyncError,
		});

		await expect(
			adapter.saveDocument(createDocument("Write", "2026-01-01T00:00:03.000Z")),
		).resolves.toBeUndefined();

		expect(cloudSave).toHaveBeenCalledTimes(1);
		expect(localSave).toHaveBeenCalledTimes(1);
		expect(onCloudSyncError).toHaveBeenCalledTimes(1);
	});

	it("retries cloud save after conflict when local document is deterministically newer", async () => {
		const localDocument = createDocument("Local newer", "2026-01-01T00:00:10.000Z");
		const remoteOlderDocument = createDocument("Remote older", "2026-01-01T00:00:05.000Z");
		const localSave = vi.fn(async () => {});
		const cloudSave = vi
			.fn(async () => {})
			.mockRejectedValueOnce(new CanvasCloudConflictError(2, remoteOlderDocument))
			.mockResolvedValueOnce(undefined);
		const onRemoteDocument = vi.fn();
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			localAdapter: { loadDocument: async () => null, saveDocument: localSave },
			cloudAdapter: { loadDocument: async () => remoteOlderDocument, saveDocument: cloudSave },
			sessionClient: createSessionClient(true),
			onRemoteDocument,
		});

		await adapter.saveDocument(localDocument);

		expect(cloudSave).toHaveBeenCalledTimes(2);
		expect(localSave).toHaveBeenCalledTimes(1);
		expect(localSave).toHaveBeenCalledWith(localDocument);
		expect(onRemoteDocument).toHaveBeenCalledTimes(0);
	});

	it("applies remote conflict snapshot when remote document is newer", async () => {
		const localDocument = createDocument("Local older", "2026-01-01T00:00:01.000Z");
		const remoteNewerDocument = createDocument("Remote newer", "2026-01-01T00:00:08.000Z");
		const localSave = vi.fn(async () => {});
		const cloudSave = vi.fn(async () => {
			throw new CanvasCloudConflictError(3, remoteNewerDocument);
		});
		const onRemoteDocument = vi.fn(async () => {});
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			localAdapter: { loadDocument: async () => null, saveDocument: localSave },
			cloudAdapter: { loadDocument: async () => remoteNewerDocument, saveDocument: cloudSave },
			sessionClient: createSessionClient(true),
			onRemoteDocument,
		});

		await adapter.saveDocument(localDocument);

		expect(cloudSave).toHaveBeenCalledTimes(1);
		expect(localSave).toHaveBeenCalledTimes(1);
		expect(localSave).toHaveBeenCalledWith(remoteNewerDocument);
		expect(onRemoteDocument).toHaveBeenCalledTimes(1);
		expect(onRemoteDocument).toHaveBeenCalledWith(remoteNewerDocument);
	});

	it("keeps guest-local notes isolated from authenticated cloud cache across logout", async () => {
		const guestDocument = createDocument("Guest local", "2026-01-01T00:00:00.000Z");
		const cloudDocument = createDocument("Account cloud", "2026-01-01T00:00:05.000Z");
		let isAuthenticated = true;

		const guestLoad = vi.fn(async () => guestDocument);
		const guestSave = vi.fn(async () => {});
		const cloudCacheLoad = vi.fn(async () => null);
		const cloudCacheSave = vi.fn(async () => {});
		const cloudLoad = vi.fn(async () => cloudDocument);
		const cloudSave = vi.fn(async () => {});
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			guestLocalAdapter: { loadDocument: guestLoad, saveDocument: guestSave },
			cloudCacheAdapter: {
				loadDocument: cloudCacheLoad,
				saveDocument: cloudCacheSave,
			},
			cloudAdapter: { loadDocument: cloudLoad, saveDocument: cloudSave },
			sessionClient: {
				getSession: async () => ({ authenticated: isAuthenticated, userId: "49377081" }),
			},
			authCacheMs: 0,
		});

		const loadedCloud = await adapter.loadDocument();
		await adapter.saveDocument(createDocument("Account edit", "2026-01-01T00:00:06.000Z"));

		isAuthenticated = false;
		const loadedGuest = await adapter.loadDocument();

		expect(loadedCloud).toEqual(cloudDocument);
		expect(loadedGuest).toEqual(guestDocument);
		expect(guestSave).toHaveBeenCalledTimes(0);
		expect(cloudCacheLoad).toHaveBeenCalledTimes(0);
		expect(cloudCacheSave).toHaveBeenCalledTimes(2);
	});
});

function createDocument(title: string, updatedAt: string): CanvasDocumentV1 {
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
