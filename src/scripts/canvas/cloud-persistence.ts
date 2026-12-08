import {
	parseCanvasDocumentValue,
	serializeCanvasDocument,
	type CanvasDocumentV1,
} from "./document";
import {
	parseNotesEffectiveAccess,
	type NotesEffectiveAccess,
} from "./sharing/contracts";
import {
	createLocalCanvasDocumentPersistenceAdapter,
	DEFAULT_LOCAL_CANVAS_DOCUMENT_STORAGE_KEY,
	type CanvasDocumentPersistenceAdapter,
} from "./persistence";

export interface CanvasCloudSession {
	authenticated: boolean;
	userId?: string | number | null;
}

export interface CanvasCloudSessionClient {
	getSession: () => Promise<CanvasCloudSession>;
}

export interface AuthAwareCanvasDocumentPersistenceAdapter extends CanvasDocumentPersistenceAdapter {
	setSession: (session: CanvasCloudSession) => void;
}

export interface CreateCanvasCloudSessionClientOptions {
	apiBaseUrl?: string;
	authEndpointPath?: string;
	fetchImpl?: CanvasFetch;
}

export interface CreateCanvasCloudDocumentPersistenceAdapterOptions {
	apiBaseUrl?: string;
	documentEndpointPath?: string;
	workspaceId?: string;
	ownerUserId?: string | number | null;
	boardId?: string | null;
	requestContextProvider?: CanvasCloudDocumentRequestContextProvider;
	fetchImpl?: CanvasFetch;
}

export interface CreateAuthAwareCanvasDocumentPersistenceAdapterOptions {
	localAdapter?: CanvasDocumentPersistenceAdapter;
	guestLocalAdapter?: CanvasDocumentPersistenceAdapter;
	cloudCacheAdapter?: CanvasDocumentPersistenceAdapter;
	cloudAdapter?: CanvasDocumentPersistenceAdapter;
	sessionClient?: CanvasCloudSessionClient;
	authCacheMs?: number;
	onCloudSyncError?: (error: unknown) => void;
	onRemoteDocument?: (document: CanvasDocumentV1) => void | Promise<void>;
	onDocumentLoaded?: (source: CanvasDocumentLoadSource) => void;
	onResolvedAccessState?: (state: CanvasDocumentAccessState) => void;
}

interface CloudDocumentEnvelope {
	workspaceId: string | null;
	version: number;
	scopeBoardId: string | null;
	effectiveAccess: NotesEffectiveAccess | null;
	document: unknown;
}

export type CanvasDocumentAccessSource = "cloud" | "local";

export interface CanvasDocumentAccessState {
	source: CanvasDocumentAccessSource;
	workspaceId: string | null;
	isWorkspaceOwner: boolean;
	canRead: boolean;
	canEdit: boolean;
	scopeBoardId: string | null;
	effectiveScopeRootBoardIds: string[];
}

export interface CanvasCloudDocumentRequestContext {
	workspaceId: string;
	ownerUserId: string | null;
	boardId: string | null;
}

type CanvasCloudDocumentRequestContextProvider =
	() => CanvasCloudDocumentRequestContext;

interface CanvasDocumentAccessStateProvider {
	getLastAccessState: () => CanvasDocumentAccessState | null;
}

type CanvasFetch = (
	input: RequestInfo | URL,
	init?: RequestInit,
) => Promise<Response>;

const DEFAULT_CLOUD_API_BASE_URL = "https://api.darketomaly.com";
const DEFAULT_SESSION_ENDPOINT_PATH = "/v1/auth/session";
const DEFAULT_DOCUMENT_ENDPOINT_PATH = "/v1/notes/document";
const DEFAULT_WORKSPACE_ID = "default";
const DEFAULT_AUTH_CACHE_MS = 15_000;
const DEFAULT_GUEST_LOCAL_STORAGE_KEY = "notes.canvas.document.guest";
const DEFAULT_CLOUD_CACHE_STORAGE_KEY_PREFIX = "notes.canvas.document.account";

interface ResolvedCloudSession {
	authenticated: boolean;
	userStorageKey: string | null;
}

export type CanvasDocumentLoadSource = "local" | "cloud";

