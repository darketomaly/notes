import {
	parseCreateNotesShareGrantResponse,
	parseNotesApiErrorResponse,
	parseNotesShareGrant,
	parseRevokeNotesShareGrantResponse,
	type NotesShareGrant,
	type NotesSharingRole,
} from "./contracts";
import {
	EFFECTIVE_COLLABORATORS_VIEW,
	parseListNotesEffectiveCollaboratorsResponse,
	type NotesCollaboratorGrantingScope,
	type NotesEffectiveCollaborator,
} from "./effective-collaborators-contracts";
import { buildMockEffectiveCollaborators } from "./effective-collaborators-mock";

type CanvasFetch = (
	input: RequestInfo | URL,
	init?: RequestInit,
) => Promise<Response>;

const DEFAULT_CLOUD_API_BASE_URL = "https://api.darketomaly.com";
const DEFAULT_SHARE_GRANTS_ENDPOINT_PATH = "/v1/notes/share/grants";
const LOCAL_MOCK_GRANTS_STORAGE_KEY = "notes.canvas.share-grants.mock.v1";

export interface ListNotesShareGrantsRequest {
	workspaceId: string;
	boardId: string;
	ownerUserId?: string | null;
	userId?: string;
}

export interface CreateNotesShareGrantRequest {
	workspaceId: string;
	scopeRootBoardId: string;
	role: NotesSharingRole;
	inviteeLogin: string;
	ownerUserId?: string | null;
}

export interface RevokeNotesShareGrantRequest {
	workspaceId: string;
	grantId: string;
	ownerUserId?: string | null;
}

export interface NotesShareGrantsClient {
	listCollaborators: (
		request: ListNotesShareGrantsRequest,
		options?: { signal?: AbortSignal },
	) => Promise<NotesEffectiveCollaborator[]>;
	createGrant: (
		request: CreateNotesShareGrantRequest,
	) => Promise<NotesShareGrant>;
	revokeGrant: (
		request: RevokeNotesShareGrantRequest,
	) => Promise<NotesShareGrant>;
}

export interface CreateNotesShareGrantsClientOptions {
	apiBaseUrl?: string;
	shareGrantsEndpointPath?: string;
	fetchImpl?: CanvasFetch;
	isLocalhostOverride?: boolean;
	resolveLocalBoardPath?: (boardId: string) => readonly NotesCollaboratorGrantingScope[] | null;
}

export class NotesShareGrantsAuthError extends Error {
	constructor(message = "Sharing grants require an authenticated cloud session.") {
		super(message);
		this.name = "NotesShareGrantsAuthError";
	}
}

export class NotesShareGrantsRequestError extends Error {
	public readonly status: number;
	public readonly code: string | null;

	constructor(status: number, message: string, code: string | null = null) {
		super(message);
		this.status = status;
		this.code = code;
		this.name = "NotesShareGrantsRequestError";
	}
}

export function createNotesShareGrantsClient({
	apiBaseUrl = DEFAULT_CLOUD_API_BASE_URL,
	shareGrantsEndpointPath = DEFAULT_SHARE_GRANTS_ENDPOINT_PATH,
	fetchImpl,
	isLocalhostOverride,
	resolveLocalBoardPath,
}: CreateNotesShareGrantsClientOptions = {}): NotesShareGrantsClient {
	const useLocalMock =
		typeof isLocalhostOverride === "boolean" ? isLocalhostOverride : isLocalhostEnvironment();
	if (useLocalMock) {
		return createLocalMockShareGrantsClient(resolveLocalBoardPath);
	}

	const endpointUrl = resolveEndpointUrl(apiBaseUrl, shareGrantsEndpointPath);
	const resolvedFetch = resolveCanvasFetch(fetchImpl);

	return {
		listCollaborators: async ({ workspaceId, boardId, ownerUserId, userId }, options = {}) => {
			const requestUrl = buildListUrl(endpointUrl, {
				workspaceId,
				boardId,
				ownerUserId,
			});
			const response = await resolvedFetch(requestUrl, {
				method: "GET",
				credentials: "include",
				cache: "no-store",
				signal: options.signal,
			});
			const payload = await parseJsonPayload(response);
			ensureSuccessfulResponse(response, payload, "Share grants list request failed.");

			const parsed = parseListNotesEffectiveCollaboratorsResponse(payload);
			const expectedOwner = ownerUserId ?? userId;
			if (!parsed || parsed.workspaceId !== workspaceId || parsed.boardId !== boardId ||
				(expectedOwner !== undefined && String(parsed.ownerUserId) !== expectedOwner)) {
				throw new NotesShareGrantsRequestError(
					500,
					"Effective collaborator response payload or document scope is invalid.",
				);
			}
			return parsed.collaborators;
		},
		createGrant: async (request) => {
			const requestUrl = buildCreateUrl(endpointUrl, request.ownerUserId);
			const response = await resolvedFetch(requestUrl, {
				method: "POST",
				credentials: "include",
				cache: "no-store",
				headers: {
					"Content-Type": "application/json",
				},
				body: JSON.stringify({
					workspaceId: request.workspaceId,
					scopeRootBoardId: request.scopeRootBoardId,
					role: request.role,
					inviteeLogin: request.inviteeLogin,
				}),
			});
			const payload = await parseJsonPayload(response);
			ensureSuccessfulResponse(response, payload, "Share grant create request failed.");

			const parsed = parseCreateNotesShareGrantResponse(payload);
			if (!parsed) {
				throw new NotesShareGrantsRequestError(
					500,
					"Share grant create response payload is invalid.",
				);
			}
			return parsed.grant;
		},
		revokeGrant: async ({ workspaceId, grantId, ownerUserId }) => {
			const requestUrl = buildRevokeUrl(
				endpointUrl,
				workspaceId,
				grantId,
				ownerUserId,
			);
			const response = await resolvedFetch(requestUrl, {
				method: "DELETE",
				credentials: "include",
				cache: "no-store",
			});
			const payload = await parseJsonPayload(response);
			ensureSuccessfulResponse(response, payload, "Share grant revoke request failed.");

			const parsed = parseRevokeNotesShareGrantResponse(payload);
			if (!parsed) {
				throw new NotesShareGrantsRequestError(
					500,
					"Share grant revoke response payload is invalid.",
				);
			}
			return parsed.grant;
		},
	};
}

