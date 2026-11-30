import {
	parseNotesRealtimeSessionResponse,
	type NotesRealtimeSessionResponse,
} from "./contracts";

type CanvasFetch = (
	input: RequestInfo | URL,
	init?: RequestInit,
) => Promise<Response>;

const DEFAULT_CLOUD_API_BASE_URL = "https://api.darketomaly.com";
const DEFAULT_REALTIME_SESSION_ENDPOINT_PATH = "/v1/notes/realtime/session";

export interface NotesRealtimeSessionRequest {
	workspaceId?: string;
	ownerUserId?: number;
	boardId?: string;
}

export interface CreateNotesRealtimeSessionClientOptions {
	apiBaseUrl?: string;
	sessionEndpointPath?: string;
	fetchImpl?: CanvasFetch;
}

export interface NotesRealtimeSessionClient {
	getSession: (
		request?: NotesRealtimeSessionRequest,
	) => Promise<NotesRealtimeSessionResponse>;
}

export class NotesRealtimeSessionAuthError extends Error {
	constructor(message = "Realtime session requires an authenticated cloud session.") {
		super(message);
		this.name = "NotesRealtimeSessionAuthError";
	}
}

export class NotesRealtimeSessionRequestError extends Error {
	public readonly status: number;

	constructor(status: number, message: string) {
		super(message);
		this.status = status;
		this.name = "NotesRealtimeSessionRequestError";
	}
}

export function createNotesRealtimeSessionClient({
	apiBaseUrl = DEFAULT_CLOUD_API_BASE_URL,
	sessionEndpointPath = DEFAULT_REALTIME_SESSION_ENDPOINT_PATH,
	fetchImpl,
}: CreateNotesRealtimeSessionClientOptions = {}): NotesRealtimeSessionClient {
	const endpointUrl = resolveEndpointUrl(apiBaseUrl, sessionEndpointPath);
	const resolvedFetch = resolveCanvasFetch(fetchImpl);

	return {
		getSession: async (request = {}) => {
			const requestUrl = buildRequestUrl(endpointUrl, request);
			const response = await resolvedFetch(requestUrl, {
				method: "GET",
				credentials: "include",
				cache: "no-store",
			});

			if (response.status === 401) {
				throw new NotesRealtimeSessionAuthError();
			}

			const payload = (await response.json()) as unknown;
			if (!response.ok) {
				const message =
					parseErrorMessage(payload) ??
					`Realtime session request failed with status ${response.status}.`;
				throw new NotesRealtimeSessionRequestError(response.status, message);
			}

			const parsedSession = parseNotesRealtimeSessionResponse(payload);
			if (!parsedSession) {
				throw new NotesRealtimeSessionRequestError(
					500,
					"Realtime session response payload is invalid.",
				);
			}

			return parsedSession;
		},
	};
}

function buildRequestUrl(
	baseUrl: string,
	request: NotesRealtimeSessionRequest,
): string {
	const url = new URL(baseUrl);
	if (request.workspaceId) {
		url.searchParams.set("workspaceId", request.workspaceId);
	}
	if (typeof request.ownerUserId === "number" && Number.isFinite(request.ownerUserId)) {
		url.searchParams.set("ownerUserId", String(Math.trunc(request.ownerUserId)));
	}
	if (request.boardId) {
		url.searchParams.set("boardId", request.boardId);
	}
	return url.toString();
}

function parseErrorMessage(value: unknown): string | null {
	if (typeof value !== "object" || value === null) {
		return null;
	}
	const messageValue = (value as { message?: unknown }).message;
	return typeof messageValue === "string" && messageValue.trim().length > 0
		? messageValue.trim()
		: null;
}

function resolveCanvasFetch(fetchImpl: CanvasFetch | undefined): CanvasFetch {
	if (fetchImpl) {
		return fetchImpl;
	}

	const fetchCandidate = (globalThis as { fetch?: unknown }).fetch;
	if (typeof fetchCandidate !== "function") {
		throw new Error("Realtime session client requires a fetch implementation.");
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