export class CanvasCloudAuthError extends Error {
	constructor(message = "Cloud session is not authenticated.") {
		super(message);
		this.name = "CanvasCloudAuthError";
	}
}

export class CanvasCloudRequestError extends Error {
	public readonly status: number;

	constructor(status: number, message: string) {
		super(message);
		this.status = status;
		this.name = "CanvasCloudRequestError";
	}
}

export class CanvasCloudConflictError extends Error {
	public readonly currentVersion: number;
	public readonly currentDocument: CanvasDocumentV1 | null;

	constructor(currentVersion: number, currentDocument: CanvasDocumentV1 | null) {
		super("Cloud document version conflict.");
		this.currentVersion = currentVersion;
		this.currentDocument = currentDocument;
		this.name = "CanvasCloudConflictError";
	}
}

export function createFullCanvasDocumentAccessState(
	source: CanvasDocumentAccessSource,
): CanvasDocumentAccessState {
	return {
		source,
		workspaceId: null,
		isWorkspaceOwner: true,
		canRead: true,
		canEdit: true,
		scopeBoardId: null,
		effectiveScopeRootBoardIds: [],
	};
}

function createDeniedCanvasDocumentAccessState(
	source: CanvasDocumentAccessSource,
	workspaceId: string | null = null,
): CanvasDocumentAccessState {
	return {
		source,
		workspaceId,
		isWorkspaceOwner: false,
		canRead: false,
		canEdit: false,
		scopeBoardId: null,
		effectiveScopeRootBoardIds: [],
	};
}

export function createCanvasCloudSessionClient({
	apiBaseUrl = DEFAULT_CLOUD_API_BASE_URL,
	authEndpointPath = DEFAULT_SESSION_ENDPOINT_PATH,
	fetchImpl,
}: CreateCanvasCloudSessionClientOptions = {}): CanvasCloudSessionClient {
	const requestUrl = resolveEndpointUrl(apiBaseUrl, authEndpointPath);
	const resolvedFetch = resolveCanvasFetch(fetchImpl);

	return {
		getSession: async () => {
			const response = await resolvedFetch(requestUrl, {
				method: "GET",
				credentials: "include",
				cache: "no-store",
			});
			if (!response.ok) {
				throw new CanvasCloudRequestError(
					response.status,
					`Cloud session check failed with status ${response.status}.`,
				);
			}

			const payload = (await response.json()) as unknown;
			return parseCloudSessionPayload(payload);
		},
	};
}