interface LocalMockShareGrantsStore {
	nextGrantId: number;
	grants: NotesShareGrant[];
}

function createLocalMockShareGrantsClient(
	resolveBoardPath: CreateNotesShareGrantsClientOptions["resolveLocalBoardPath"],
): NotesShareGrantsClient {
	const loadStore = (): LocalMockShareGrantsStore => {
		const fallbackStore: LocalMockShareGrantsStore = {
			nextGrantId: 1,
			grants: [],
		};
		const storage = resolveLocalStorage();
		if (!storage) {
			return fallbackStore;
		}

		try {
			const raw = storage.getItem(LOCAL_MOCK_GRANTS_STORAGE_KEY);
			if (!raw) {
				return fallbackStore;
			}
			const value = JSON.parse(raw) as unknown;
			if (!isRecord(value)) {
				return fallbackStore;
			}
			const nextGrantId =
				typeof value.nextGrantId === "number" &&
				Number.isInteger(value.nextGrantId) &&
				value.nextGrantId > 0
					? value.nextGrantId
					: 1;
			const rawGrants = Array.isArray(value.grants) ? value.grants : [];
			const principalIds = new Map<string, number>();
			const assignedIds = new Set<number>();
			const grants = rawGrants
				.map((entry) => parseNotesShareGrant(entry))
				.filter((grant): grant is NotesShareGrant => grant !== null)
				.map((grant) => {
					const login = grant.principalLogin?.toLowerCase();
					if (!login) return grant;
					let principalUserId = principalIds.get(login);
					if (principalUserId === undefined) {
						principalUserId = grant.principalUserId;
						while (assignedIds.has(principalUserId)) principalUserId += 1;
						principalIds.set(login, principalUserId);
						assignedIds.add(principalUserId);
					}
					return { ...grant, principalUserId };
				});
			return { nextGrantId, grants };
		} catch {
			return fallbackStore;
		}
	};

	const persistStore = (store: LocalMockShareGrantsStore): void => {
		const storage = resolveLocalStorage();
		if (!storage) {
			return;
		}

		try {
			storage.setItem(LOCAL_MOCK_GRANTS_STORAGE_KEY, JSON.stringify(store));
		} catch {
			// Ignore write failures and keep in-memory behavior.
		}
	};

	let store = loadStore();
	const saveStore = (): void => {
		persistStore(store);
	};

	return {
		listCollaborators: async ({ workspaceId, boardId, ownerUserId }, options = {}) => {
			ensureLocalOwner(ownerUserId);
			options.signal?.throwIfAborted();
			const normalizedWorkspaceId = normalizeRequiredField(
				workspaceId,
				"workspaceId is required.",
			);
			const normalizedBoardId = normalizeRequiredField(
				boardId,
				"boardId is required.",
			);
			const path = resolveBoardPath?.(normalizedBoardId);
			if (!path?.length || path[path.length - 1].boardId !== normalizedBoardId) {
				throw new NotesShareGrantsRequestError(
					400, "The development board hierarchy is unavailable.", "invalid_board_id",
				);
			}
			return buildMockEffectiveCollaborators(store.grants, normalizedWorkspaceId, path);
		},
		createGrant: async ({ workspaceId, scopeRootBoardId, role, inviteeLogin, ownerUserId }) => {
			ensureLocalOwner(ownerUserId);
			const normalizedWorkspaceId = normalizeRequiredField(
				workspaceId,
				"workspaceId is required.",
			);
			const normalizedScopeRootBoardId = normalizeRequiredField(
				scopeRootBoardId,
				"scopeRootBoardId is required.",
			);
			const normalizedLogin = normalizeGitHubLogin(inviteeLogin);
			if (!normalizedLogin) {
				throw new NotesShareGrantsRequestError(
					400,
					"inviteeLogin must be a valid GitHub login.",
					"invalid_invitee_login",
				);
			}
			if (role !== "viewer" && role !== "editor") {
				throw new NotesShareGrantsRequestError(
					400,
					"role must be one of: viewer, editor.",
					"invalid_role",
				);
			}

			const now = new Date().toISOString();
			const existingIndex = store.grants.findIndex(
				(grant) =>
					grant.workspaceId === normalizedWorkspaceId &&
					grant.scopeRootBoardId === normalizedScopeRootBoardId &&
					grant.principalLogin?.toLowerCase() === normalizedLogin.toLowerCase() &&
					grant.revokedAt === null,
			);
			if (existingIndex >= 0) {
				const existingGrant = store.grants[existingIndex];
				const updatedGrant: NotesShareGrant = {
					...existingGrant,
					role,
					updatedAt: now,
					revokedAt: null,
				};
				store.grants[existingIndex] = updatedGrant;
				saveStore();
				return updatedGrant;
			}

			const grantId = String(store.nextGrantId);
			store.nextGrantId += 1;
			const createdGrant: NotesShareGrant = {
				grantId,
				workspaceId: normalizedWorkspaceId,
				scopeRootBoardId: normalizedScopeRootBoardId,
				role,
				principalUserId: buildLocalMockUserId(normalizedLogin, store.grants),
				principalLogin: normalizedLogin,
				principalAvatarUrl: buildGitHubAvatarUrl(normalizedLogin),
				createdAt: now,
				updatedAt: now,
				revokedAt: null,
			};
			store.grants.push(createdGrant);
			saveStore();
			return createdGrant;
		},
		revokeGrant: async ({ workspaceId, grantId, ownerUserId }) => {
			ensureLocalOwner(ownerUserId);
			const normalizedWorkspaceId = normalizeRequiredField(
				workspaceId,
				"workspaceId is required.",
			);
			const normalizedGrantId = normalizeRequiredField(grantId, "grantId is required.");
			const grantIndex = store.grants.findIndex(
				(grant) =>
					grant.workspaceId === normalizedWorkspaceId &&
					grant.grantId === normalizedGrantId &&
					grant.revokedAt === null,
			);
			if (grantIndex < 0) {
				throw new NotesShareGrantsRequestError(
					404,
					"No active sharing grant was found for the provided grantId.",
					"share_grant_not_found",
				);
			}

			const now = new Date().toISOString();
			const revokedGrant: NotesShareGrant = {
				...store.grants[grantIndex],
				updatedAt: now,
				revokedAt: now,
			};
			store.grants[grantIndex] = revokedGrant;
			saveStore();
			return revokedGrant;
		},
	};
}

