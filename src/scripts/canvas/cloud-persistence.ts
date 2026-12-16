import {
	parseCanvasDocumentValue,
	normalizeCanvasDocument,
	type CanvasDocument,
} from "./document";
import {
	parseNotesEffectiveAccess,
	type NotesEffectiveAccess,
} from "./sharing/contracts";
import type { CanvasDocumentPersistenceAdapter } from "./persistence";
import { parseReadableBoardAncestors, type ReadableBoardAncestor } from "./board-breadcrumbs";
import {
	CanvasCloudRequestError, CanvasCloudRetryExhaustedError,
	getCanvasCloudJsonUploadDeadlineMs, isTransientCloudError, requestCanvasCloudJson, type CanvasFetch,
	type CanvasCloudRequestPhase,
} from "./cloud-requests";
export { CanvasCloudRequestError } from "./cloud-requests";

export interface CanvasCloudSession {
	authenticated: boolean;
	userId?: string | number | null;
}

export interface CanvasCloudSessionClient {
	getSession: (signal?: AbortSignal, onProgress?: (phase: CanvasCloudRequestPhase) => void) => Promise<CanvasCloudSession>;
}

export interface CanvasCloudDocumentPersistenceAdapter extends CanvasDocumentPersistenceAdapter {
	getLastAccessState: () => CanvasDocumentAccessState | null;
	getCommittedVersion: () => number | null;
	adoptCommittedVersion: (version: number, context: CanvasCloudDocumentRequestContext) => void;
}

export interface AuthAwareCanvasDocumentPersistenceAdapter extends CanvasDocumentPersistenceAdapter {
	setSession: (session: CanvasCloudSession) => void;
	getScopeSignal: () => AbortSignal;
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
	cloudAdapter?: CanvasDocumentPersistenceAdapter;
	sessionClient?: CanvasCloudSessionClient;
	authCacheMs?: number;
	onCloudSyncError?: (error: unknown) => void;
	onRemoteDocument?: (document: CanvasDocument) => void | Promise<void>;
	onDocumentLoaded?: (source: CanvasDocumentLoadSource) => void;
	onResolvedAccessState?: (state: CanvasDocumentAccessState) => void;
}

interface CloudDocumentEnvelope {
	workspaceId: string | null;
	version: number;
	scopeBoardId: string | null;
	effectiveAccess: NotesEffectiveAccess | null;
	readableAncestors: ReadableBoardAncestor[];
	document: unknown;
}

export type CanvasDocumentAccessSource = "cloud" | "development";
export type CanvasDocumentUnavailableReason = "loading" | "login-required" | "load-failed";

export interface CanvasDocumentAccessState {
	source: CanvasDocumentAccessSource;
	workspaceId: string | null;
	isWorkspaceOwner: boolean;
	canRead: boolean;
	canEdit: boolean;
	scopeBoardId: string | null;
	effectiveScopeRootBoardIds: string[];
	readableAncestors?: ReadableBoardAncestor[];
	unavailableReason?: CanvasDocumentUnavailableReason;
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

const DEFAULT_CLOUD_API_BASE_URL = "https://api.darketomaly.com";
const DEFAULT_SESSION_ENDPOINT_PATH = "/v1/auth/session";
const DEFAULT_DOCUMENT_ENDPOINT_PATH = "/v1/notes/document";
const DEFAULT_WORKSPACE_ID = "default";
const DEFAULT_AUTH_CACHE_MS = 15_000;
export type CanvasDocumentLoadSource = CanvasDocumentAccessSource;

export class CanvasCloudAuthError extends Error {
	constructor(message = "Cloud session is not authenticated.") {
		super(message);
		this.name = "CanvasCloudAuthError";
	}
}

export class CanvasCloudConflictError extends Error {
	public readonly currentVersion: number;
	public readonly currentDocument: CanvasDocument | null;