export function createCanvasCloudDocumentPersistenceAdapter({
	apiBaseUrl = DEFAULT_CLOUD_API_BASE_URL,
	documentEndpointPath = DEFAULT_DOCUMENT_ENDPOINT_PATH,
	workspaceId = DEFAULT_WORKSPACE_ID,
	ownerUserId = null,
	boardId = null,
	requestContextProvider,
	fetchImpl,
}: CreateCanvasCloudDocumentPersistenceAdapterOptions = {}): CanvasDocumentPersistenceAdapter &
	CanvasDocumentAccessStateProvider {
	const resolvedFetch = resolveCanvasFetch(fetchImpl);
	const endpointUrl = resolveEndpointUrl(apiBaseUrl, documentEndpointPath);
	let knownVersion: number | null = null;
	let knownAccessState: CanvasDocumentAccessState | null = null;
	let knownContextKey: string | null = null;
	const defaultRequestContext = normalizeCloudDocumentRequestContext(
		{ workspaceId, ownerUserId, boardId },
		workspaceId,
	);
	const resolveRequestContext = (): CanvasCloudDocumentRequestContext => {
		if (!requestContextProvider) {
			return defaultRequestContext;
		}
		return normalizeCloudDocumentRequestContext(
			requestContextProvider(),
			defaultRequestContext.workspaceId,
		);
	};
	const resetKnownStateForContext = (
		context: CanvasCloudDocumentRequestContext,
	): void => {
		const contextKey = `${context.workspaceId}:${context.ownerUserId ?? ""}:${context.boardId ?? ""}`;
		if (contextKey === knownContextKey) {
			return;
		}
		knownContextKey = contextKey;
		knownVersion = null;
		knownAccessState = null;
	};

	const buildDocumentUrl = (context: CanvasCloudDocumentRequestContext): string => {
		const url = new URL(endpointUrl);
		url.searchParams.set("workspaceId", context.workspaceId);
		if (context.ownerUserId) {
			url.searchParams.set("ownerUserId", context.ownerUserId);
		}
		if (context.boardId) {
			url.searchParams.set("boardId", context.boardId);
		}
		return url.toString();
	};

	return {
		loadDocument: async () => {
			const requestContext = resolveRequestContext();
			resetKnownStateForContext(requestContext);
			const response = await resolvedFetch(buildDocumentUrl(requestContext), {
				method: "GET",
				credentials: "include",
				cache: "no-store",
			});

			if (response.status === 401) {
				throw new CanvasCloudAuthError();
			}
			if (!response.ok) {
				throw new CanvasCloudRequestError(
					response.status,
					`Cloud document load failed with status ${response.status}.`,
				);
			}

			const payload = (await response.json()) as unknown;
			const envelope = parseCloudDocumentEnvelope(payload);
			knownVersion = envelope.version;
			if (envelope.document === null) {
				knownAccessState = normalizeCloudAccessState(envelope, null);
				return null;
			}

			const parsedDocument = parseCanvasDocumentValue(envelope.document);
			if (!parsedDocument) {
				throw new CanvasCloudRequestError(
					500,
					"Cloud document payload is invalid.",
				);
			}
			knownAccessState = normalizeCloudAccessState(envelope, parsedDocument);
			return parsedDocument;
		},
		saveDocument: async (document) => {
			const requestContext = resolveRequestContext();
			resetKnownStateForContext(requestContext);
			const ownerUserId = parseOwnerUserIdAsNumber(requestContext.ownerUserId);
			const requestPayload = {
				workspaceId: requestContext.workspaceId,
				ownerUserId,
				scopeRootBoardId: requestContext.boardId ?? undefined,
				baseVersion: knownVersion ?? 0,
				document: JSON.parse(serializeCanvasDocument(document)) as unknown,
			};
			const response = await resolvedFetch(endpointUrl, {
				method: "PUT",
				credentials: "include",
				headers: {
					"Content-Type": "application/json",
				},
				body: JSON.stringify(requestPayload),
			});

			if (response.status === 401) {
				throw new CanvasCloudAuthError();
			}

			const payload = (await response.json()) as unknown;
			if (response.status === 409) {
				const conflict = parseCloudConflictPayload(payload);
				if (conflict.currentVersion !== null) {
					knownVersion = conflict.currentVersion;
				}
				if (conflict.currentAccessState) {
					knownAccessState = conflict.currentAccessState;
				}
				throw new CanvasCloudConflictError(
					conflict.currentVersion ?? 0,
					conflict.currentDocument,
				);
			}

			if (!response.ok) {
				throw new CanvasCloudRequestError(
					response.status,
					`Cloud document save failed with status ${response.status}.`,
				);
			}

			const envelope = parseCloudDocumentEnvelope(payload);
			knownVersion = envelope.version;
			knownAccessState = normalizeCloudAccessState(envelope, document);
		},
		getLastAccessState: () => knownAccessState,
	};
}