function buildListUrl(
	baseUrl: string,
	{ workspaceId, boardId, ownerUserId }: ListNotesShareGrantsRequest,
): string {
	const url = new URL(baseUrl);
	url.searchParams.set("workspaceId", workspaceId);
	url.searchParams.set("boardId", boardId);
	const normalizedOwnerUserId = normalizeOptionalOwnerUserId(ownerUserId);
	if (normalizedOwnerUserId) {
		url.searchParams.set("ownerUserId", normalizedOwnerUserId);
	}
	url.searchParams.set("view", EFFECTIVE_COLLABORATORS_VIEW);
	return url.toString();
}

function buildCreateUrl(baseUrl: string, ownerUserId: string | null | undefined): string {
	const url = new URL(baseUrl);
	const normalizedOwnerUserId = normalizeOptionalOwnerUserId(ownerUserId);
	if (normalizedOwnerUserId) {
		url.searchParams.set("ownerUserId", normalizedOwnerUserId);
	}
	return url.toString();
}

function buildRevokeUrl(
	baseUrl: string,
	workspaceId: string,
	grantId: string,
	ownerUserId: string | null | undefined,
): string {
	const url = new URL(`${baseUrl.replace(/\/$/, "")}/${encodeURIComponent(grantId)}`);
	url.searchParams.set("workspaceId", workspaceId);
	const normalizedOwnerUserId = normalizeOptionalOwnerUserId(ownerUserId);
	if (normalizedOwnerUserId) {
		url.searchParams.set("ownerUserId", normalizedOwnerUserId);
	}
	return url.toString();
}

