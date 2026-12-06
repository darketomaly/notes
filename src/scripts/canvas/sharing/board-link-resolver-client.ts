import {
	parseNotesApiErrorResponse,
	parseResolveNotesBoardLinkResponse,
	type ResolveNotesBoardLinkResponse,
} from "./contracts";

type CanvasFetch = (
	input: RequestInfo | URL,
	init?: RequestInit,
) => Promise<Response>;

const DEFAULT_CLOUD_API_BASE_URL = "https://api.darketomaly.com";
const DEFAULT_BOARD_LINK_RESOLVER_ENDPOINT_PATH = "/v1/notes/share/resolve-board-link";

export interface ResolveNotesBoardLinkRequest {
	boardId: string;
}

export interface NotesBoardLinkResolverClient {
	resolveBoardLink: (
		request: ResolveNotesBoardLinkRequest,
	) => Promise<ResolveNotesBoardLinkResponse>;
}

export interface CreateNotesBoardLinkResolverClientOptions {
	apiBaseUrl?: string;
	resolveBoardLinkEndpointPath?: string;
	fetchImpl?: CanvasFetch;
}

export class NotesBoardLinkResolverRequestError extends Error {
	public readonly status: number;
	public readonly code: string | null;

	constructor(status: number, message: string, code: string | null = null) {
		super(message);
		this.status = status;
		this.code = code;
		this.name = "NotesBoardLinkResolverRequestError";
	}
}

export function createNotesBoardLinkResolverClient({
	apiBaseUrl = DEFAULT_CLOUD_API_BASE_URL,
	resolveBoardLinkEndpointPath = DEFAULT_BOARD_LINK_RESOLVER_ENDPOINT_PATH,
	fetchImpl,
}: CreateNotesBoardLinkResolverClientOptions = {}): NotesBoardLinkResolverClient {
	const endpointUrl = resolveEndpointUrl(apiBaseUrl, resolveBoardLinkEndpointPath);
	const resolvedFetch = resolveCanvasFetch(fetchImpl);

	return {
		resolveBoardLink: async ({ boardId }) => {
			const requestUrl = buildResolveUrl(endpointUrl, boardId);
			const response = await resolvedFetch(requestUrl, {
				method: "GET",
				credentials: "include",
				cache: "no-store",
			});
			const payload = await parseJsonPayload(response);
			if (!response.ok) {
				const parsedError = parseNotesApiErrorResponse(payload);
				const message =
					parsedError?.message ??
					`Board-link resolve request failed with status ${response.status}.`;
				throw new NotesBoardLinkResolverRequestError(
					response.status,
					message,
					parsedError?.error ?? null,
				);
			}

			const parsed = parseResolveNotesBoardLinkResponse(payload);
			if (!parsed) {
				throw new NotesBoardLinkResolverRequestError(
					500,
					"Board-link resolve response payload is invalid.",
				);
			}

			return parsed;
		},
	};
}

function buildResolveUrl(baseUrl: string, boardId: string): string {
	const normalizedBoardId = boardId.trim();
	if (normalizedBoardId.length === 0) {
		throw new NotesBoardLinkResolverRequestError(
			400,
			"boardId is required.",
			"invalid_board_id",
		);
	}

	const url = new URL(baseUrl);
	url.searchParams.set("boardId", normalizedBoardId);
	return url.toString();
}

function resolveCanvasFetch(fetchImpl: CanvasFetch | undefined): CanvasFetch {
	if (fetchImpl) {
		return fetchImpl;
	}

	const fetchCandidate = (globalThis as { fetch?: unknown }).fetch;
	if (typeof fetchCandidate !== "function") {
		throw new Error("Board-link resolver client requires a fetch implementation.");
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

async function parseJsonPayload(response: Response): Promise<unknown> {
	try {
		return (await response.json()) as unknown;
	} catch {
		return null;
	}
}