export function createAuthAwareCanvasDocumentPersistenceAdapter({
	localAdapter,
	guestLocalAdapter,
	cloudCacheAdapter,
	cloudAdapter = createCanvasCloudDocumentPersistenceAdapter(),
	sessionClient = createCanvasCloudSessionClient(),
	authCacheMs = DEFAULT_AUTH_CACHE_MS,
	onCloudSyncError,
	onRemoteDocument,
	onDocumentLoaded,
	onResolvedAccessState,
}: CreateAuthAwareCanvasDocumentPersistenceAdapterOptions = {}): AuthAwareCanvasDocumentPersistenceAdapter {
	const resolvedGuestLocalAdapter = resolveGuestLocalAdapter(
		localAdapter,
		guestLocalAdapter,
	);
	const resolveCloudCacheAdapter = createCloudCacheAdapterResolver(
		localAdapter,
		cloudCacheAdapter,
	);
	let cachedSession: ResolvedCloudSession | null = null;
	let cachedSessionTimestamp = 0;
	const knownEmptyCloudSessionKeys = new Set<string>();
	const knownCloudAccessBySessionStorageKey = new Map<string, CanvasDocumentAccessState>();

	const notifyDocumentLoaded = (source: CanvasDocumentLoadSource): void => {
		onDocumentLoaded?.(source);
	};
	const notifyResolvedAccessState = (state: CanvasDocumentAccessState): void => {
		onResolvedAccessState?.(state);
	};
	const cacheSession = (session: CanvasCloudSession): ResolvedCloudSession => {
		cachedSession = normalizeResolvedSession(session);
		cachedSessionTimestamp = Date.now();
		return cachedSession;
	};

	const resolveSessionState = async (): Promise<ResolvedCloudSession> => {
		const now = Date.now();
		if (cachedSession && now - cachedSessionTimestamp < authCacheMs) {
			return cachedSession;
		}

		try {
			return cacheSession(await sessionClient.getSession());
		} catch (error) {
			onCloudSyncError?.(error);
			if (cachedSession) {
				return cachedSession;
			}
			cachedSession = {
				authenticated: false,
				userStorageKey: null,
			};
			cachedSessionTimestamp = now;
			return cachedSession;
		}
	};

	const setUnauthenticated = (): void => {
		cacheSession({ authenticated: false });
	};

	return {
		setSession: cacheSession,
		loadDocument: async () => {
			const sessionState = await resolveSessionState();
			if (!sessionState.authenticated) {
				const guestDocument = await resolvedGuestLocalAdapter.loadDocument();
				notifyResolvedAccessState(createFullCanvasDocumentAccessState("local"));
				notifyDocumentLoaded("local");
				return guestDocument;
			}
			const resolvedCloudCacheAdapter = resolveCloudCacheAdapter(sessionState);
			const sessionStorageKey = resolveSessionStorageKey(sessionState);

			try {
				const cloudDocument = await cloudAdapter.loadDocument();
				const cloudAccessState = resolveCloudAdapterAccessState(cloudAdapter);
				const resolvedAccessState =
					cloudAccessState ??
					createFullCanvasDocumentAccessState("cloud");
				knownCloudAccessBySessionStorageKey.set(
					sessionStorageKey,
					resolvedAccessState,
				);
				notifyResolvedAccessState(resolvedAccessState);
				if (cloudDocument) {
					knownEmptyCloudSessionKeys.delete(sessionStorageKey);
					await resolvedCloudCacheAdapter.saveDocument(cloudDocument);
					notifyDocumentLoaded("cloud");
					return cloudDocument;
				}
				knownEmptyCloudSessionKeys.add(sessionStorageKey);
				notifyDocumentLoaded("cloud");
				return null;
			} catch (error) {
				if (error instanceof CanvasCloudAuthError) {
					setUnauthenticated();
					const guestDocument = await resolvedGuestLocalAdapter.loadDocument();
					notifyResolvedAccessState(createFullCanvasDocumentAccessState("local"));
					notifyDocumentLoaded("local");
					return guestDocument;
				}
				if (
					error instanceof CanvasCloudRequestError &&
					error.status === 403
				) {
					const deniedAccessState = createDeniedCanvasDocumentAccessState(
						"cloud",
					);
					knownCloudAccessBySessionStorageKey.set(
						sessionStorageKey,
						deniedAccessState,
					);
					knownEmptyCloudSessionKeys.add(sessionStorageKey);
					notifyResolvedAccessState(deniedAccessState);
					notifyDocumentLoaded("cloud");
					return null;
				}

				onCloudSyncError?.(error);
				if (!knownEmptyCloudSessionKeys.has(sessionStorageKey)) {
					const cloudCachedDocument = await resolvedCloudCacheAdapter.loadDocument();
					if (cloudCachedDocument) {
						const knownCloudAccessState = knownCloudAccessBySessionStorageKey.get(
							sessionStorageKey,
						);
						notifyResolvedAccessState(
							knownCloudAccessState ??
								createFullCanvasDocumentAccessState("cloud"),
						);
						notifyDocumentLoaded("local");
						return cloudCachedDocument;
					}
				}
				const guestDocument = await resolvedGuestLocalAdapter.loadDocument();
				notifyResolvedAccessState(createFullCanvasDocumentAccessState("local"));
				notifyDocumentLoaded("local");
				return guestDocument;
			}
		},
		saveDocument: async (document) => {
			const sessionState = await resolveSessionState();
			if (!sessionState.authenticated) {
				await resolvedGuestLocalAdapter.saveDocument(document);
				return;
			}
			const resolvedCloudCacheAdapter = resolveCloudCacheAdapter(sessionState);
			const sessionStorageKey = resolveSessionStorageKey(sessionState);

			let pendingDocument: CanvasDocumentV1 = document;
			for (let attempt = 0; attempt < 3; attempt += 1) {
				try {
					await cloudAdapter.saveDocument(pendingDocument);
					knownEmptyCloudSessionKeys.delete(sessionStorageKey);
					await resolvedCloudCacheAdapter.saveDocument(pendingDocument);
					return;
				} catch (error) {
					if (error instanceof CanvasCloudAuthError) {
						setUnauthenticated();
						await resolvedGuestLocalAdapter.saveDocument(pendingDocument);
						return;
					}

					if (error instanceof CanvasCloudConflictError) {
						const currentDocument = await resolveCloudConflictDocument(
							error,
							cloudAdapter,
							onCloudSyncError,
						);
						if (!currentDocument) {
							await resolvedCloudCacheAdapter.saveDocument(pendingDocument);
							throw error;
						}

						const conflictResolution = compareDocumentsFreshness(
							pendingDocument,
							currentDocument,
						);
						if (conflictResolution > 0) {
							continue;
						}

						await resolvedCloudCacheAdapter.saveDocument(currentDocument);
						await onRemoteDocument?.(currentDocument);
						return;
					}

					await resolvedCloudCacheAdapter.saveDocument(pendingDocument);
					onCloudSyncError?.(error);
					return;
				}
			}

			await resolvedCloudCacheAdapter.saveDocument(pendingDocument);
			onCloudSyncError?.(
				new Error("Cloud conflict resolution exhausted retry budget."),
			);
		},
	};
}

