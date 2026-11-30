import {
	parseCanvasDocumentValue,
	serializeCanvasDocument,
	type CanvasDocumentV1,
} from "./document";
import {
	createLocalCanvasDocumentPersistenceAdapter,
	type CanvasDocumentPersistenceAdapter,
} from "./persistence";

export interface CanvasCloudSession {
	authenticated: boolean;
}

export interface CanvasCloudSessionClient {
	getSession: () => Promise<CanvasCloudSession>;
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
	fetchImpl?: CanvasFetch;
}

export interface CreateAuthAwareCanvasDocumentPersistenceAdapterOptions {
	localAdapter?: CanvasDocumentPersistenceAdapter;
	cloudAdapter?: CanvasDocumentPersistenceAdapter;
	sessionClient?: CanvasCloudSessionClient;
	authCacheMs?: number;
	onCloudSyncError?: (error: unknown) => void;
	onRemoteDocument?: (document: CanvasDocumentV1) => void | Promise<void>;
}

interface CloudDocumentEnvelope {
	version: number;
	document: unknown;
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
	fetchImpl,
}: CreateCanvasCloudDocumentPersistenceAdapterOptions = {}): CanvasDocumentPersistenceAdapter {
	const resolvedFetch = resolveCanvasFetch(fetchImpl);
	const endpointUrl = resolveEndpointUrl(apiBaseUrl, documentEndpointPath);
	let knownVersion: number | null = null;

	const buildDocumentUrl = (): string => {
		const url = new URL(endpointUrl);
		url.searchParams.set("workspaceId", workspaceId);
		return url.toString();
	};

	return {
		loadDocument: async () => {
			const response = await resolvedFetch(buildDocumentUrl(), {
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
				return null;
			}

			const parsedDocument = parseCanvasDocumentValue(envelope.document);
			if (!parsedDocument) {
				throw new CanvasCloudRequestError(
					500,
					"Cloud document payload is invalid.",
				);
			}
			return parsedDocument;
		},
		saveDocument: async (document) => {
			const requestPayload = {
				workspaceId,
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
		},
	};
}

export function createAuthAwareCanvasDocumentPersistenceAdapter({
	localAdapter = createLocalCanvasDocumentPersistenceAdapter(),
	cloudAdapter = createCanvasCloudDocumentPersistenceAdapter(),
	sessionClient = createCanvasCloudSessionClient(),
	authCacheMs = DEFAULT_AUTH_CACHE_MS,
	onCloudSyncError,
	onRemoteDocument,
}: CreateAuthAwareCanvasDocumentPersistenceAdapterOptions = {}): CanvasDocumentPersistenceAdapter {
	let cachedAuthenticated: boolean | null = null;
	let cachedAuthTimestamp = 0;

	const resolveAuthenticatedState = async (): Promise<boolean> => {
		const now = Date.now();
		if (
			cachedAuthenticated !== null &&
			now - cachedAuthTimestamp < authCacheMs
		) {
			return cachedAuthenticated;
		}

		try {
			const session = await sessionClient.getSession();
			cachedAuthenticated = session.authenticated;
			cachedAuthTimestamp = now;
			return cachedAuthenticated;
		} catch (error) {
			onCloudSyncError?.(error);
			if (cachedAuthenticated !== null) {
				return cachedAuthenticated;
			}
			cachedAuthenticated = false;
			cachedAuthTimestamp = now;
			return false;
		}
	};

	const setUnauthenticated = (): void => {
		cachedAuthenticated = false;
		cachedAuthTimestamp = Date.now();
	};

	return {
		loadDocument: async () => {
			const isAuthenticated = await resolveAuthenticatedState();
			if (!isAuthenticated) {
				return localAdapter.loadDocument();
			}

			try {
				const cloudDocument = await cloudAdapter.loadDocument();
				if (cloudDocument) {
					await localAdapter.saveDocument(cloudDocument);
					return cloudDocument;
				}

				const localDocument = await localAdapter.loadDocument();
				if (!localDocument) {
					return null;
				}

				try {
					await cloudAdapter.saveDocument(localDocument);
				} catch (error) {
					if (error instanceof CanvasCloudAuthError) {
						setUnauthenticated();
					} else {
						onCloudSyncError?.(error);
					}
				}
				return localDocument;
			} catch (error) {
				if (error instanceof CanvasCloudAuthError) {
					setUnauthenticated();
					return localAdapter.loadDocument();
				}
				onCloudSyncError?.(error);
				return localAdapter.loadDocument();
			}
		},
		saveDocument: async (document) => {
			const isAuthenticated = await resolveAuthenticatedState();
			if (!isAuthenticated) {
				await localAdapter.saveDocument(document);
				return;
			}

			let pendingDocument: CanvasDocumentV1 = document;
			for (let attempt = 0; attempt < 3; attempt += 1) {
				try {
					await cloudAdapter.saveDocument(pendingDocument);
					await localAdapter.saveDocument(pendingDocument);
					return;
				} catch (error) {
					if (error instanceof CanvasCloudAuthError) {
						setUnauthenticated();
						await localAdapter.saveDocument(pendingDocument);
						return;
					}

					if (error instanceof CanvasCloudConflictError) {
						const currentDocument = await resolveCloudConflictDocument(
							error,
							cloudAdapter,
							onCloudSyncError,
						);
						if (!currentDocument) {
							await localAdapter.saveDocument(pendingDocument);
							throw error;
						}

						const conflictResolution = compareDocumentsFreshness(
							pendingDocument,
							currentDocument,
						);
						if (conflictResolution > 0) {
							continue;
						}

						await localAdapter.saveDocument(currentDocument);
						await onRemoteDocument?.(currentDocument);
						return;
					}

					await localAdapter.saveDocument(pendingDocument);
					onCloudSyncError?.(error);
					return;
				}
			}

			await localAdapter.saveDocument(pendingDocument);
			onCloudSyncError?.(
				new Error("Cloud conflict resolution exhausted retry budget."),
			);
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

function parseCloudSessionPayload(value: unknown): CanvasCloudSession {
	if (typeof value !== "object" || value === null) {
		return { authenticated: false };
	}

	const authenticated = (value as { authenticated?: unknown }).authenticated;
	return {
		authenticated: authenticated === true,
	};
}

function parseCloudDocumentEnvelope(value: unknown): CloudDocumentEnvelope {
	if (typeof value !== "object" || value === null) {
		throw new CanvasCloudRequestError(500, "Cloud document response is invalid.");
	}

	const version = (value as { version?: unknown }).version;
	if (typeof version !== "number" || !Number.isInteger(version) || version < 0) {
		throw new CanvasCloudRequestError(500, "Cloud document version is invalid.");
	}

	const documentValue = (value as { document?: unknown }).document;
	if (documentValue === undefined) {
		throw new CanvasCloudRequestError(500, "Cloud document payload is missing.");
	}

	if (documentValue === null) {
		return { version, document: null };
	}

	if (typeof documentValue !== "object") {
		throw new CanvasCloudRequestError(500, "Cloud document payload is invalid.");
	}

	return {
		version,
		document: documentValue,
	};
}

function parseCloudConflictPayload(value: unknown): {
	currentVersion: number | null;
	currentDocument: CanvasDocumentV1 | null;
} {
	if (typeof value !== "object" || value === null) {
		return { currentVersion: null, currentDocument: null };
	}

	const current = (value as { current?: unknown }).current;
	if (typeof current !== "object" || current === null) {
		return { currentVersion: null, currentDocument: null };
	}

	const currentVersion = (current as { version?: unknown }).version;
	const normalizedVersion =
		typeof currentVersion === "number" && Number.isInteger(currentVersion) && currentVersion >= 0
			? currentVersion
			: null;
	const currentDocument = parseCanvasDocumentValue((current as { document?: unknown }).document);

	return {
		currentVersion: normalizedVersion,
		currentDocument: currentDocument ?? null,
	};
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