function ensureSuccessfulResponse(
	response: Response,
	payload: unknown,
	fallbackPrefix: string,
): void {
	if (response.status === 401) {
		throw new NotesShareGrantsAuthError();
	}
	if (response.ok) {
		return;
	}

	const parsedError = parseNotesApiErrorResponse(payload);
	if (parsedError) {
		throw new NotesShareGrantsRequestError(
			response.status,
			parsedError.message,
			parsedError.error,
		);
	}

	throw new NotesShareGrantsRequestError(
		response.status,
		`${fallbackPrefix} Status ${response.status}.`,
	);
}

async function parseJsonPayload(response: Response): Promise<unknown> {
	try {
		return (await response.json()) as unknown;
	} catch {
		return null;
	}
}

function resolveCanvasFetch(fetchImpl: CanvasFetch | undefined): CanvasFetch {
	if (fetchImpl) {
		return fetchImpl;
	}

	const fetchCandidate = (globalThis as { fetch?: unknown }).fetch;
	if (typeof fetchCandidate !== "function") {
		throw new Error("Share grants client requires a fetch implementation.");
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

function resolveLocalStorage(): Storage | null {
	const localStorageCandidate = (globalThis as { localStorage?: Storage }).localStorage;
	if (!localStorageCandidate) {
		return null;
	}
	return localStorageCandidate;
}

function ensureLocalOwner(ownerUserId: string | null | undefined): void {
	if (ownerUserId !== undefined && ownerUserId !== null) {
		throw new NotesShareGrantsRequestError(403, "Development sharing only supports your own document.", "forbidden");
	}
}

function normalizeRequiredField(value: unknown, errorMessage: string): string;
function normalizeRequiredField(value: unknown, errorMessage: null): string | null;
function normalizeRequiredField(value: unknown, errorMessage: string | null): string | null {
	if (typeof value !== "string") {
		if (errorMessage !== null) {
			throw new NotesShareGrantsRequestError(400, errorMessage, "invalid_payload");
		}
		return null;
	}
	const normalized = value.trim();
	if (normalized.length === 0) {
		if (errorMessage !== null) {
			throw new NotesShareGrantsRequestError(400, errorMessage, "invalid_payload");
		}
		return null;
	}
	return normalized;
}

function normalizeOptionalOwnerUserId(value: unknown): string | null {
	if (typeof value !== "string") {
		return null;
	}
	const normalized = value.trim();
	if (!/^[1-9]\d*$/.test(normalized)) {
		return null;
	}
	return normalized;
}

function buildGitHubAvatarUrl(login: string): string {
	return `https://github.com/${encodeURIComponent(login)}.png?size=64`;
}

function buildLocalMockUserId(login: string, grants: NotesShareGrant[]): number {
	login = login.toLowerCase();
	const existing = grants.find((grant) => grant.principalLogin?.toLowerCase() === login);
	if (existing) return existing.principalUserId;
	let hash = 13_000_000;
	for (let index = 0; index < login.length; index += 1) {
		hash = (hash * 33 + login.charCodeAt(index)) % 2_147_483_647;
	}
	let principalUserId = Math.max(1, hash);
	const usedIds = new Set(grants.map((grant) => grant.principalUserId));
	while (usedIds.has(principalUserId)) principalUserId += 1;
	return principalUserId;
}

function normalizeGitHubLogin(value: unknown): string | null {
	if (typeof value !== "string") {
		return null;
	}
	const trimmed = value.trim();
	const withoutPrefix = trimmed.startsWith("@") ? trimmed.slice(1).trim() : trimmed;
	if (withoutPrefix.length === 0 || withoutPrefix.length > 39) {
		return null;
	}
	if (withoutPrefix.startsWith("-") || withoutPrefix.endsWith("-") || withoutPrefix.includes("--")) {
		return null;
	}
	for (const character of withoutPrefix) {
		const isAlphaNumeric =
			(character >= "a" && character <= "z") ||
			(character >= "A" && character <= "Z") ||
			(character >= "0" && character <= "9");
		if (!isAlphaNumeric && character !== "-") {
			return null;
		}
	}
	return withoutPrefix;
}

function isLocalhostEnvironment(): boolean {
	const locationCandidate = (globalThis as { location?: { hostname?: unknown } }).location;
	const hostname = typeof locationCandidate?.hostname === "string"
		? locationCandidate.hostname.toLowerCase()
		: "";
	return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]" || hostname === "::1";
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}