function resolveGuestLocalAdapter(
	localAdapter: CanvasDocumentPersistenceAdapter | undefined,
	guestLocalAdapter: CanvasDocumentPersistenceAdapter | undefined,
): CanvasDocumentPersistenceAdapter {
	if (guestLocalAdapter) {
		return guestLocalAdapter;
	}

	if (localAdapter) {
		return localAdapter;
	}

	const guestPrimaryAdapter = createLocalCanvasDocumentPersistenceAdapter({
		storageKey: DEFAULT_GUEST_LOCAL_STORAGE_KEY,
	});
	const legacyGuestAdapter = createLocalCanvasDocumentPersistenceAdapter({
		storageKey: DEFAULT_LOCAL_CANVAS_DOCUMENT_STORAGE_KEY,
	});

	return {
		loadDocument: async () => {
			const guestDocument = await guestPrimaryAdapter.loadDocument();
			if (guestDocument) {
				return guestDocument;
			}

			const legacyGuestDocument = await legacyGuestAdapter.loadDocument();
			if (!legacyGuestDocument) {
				return null;
			}

			await guestPrimaryAdapter.saveDocument(legacyGuestDocument);
			return legacyGuestDocument;
		},
		saveDocument: async (document) => {
			await guestPrimaryAdapter.saveDocument(document);
		},
	};
}

function createCloudCacheAdapterResolver(
	localAdapter: CanvasDocumentPersistenceAdapter | undefined,
	cloudCacheAdapter: CanvasDocumentPersistenceAdapter | undefined,
): (session: ResolvedCloudSession) => CanvasDocumentPersistenceAdapter {
	if (cloudCacheAdapter) {
		return () => cloudCacheAdapter;
	}
	if (localAdapter) {
		return () => localAdapter;
	}

	const cacheByUserStorageKey = new Map<string, CanvasDocumentPersistenceAdapter>();
	return (session) => {
		const userStorageKey = sanitizeStorageKeySegment(
			session.userStorageKey ?? "anonymous",
		);
		const existingAdapter = cacheByUserStorageKey.get(userStorageKey);
		if (existingAdapter) {
			return existingAdapter;
		}

		const adapter = createLocalCanvasDocumentPersistenceAdapter({
			storageKey: `${DEFAULT_CLOUD_CACHE_STORAGE_KEY_PREFIX}.${userStorageKey}`,
		});
		cacheByUserStorageKey.set(userStorageKey, adapter);
		return adapter;
	};
}