	constructor(currentVersion: number, currentDocument: CanvasDocument | null) {
		super("Cloud notes changed elsewhere. Your unsaved edits remain in this page; resolve the conflict before saving.");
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

export function createDeniedCanvasDocumentAccessState(
	unavailableReason?: CanvasDocumentUnavailableReason,
): CanvasDocumentAccessState {
	return {
		source: "cloud",
		workspaceId: null,
		isWorkspaceOwner: false,
		canRead: false,
		canEdit: false,
		scopeBoardId: null,
		effectiveScopeRootBoardIds: [],
		...(unavailableReason ? { unavailableReason } : {}),
	};
}

export function createCanvasCloudSessionClient({
	apiBaseUrl = DEFAULT_CLOUD_API_BASE_URL,
	authEndpointPath = DEFAULT_SESSION_ENDPOINT_PATH,
	fetchImpl,
}: CreateCanvasCloudSessionClientOptions = {}): CanvasCloudSessionClient {
	const requestUrl = resolveEndpointUrl(apiBaseUrl, authEndpointPath);
	const resolvedFetch = resolveCanvasFetch(fetchImpl);
	let retryNotBefore = 0;

	return {
		getSession: async (signal, onProgress) => {
			const { response, payload } = await requestCanvasCloudJson(resolvedFetch, requestUrl, {
				method: "GET",
				credentials: "include",
				cache: "no-store",
			}, signal, retryNotBefore, onProgress).catch((error: unknown) => {
				if (error instanceof CanvasCloudRetryExhaustedError) retryNotBefore = error.retryNotBefore;
				throw error;
			});
			retryNotBefore = 0;
			if (response.status === 401) {
				return { authenticated: false };
			}
			if (!response.ok) {
				throw new CanvasCloudRequestError(
					response.status,
					`Cloud session check failed with status ${response.status}.`,
				);
			}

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
}: CreateCanvasCloudDocumentPersistenceAdapterOptions = {}): CanvasCloudDocumentPersistenceAdapter {
	const resolvedFetch = resolveCanvasFetch(fetchImpl);
	const endpointUrl = resolveEndpointUrl(apiBaseUrl, documentEndpointPath);
	let knownVersion: number | null = null;
	let knownAccessState: CanvasDocumentAccessState | null = null;
	let knownContextKey: string | null = null;
	let scopeController = new AbortController();
	let pendingSave: {
		document: CanvasDocument; body: string; saveId: string; baseVersion: number; retryNotBefore: number; deadlineMs: number;
	} | null = null;
	let blockedConflict: CanvasCloudConflictError | null = null;
	let loadRetryNotBefore = 0;
	const cancelPending = (): void => {
		scopeController.abort(new CanvasCloudAuthError("Cloud document scope changed during the request."));
		scopeController = new AbortController();
		knownVersion = null;
		knownAccessState = null;
		pendingSave = null;
		blockedConflict = null;
		loadRetryNotBefore = 0;
	};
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
		const contextKey = JSON.stringify(context);
		if (contextKey === knownContextKey) {
			return;
		}
		knownContextKey = contextKey;
		cancelPending();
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
	const fetchForContext = (context: CanvasCloudDocumentRequestContext): CanvasFetch => (input, init) => {
		if (JSON.stringify(resolveRequestContext()) !== JSON.stringify(context)) {
			throw new CanvasCloudAuthError("Cloud document scope changed before the request.");
		}
		return resolvedFetch(input, init);
	};

	return {
		cancelPending,
		getCommittedVersion: () => knownVersion,
		adoptCommittedVersion: (version, context) => {
			if (!pendingSave && JSON.stringify(context) === knownContextKey &&
				JSON.stringify(resolveRequestContext()) === knownContextKey &&
				Number.isSafeInteger(version) && version >= (knownVersion ?? 0)) {
				knownVersion = version;
				blockedConflict = null;
			}
		},
		loadDocument: async (signal) => {
			const requestContext = resolveRequestContext();
			resetKnownStateForContext(requestContext);
			const requestSignal = AbortSignal.any([scopeController.signal, ...(signal ? [signal] : [])]);
			const { response, payload } = await requestCanvasCloudJson(fetchForContext(requestContext), buildDocumentUrl(requestContext), {
				method: "GET",
				credentials: "include",
				cache: "no-store",
			}, requestSignal, loadRetryNotBefore).catch((error: unknown) => {
				if (error instanceof CanvasCloudRetryExhaustedError) loadRetryNotBefore = error.retryNotBefore;
				throw error;
			});
			loadRetryNotBefore = 0;
			requestSignal.throwIfAborted();
			if (JSON.stringify(resolveRequestContext()) !== knownContextKey) {
				throw new CanvasCloudAuthError("Cloud document scope changed during the request.");
			}

			if (response.status === 401) {
				throw new CanvasCloudAuthError();
			}
			if (!response.ok) {
				throw new CanvasCloudRequestError(
					response.status,
					`Cloud document load failed with status ${response.status}.`,
				);
			}

			const envelope = parseCloudDocumentEnvelope(payload);
			knownVersion = envelope.version;
			if (!pendingSave) blockedConflict = null;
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
		saveDocument: async (document, signal, options) => {
			const requestContext = resolveRequestContext();
			resetKnownStateForContext(requestContext);
			if (blockedConflict) throw blockedConflict;
			const requestSignal = AbortSignal.any([scopeController.signal, ...(signal ? [signal] : [])]);
			do {
				pendingSave ??= (() => {
					const saveId = crypto.randomUUID();
					const baseVersion = knownVersion ?? 0;
					const body = JSON.stringify({
						saveId, baseVersion,
						workspaceId: requestContext.workspaceId,
						ownerUserId: parseOwnerUserIdAsNumber(requestContext.ownerUserId),
						scopeRootBoardId: requestContext.boardId ?? undefined,
						document: normalizeCanvasDocument(document),
					});
					return {
						document, saveId, baseVersion, retryNotBefore: 0,
						body, deadlineMs: getCanvasCloudJsonUploadDeadlineMs(body),
					};
				})();
				const attempt = pendingSave;
				const { response, payload } = await requestCanvasCloudJson(fetchForContext(requestContext), endpointUrl, {
					method: "PUT", credentials: "include",
					headers: { "Content-Type": "application/json" }, body: attempt.body,
				}, requestSignal, attempt.retryNotBefore, options?.onProgress, attempt.deadlineMs).catch((error: unknown) => {
					if (error instanceof CanvasCloudRetryExhaustedError) attempt.retryNotBefore = error.retryNotBefore;
					if (pendingSave === attempt && error instanceof CanvasCloudRequestError && !isTransientCloudError(error)) {
						pendingSave = null;
					}
					throw error;
				});
				requestSignal.throwIfAborted();
				if (JSON.stringify(resolveRequestContext()) !== knownContextKey) {
					throw new CanvasCloudAuthError("Cloud document scope changed during the request.");
				}
				if (response.status === 401) throw new CanvasCloudAuthError();
				if (response.status === 409) {
					const conflict = parseCloudConflictPayload(payload);
					blockedConflict = new CanvasCloudConflictError(conflict.currentVersion ?? 0, conflict.currentDocument);
					throw blockedConflict;
				}
				const envelope = parseCloudDocumentEnvelope(payload);
				const acknowledgedId = typeof payload === "object" && payload !== null && "saveId" in payload
					? payload.saveId : undefined;
				if (envelope.version !== attempt.baseVersion + 1 ||
					(acknowledgedId != null && acknowledgedId !== attempt.saveId)) {
					throw new Error("Cloud save acknowledgement does not match the attempted write.");
				}
				knownVersion = envelope.version;
				knownAccessState = normalizeCloudAccessState(envelope, attempt.document);
				pendingSave = null;
				if (attempt.document === document) return;
			} while (true);
		},
		getLastAccessState: () => JSON.stringify(resolveRequestContext()) === knownContextKey ? knownAccessState : null,
	};
}

export function createAuthAwareCanvasDocumentPersistenceAdapter({
	cloudAdapter = createCanvasCloudDocumentPersistenceAdapter(),
	sessionClient = createCanvasCloudSessionClient(),
	authCacheMs = DEFAULT_AUTH_CACHE_MS,
	onCloudSyncError,
	onRemoteDocument,
	onDocumentLoaded,
	onResolvedAccessState,
}: CreateAuthAwareCanvasDocumentPersistenceAdapterOptions = {}): AuthAwareCanvasDocumentPersistenceAdapter {
	let cachedSession: CanvasCloudSession | null = null;
	let cachedSessionTimestamp = 0;
	let sessionRevision = 0;
	let sessionController = new AbortController();
	const cancelPending = (): void => {
		sessionRevision += 1;
		sessionController.abort(new CanvasCloudAuthError("Cloud session changed during the request."));
		sessionController = new AbortController();
		cloudAdapter.cancelPending?.();
	};

	const notifyResolvedAccessState = (state: CanvasDocumentAccessState): void => {
		onResolvedAccessState?.(state);
	};
	const cacheSession = (session: CanvasCloudSession): CanvasCloudSession => {
		if (
			!cachedSession ||
			cachedSession.authenticated !== session.authenticated ||
			String(cachedSession.userId ?? "") !== String(session.userId ?? "")
		) {
			cancelPending();
			cachedSession = { ...session };
		}
		cachedSessionTimestamp = Date.now();
		return cachedSession;
	};

	const resolveSessionState = async (
		signal?: AbortSignal,
		onProgress?: (phase: CanvasCloudRequestPhase) => void,
	): Promise<CanvasCloudSession> => {
		const now = Date.now();
		if (cachedSession && now - cachedSessionTimestamp < authCacheMs) {
			return cachedSession;
		}

		const revision = sessionRevision;
		try {
			const session = await sessionClient.getSession(
				AbortSignal.any([sessionController.signal, ...(signal ? [signal] : [])]), onProgress,
			);
			assertCurrentSession(revision);
			return cacheSession(session);
		} catch (error) {
			assertCurrentSession(revision);
			cachedSessionTimestamp = -Infinity;
			notifyResolvedAccessState(createDeniedCanvasDocumentAccessState("load-failed"));
			onCloudSyncError?.(error);
			throw error;
		}
	};

	const setUnauthenticated = (): void => {
		cacheSession({ authenticated: false });
		notifyResolvedAccessState(createDeniedCanvasDocumentAccessState("login-required"));
	};
	const assertCurrentSession = (revision: number): void => {
		if (revision !== sessionRevision) {
			throw new CanvasCloudAuthError("Cloud session changed during the request.");
		}
	};

	return {
		cancelPending,
		getScopeSignal: () => sessionController.signal,
		setSession: cacheSession,
		loadDocument: async (signal) => {
			const sessionState = await resolveSessionState(signal);
			if (sessionState !== cachedSession) {
				throw new CanvasCloudAuthError("Cloud session changed during the request.");
			}
			if (!sessionState.authenticated) {
				setUnauthenticated();
				return null;
			}
			const revision = sessionRevision;

			try {
				const cloudDocument = await cloudAdapter.loadDocument(AbortSignal.any([sessionController.signal, ...(signal ? [signal] : [])]));
				assertCurrentSession(revision);
				const cloudAccessState = resolveCloudAdapterAccessState(cloudAdapter);
				const resolvedAccessState =
					cloudAccessState ??
					createFullCanvasDocumentAccessState("cloud");
				notifyResolvedAccessState(resolvedAccessState);
				onDocumentLoaded?.(resolvedAccessState.source);
				return cloudDocument;
			} catch (error) {
				assertCurrentSession(revision);
				if (error instanceof CanvasCloudAuthError) {
					setUnauthenticated();
					return null;
				}
				if (
					error instanceof CanvasCloudRequestError &&
					error.status === 403
				) {
					notifyResolvedAccessState(createDeniedCanvasDocumentAccessState());
					return null;
				}

				notifyResolvedAccessState(createDeniedCanvasDocumentAccessState("load-failed"));
				onCloudSyncError?.(error);
				throw error;
			}
		},
		saveDocument: async (document, signal, options) => {
			const sessionState = await resolveSessionState(signal, options?.onProgress);
			if (sessionState !== cachedSession) {
				throw new CanvasCloudAuthError("Cloud session changed during the request.");
			}
			if (!sessionState.authenticated) {
				setUnauthenticated();
				throw new CanvasCloudAuthError();
			}
			const revision = sessionRevision;

			try {
				assertCurrentSession(revision);
				await cloudAdapter.saveDocument(document, AbortSignal.any([sessionController.signal, ...(signal ? [signal] : [])]), options);
				assertCurrentSession(revision);
			} catch (error) {
				assertCurrentSession(revision);
				if (error instanceof CanvasCloudAuthError) {
					setUnauthenticated();
				} else if (error instanceof CanvasCloudRequestError && error.status === 403) {
					notifyResolvedAccessState(createDeniedCanvasDocumentAccessState());
				} else {
					if (error instanceof CanvasCloudConflictError && error.currentDocument) {
						await onRemoteDocument?.(error.currentDocument);
					}
					onCloudSyncError?.(error);
				}
				throw error;
			}
		},
	};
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
	const scope = (value as { scope?: unknown }).scope;
	const rawAncestors = typeof scope === "object" && scope !== null && "readableAncestors" in scope
		? scope.readableAncestors : undefined;
	const readableAncestors = rawAncestors === undefined ? [] : parseReadableBoardAncestors(rawAncestors, scopeBoardId);
	if (!readableAncestors) throw new CanvasCloudRequestError(500, "Cloud document ancestors are invalid.");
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
			readableAncestors,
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
		readableAncestors,
		document: documentValue,
	};
}

function parseCloudConflictPayload(value: unknown): {
	currentVersion: number | null;
	currentDocument: CanvasDocument | null;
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
	let currentDocument: CanvasDocument | null = null;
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
	document: CanvasDocument | null,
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
	// Inherited grants can name ancestors omitted from the authorized child projection.
	if (envelope.scopeBoardId && (effectiveScopeRootBoardIds.size === 0 ||
		(effectiveAccess.canRead && document?.rootBoard.id === envelope.scopeBoardId))) {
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
		...(effectiveAccess.canRead && document?.rootBoard.id === envelope.scopeBoardId && envelope.readableAncestors.length
			? { readableAncestors: envelope.readableAncestors } : {}),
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
