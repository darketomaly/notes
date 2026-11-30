type CanvasFetch = (
	input: RequestInfo | URL,
	init?: RequestInit,
) => Promise<Response>;

const DEFAULT_CLOUD_API_BASE_URL = "https://api.darketomaly.com";
const DEFAULT_USER_SUGGESTIONS_ENDPOINT_PATH = "/v1/notes/share/user-suggestions";
const DEFAULT_USER_SUGGESTIONS_LIMIT = 5;

export interface NotesUserSuggestion {
	userId: number;
	login: string;
	avatarUrl: string | null;
	profileUrl: string | null;
}

export interface NotesUserSuggestionsClient {
	searchUsers: (
		query: string,
		options?: {
			limit?: number;
			signal?: AbortSignal;
		},
	) => Promise<NotesUserSuggestion[]>;
}

export interface CreateNotesUserSuggestionsClientOptions {
	apiBaseUrl?: string;
	userSuggestionsEndpointPath?: string;
	fetchImpl?: CanvasFetch;
}

export class NotesUserSuggestionsRequestError extends Error {
	public readonly status: number;

	constructor(status: number, message: string) {
		super(message);
		this.status = status;
		this.name = "NotesUserSuggestionsRequestError";
	}
}

export function createNotesUserSuggestionsClient({
	apiBaseUrl = DEFAULT_CLOUD_API_BASE_URL,
	userSuggestionsEndpointPath = DEFAULT_USER_SUGGESTIONS_ENDPOINT_PATH,
	fetchImpl,
}: CreateNotesUserSuggestionsClientOptions = {}): NotesUserSuggestionsClient {
	const endpointUrl = resolveEndpointUrl(apiBaseUrl, userSuggestionsEndpointPath);
	const resolvedFetch = resolveCanvasFetch(fetchImpl);

	return {
		searchUsers: async (query, options = {}) => {
			const normalizedQuery = normalizeQuery(query);
			if (normalizedQuery.length < 2) {
				return [];
			}

			const requestUrl = buildRequestUrl(endpointUrl, normalizedQuery, options.limit);
			const response = await resolvedFetch(requestUrl, {
				method: "GET",
				credentials: "include",
				cache: "no-store",
				signal: options.signal,
			});
			const payload = (await response.json()) as unknown;
			if (!response.ok) {
				const message =
					parseErrorMessage(payload) ??
					`User suggestions request failed with status ${response.status}.`;
				throw new NotesUserSuggestionsRequestError(response.status, message);
			}

			return parseSuggestionsResponsePayload(payload);
		},
	};
}

function buildRequestUrl(
	baseUrl: string,
	query: string,
	limit: number | undefined,
): string {
	const url = new URL(baseUrl);
	url.searchParams.set("q", query);
	const normalizedLimit = Number.isFinite(limit) ? Math.trunc(limit ?? 0) : NaN;
	if (Number.isInteger(normalizedLimit) && normalizedLimit > 0) {
		url.searchParams.set("limit", String(Math.min(normalizedLimit, 10)));
	} else {
		url.searchParams.set("limit", String(DEFAULT_USER_SUGGESTIONS_LIMIT));
	}
	return url.toString();
}

function parseSuggestionsResponsePayload(value: unknown): NotesUserSuggestion[] {
	if (!isRecord(value) || !Array.isArray(value.suggestions)) {
		return [];
	}

	const suggestions: NotesUserSuggestion[] = [];
	for (const entry of value.suggestions) {
		if (!isRecord(entry)) {
			continue;
		}

		const userId = parsePositiveInteger(entry.userId);
		const login = parseNonEmptyString(entry.login);
		if (userId === null || !login) {
			continue;
		}

		suggestions.push({
			userId,
			login,
			avatarUrl: parseNullableTrimmedString(entry.avatarUrl),
			profileUrl: parseNullableTrimmedString(entry.profileUrl),
		});
	}

	return suggestions;
}

function normalizeQuery(query: string): string {
	const trimmed = query.trim();
	return trimmed.startsWith("@") ? trimmed.slice(1).trim() : trimmed;
}

function parseErrorMessage(value: unknown): string | null {
	if (!isRecord(value)) {
		return null;
	}

	const messageValue = value.message;
	return typeof messageValue === "string" && messageValue.trim().length > 0
		? messageValue.trim()
		: null;
}

function parsePositiveInteger(value: unknown): number | null {
	if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
		return null;
	}
	return value;
}

function parseNonEmptyString(value: unknown): string | null {
	if (typeof value !== "string") {
		return null;
	}
	const normalized = value.trim();
	return normalized.length > 0 ? normalized : null;
}

function parseNullableTrimmedString(value: unknown): string | null {
	const normalized = parseNonEmptyString(value);
	return normalized ?? null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function resolveCanvasFetch(fetchImpl: CanvasFetch | undefined): CanvasFetch {
	if (fetchImpl) {
		return fetchImpl;
	}

	const fetchCandidate = (globalThis as { fetch?: unknown }).fetch;
	if (typeof fetchCandidate !== "function") {
		throw new Error("User suggestions client requires a fetch implementation.");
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