function resolveSessionStorageKey(session: ResolvedCloudSession): string {
	return sanitizeStorageKeySegment(session.userStorageKey ?? "anonymous");
}

function normalizeResolvedSession(session: CanvasCloudSession): ResolvedCloudSession {
	const authenticated = session.authenticated === true;
	if (!authenticated) {
		return { authenticated: false, userStorageKey: null };
	}

	const normalizedUserId = normalizeUserStorageKey(session.userId);
	return {
		authenticated: true,
		userStorageKey: normalizedUserId,
	};
}

function normalizeUserStorageKey(value: string | number | null | undefined): string | null {
	if (typeof value === "number" && Number.isFinite(value)) {
		return String(value);
	}
	if (typeof value !== "string") {
		return null;
	}

	const trimmed = value.trim();
	return trimmed.length > 0 ? trimmed : null;
}

function sanitizeStorageKeySegment(value: string): string {
	return value.replace(/[^A-Za-z0-9._-]/g, "_");
}

function resolveCanvasFetch(fetchImpl: CanvasFetch | undefined): CanvasFetch {
	if (fetchImpl) {
		return fetchImpl;
	}

	const fetchCandidate = (globalThis as { fetch?: unknown }).fetch;
	if (typeof fetchCandidate !== "function") {
		throw new Error(
			"Cloud persistence requires a fetch implementation.",
		);
	}

	return fetchCandidate as CanvasFetch;
}

function resolveEndpointUrl(apiBaseUrl: string, endpointPath: string): string {
	const normalizedBase = apiBaseUrl.endsWith("/")
		? apiBaseUrl.slice(0, -1)
		: apiBaseUrl;
	const normalizedPath = endpointPath.startsWith("/")
		? endpointPath
		: `/${endpointPath}`;
	return `${normalizedBase}${normalizedPath}`;
}

function normalizeCloudDocumentRequestContext(
	value: {
		workspaceId?: unknown;
		ownerUserId?: unknown;
		boardId?: unknown;
	},
	fallbackWorkspaceId: string,
): CanvasCloudDocumentRequestContext {
	const workspaceId =
		typeof value.workspaceId === "string" && value.workspaceId.trim().length > 0
			? value.workspaceId.trim()
			: fallbackWorkspaceId;
	const ownerUserId = normalizeOwnerUserIdValue(value.ownerUserId);
	const boardId = normalizeBoardIdValue(value.boardId);
	return {
		workspaceId,
		ownerUserId,
		boardId,
	};
}

function normalizeOwnerUserIdValue(value: unknown): string | null {
	if (value === undefined || value === null) {
		return null;
	}
	if (typeof value === "number") {
		if (!Number.isInteger(value) || value <= 0) {
			return null;
		}
		return String(value);
	}
	if (typeof value !== "string") {
		return null;
	}

	const normalized = value.trim();
	if (!/^[1-9]\d*$/.test(normalized)) {
		return null;
	}
	return normalized;
}

function normalizeBoardIdValue(value: unknown): string | null {
	if (typeof value !== "string") {
		return null;
	}

	const normalized = value.trim();
	return normalized.length > 0 ? normalized : null;
}

function parseOwnerUserIdAsNumber(value: string | null): number | undefined {
	if (!value) {
		return undefined;
	}
	const parsed = Number(value);
	if (!Number.isInteger(parsed) || parsed <= 0) {
		return undefined;
	}
	return parsed;
}

function parseCloudSessionPayload(value: unknown): CanvasCloudSession {
	if (typeof value !== "object" || value === null) {
		return { authenticated: false };
	}

	const authenticated = (value as { authenticated?: unknown }).authenticated;
	const rawUser = (value as { user?: unknown }).user;
	let userId: string | number | null = null;
	if (typeof rawUser === "object" && rawUser !== null) {
		const rawUserId = (rawUser as { id?: unknown }).id;
		if (typeof rawUserId === "string" || typeof rawUserId === "number") {
			userId = rawUserId;
		}
	}
	return {
		authenticated: authenticated === true,
		userId,
	};
}

function parseCloudDocumentEnvelope(value: unknown): CloudDocumentEnvelope {
	if (typeof value !== "object" || value === null) {
		throw new CanvasCloudRequestError(500, "Cloud document response is invalid.");
	}

	const workspaceId =
		parseNullableNonEmptyString((value as { workspaceId?: unknown }).workspaceId) ??
		null;
	const version = (value as { version?: unknown }).version;
	if (typeof version !== "number" || !Number.isInteger(version) || version < 0) {
		throw new CanvasCloudRequestError(500, "Cloud document version is invalid.");
	}
	const scopeBoardId = parseCloudDocumentScopeBoardId(
		(value as { scope?: unknown; scopeRootBoardId?: unknown }).scope,
		(value as { scopeRootBoardId?: unknown }).scopeRootBoardId,
	);
	const rawAccess = (value as { access?: unknown }).access;
	let effectiveAccess: NotesEffectiveAccess | null = null;
	if (rawAccess !== undefined && rawAccess !== null) {
		effectiveAccess = parseNotesEffectiveAccess(rawAccess);
		if (!effectiveAccess) {
			throw new CanvasCloudRequestError(
				500,
				"Cloud document access payload is invalid.",
			);
		}
	}

	const documentValue = (value as { document?: unknown }).document;
	if (documentValue === undefined) {
		throw new CanvasCloudRequestError(500, "Cloud document payload is missing.");
	}

	if (documentValue === null) {
		return {
			workspaceId,
			version,
			scopeBoardId,
			effectiveAccess,
			document: null,
		};
	}

	if (typeof documentValue !== "object") {
		throw new CanvasCloudRequestError(500, "Cloud document payload is invalid.");
	}

	return {
		workspaceId,
		version,
		scopeBoardId,
		effectiveAccess,
		document: documentValue,
	};
}

function parseCloudConflictPayload(value: unknown): {
	currentVersion: number | null;
	currentDocument: CanvasDocumentV1 | null;
	currentAccessState: CanvasDocumentAccessState | null;
} {
	if (typeof value !== "object" || value === null) {
		return { currentVersion: null, currentDocument: null, currentAccessState: null };
	}

	const current = (value as { current?: unknown }).current;
	if (typeof current !== "object" || current === null) {
		return { currentVersion: null, currentDocument: null, currentAccessState: null };
	}

	const currentVersion = (current as { version?: unknown }).version;
	const normalizedVersion =
		typeof currentVersion === "number" && Number.isInteger(currentVersion) && currentVersion >= 0
			? currentVersion
			: null;
	let currentAccessState: CanvasDocumentAccessState | null = null;
	let currentDocument: CanvasDocumentV1 | null = null;
	try {
		const currentEnvelope = parseCloudDocumentEnvelope(current);
		currentDocument = parseCanvasDocumentValue(currentEnvelope.document);
		currentAccessState = normalizeCloudAccessState(currentEnvelope, currentDocument);
	} catch {
		currentDocument = parseCanvasDocumentValue((current as { document?: unknown }).document);
		currentAccessState = null;
	}

	return {
		currentVersion: normalizedVersion,
		currentDocument: currentDocument ?? null,
		currentAccessState,
	};
}

function resolveCloudAdapterAccessState(
	adapter: CanvasDocumentPersistenceAdapter,
): CanvasDocumentAccessState | null {
	const candidate = adapter as Partial<CanvasDocumentAccessStateProvider>;
	if (typeof candidate.getLastAccessState !== "function") {
		return null;
	}
	return candidate.getLastAccessState();
}

function normalizeCloudAccessState(
	envelope: CloudDocumentEnvelope,
	document: CanvasDocumentV1 | null,
): CanvasDocumentAccessState {
	const effectiveAccess = envelope.effectiveAccess;
	if (!effectiveAccess) {
		return {
			...createFullCanvasDocumentAccessState("cloud"),
			workspaceId: envelope.workspaceId ?? document?.metadata.workspaceId ?? null,
			scopeBoardId: envelope.scopeBoardId,
		};
	}

	const effectiveScopeRootBoardIds = new Set<string>();
	for (const scope of effectiveAccess.effectiveScopes) {
		if (scope.scopeRootBoardId.length > 0) {
			effectiveScopeRootBoardIds.add(scope.scopeRootBoardId);
		}
	}
	if (effectiveScopeRootBoardIds.size === 0 && envelope.scopeBoardId) {
		effectiveScopeRootBoardIds.add(envelope.scopeBoardId);
	}

	return {
		source: "cloud",
		workspaceId: effectiveAccess.workspaceId,
		isWorkspaceOwner: effectiveAccess.isWorkspaceOwner,
		canRead: effectiveAccess.canRead,
		canEdit: effectiveAccess.canEdit,
		scopeBoardId: envelope.scopeBoardId,
		effectiveScopeRootBoardIds: Array.from(effectiveScopeRootBoardIds),
	};
}

function parseCloudDocumentScopeBoardId(
	scopeValue: unknown,
	legacyScopeRootBoardId: unknown,
): string | null {
	const hasLegacyScopeRootBoardId = legacyScopeRootBoardId !== undefined;
	const legacyScopeBoardIdValue =
		parseNullableNonEmptyString(legacyScopeRootBoardId);
	if (hasLegacyScopeRootBoardId && legacyScopeBoardIdValue === undefined) {
		throw new CanvasCloudRequestError(500, "Cloud document scope board is invalid.");
	}
	const legacyScopeBoardId = legacyScopeBoardIdValue ?? null;
	if (scopeValue === undefined) {
		return legacyScopeBoardId;
	}
	if (scopeValue === null) {
		return null;
	}
	if (typeof scopeValue !== "object") {
		throw new CanvasCloudRequestError(500, "Cloud document scope payload is invalid.");
	}

	const boardId = parseNullableNonEmptyString((scopeValue as { boardId?: unknown }).boardId);
	if (
		(boardId === null || boardId === undefined) &&
		(scopeValue as { boardId?: unknown }).boardId !== undefined
	) {
		throw new CanvasCloudRequestError(500, "Cloud document scope board is invalid.");
	}
	if (boardId !== undefined) {
		return boardId;
	}
	return legacyScopeBoardId;
}

function parseNullableNonEmptyString(value: unknown): string | null | undefined {
	if (value === undefined) {
		return undefined;
	}
	if (value === null) {
		return null;
	}
	if (typeof value !== "string") {
		return undefined;
	}
	const normalized = value.trim();
	return normalized.length > 0 ? normalized : null;
}

async function resolveCloudConflictDocument(
	conflictError: CanvasCloudConflictError,
	cloudAdapter: CanvasDocumentPersistenceAdapter,
	onCloudSyncError: ((error: unknown) => void) | undefined,
): Promise<CanvasDocumentV1 | null> {
	if (conflictError.currentDocument) {
		return conflictError.currentDocument;
	}

	try {
		return await cloudAdapter.loadDocument();
	} catch (error) {
		onCloudSyncError?.(error);
		return null;
	}
}

function compareDocumentsFreshness(
	localDocument: CanvasDocumentV1,
	remoteDocument: CanvasDocumentV1,
): number {
	const localTimestamp = Date.parse(localDocument.metadata.updatedAt);
	const remoteTimestamp = Date.parse(remoteDocument.metadata.updatedAt);
	const localTimestampFinite = Number.isFinite(localTimestamp);
	const remoteTimestampFinite = Number.isFinite(remoteTimestamp);
	if (localTimestampFinite && remoteTimestampFinite && localTimestamp !== remoteTimestamp) {
		return localTimestamp - remoteTimestamp;
	}
	if (localTimestampFinite !== remoteTimestampFinite) {
		return localTimestampFinite ? 1 : -1;
	}

	const localSerialized = serializeCanvasDocument(localDocument);
	const remoteSerialized = serializeCanvasDocument(remoteDocument);
	if (localSerialized === remoteSerialized) {
		return 0;
	}
	return localSerialized > remoteSerialized ? 1 : -1;
}
