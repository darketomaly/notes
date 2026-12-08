const DEFAULT_BOARD_QUERY_PARAM = "board";
const DEFAULT_TITLE_QUERY_PARAM = "title";
const DEFAULT_WORKSPACE_QUERY_PARAM = "workspaceId";
const DEFAULT_OWNER_QUERY_PARAM = "ownerUserId";
const MAX_PAGE_TITLE_LENGTH = 120;
const URL_SYNC_NAMESPACE = "notes-canvas-url-sync.v1";

type UrlSyncMessageKind = "ready" | "board-changed" | "set-board" | "title-changed";

interface UrlSyncMessage {
	namespace: string;
	kind: UrlSyncMessageKind;
	boardId: string | null;
	pageTitle: string | null;
}

interface CreateCanvasUrlStateControllerOptions {
	boardQueryParam?: string;
	titleQueryParam?: string;
	onExternalBoardRequest?: (boardId: string) => void;
}

interface CanvasUrlStateController {
	getInitialBoardId: () => string | null;
	clearBoardShareContext: () => void;
	replaceBoardId: (boardId: string) => void;
	publishPageTitle: (pageTitle: string) => void;
	dispose: () => void;
}

export function normalizeBoardId(value: unknown): string | null {
	if (typeof value !== "string") {
		return null;
	}

	const normalized = value.trim();
	return normalized.length > 0 ? normalized : null;
}

export function parseBoardIdFromUrl(
	href: string,
	boardQueryParam = DEFAULT_BOARD_QUERY_PARAM,
): string | null {
	const url = new URL(href);
	const queryBoardId = normalizeBoardId(url.searchParams.get(boardQueryParam));
	if (queryBoardId) {
		return queryBoardId;
	}

	const hash = url.hash.startsWith("#") ? url.hash.slice(1) : url.hash;
	if (!hash) {
		return null;
	}

	const hashQuery = hash.startsWith("?") ? hash.slice(1) : hash;
	const hashBoardId = normalizeBoardId(new URLSearchParams(hashQuery).get(boardQueryParam));
	if (hashBoardId) {
		return hashBoardId;
	}

	return hash.includes("=") ? null : normalizeBoardId(hash);
}

export function buildUrlWithBoardId(
	href: string,
	boardId: string,
	boardQueryParam = DEFAULT_BOARD_QUERY_PARAM,
): string {
	const normalizedBoardId = normalizeBoardId(boardId);
	if (!normalizedBoardId) {
		return href;
	}

	const url = new URL(href);
	url.searchParams.set(boardQueryParam, normalizedBoardId);
	return url.toString();
}

export function buildUrlWithPageTitle(
	href: string,
	pageTitle: string,
	titleQueryParam = DEFAULT_TITLE_QUERY_PARAM,
): string {
	const normalizedPageTitle = normalizePageTitle(pageTitle);
	if (!normalizedPageTitle) {
		return href;
	}

	const url = new URL(href);
	url.searchParams.set(titleQueryParam, normalizedPageTitle);
	return url.toString();
}

export function buildPublicBoardShareUrl(
	href: string,
	boardId: string,
	pageTitle: string,
	boardQueryParam = DEFAULT_BOARD_QUERY_PARAM,
	titleQueryParam = DEFAULT_TITLE_QUERY_PARAM,
	workspaceQueryParam = DEFAULT_WORKSPACE_QUERY_PARAM,
	ownerQueryParam = DEFAULT_OWNER_QUERY_PARAM,
): string {
	const normalizedBoardId = normalizeBoardId(boardId);
	if (!normalizedBoardId) {
		return href;
	}

	const url = new URL(href);
	url.searchParams.set(boardQueryParam, normalizedBoardId);
	const normalizedTitle = normalizePageTitle(pageTitle);
	if (normalizedTitle) {
		url.searchParams.set(titleQueryParam, normalizedTitle);
	}
	url.searchParams.delete(workspaceQueryParam);
	url.searchParams.delete(ownerQueryParam);
	return url.toString();
}

export function buildUrlWithoutBoardShareContext(
	href: string,
	boardQueryParam = DEFAULT_BOARD_QUERY_PARAM,
	titleQueryParam = DEFAULT_TITLE_QUERY_PARAM,
	workspaceQueryParam = DEFAULT_WORKSPACE_QUERY_PARAM,
	ownerQueryParam = DEFAULT_OWNER_QUERY_PARAM,
	boardIdToClear: string | null = null,
	clearDirectHashToken = false,
): string {
	const url = new URL(href);
	url.searchParams.delete(boardQueryParam);
	url.searchParams.delete(titleQueryParam);
	url.searchParams.delete(workspaceQueryParam);
	url.searchParams.delete(ownerQueryParam);

	const rawHash = url.hash.startsWith("#") ? url.hash.slice(1) : url.hash;
	if (rawHash.includes("=")) {
		const hashQuery = rawHash.startsWith("?") ? rawHash.slice(1) : rawHash;
		const hashParams = new URLSearchParams(hashQuery);
		hashParams.delete(boardQueryParam);
		hashParams.delete(titleQueryParam);
		hashParams.delete(workspaceQueryParam);
		hashParams.delete(ownerQueryParam);
		const serializedHashParams = hashParams.toString();
		url.hash = serializedHashParams.length > 0 ? serializedHashParams : "";
	} else {
		const normalizedHashBoardId = normalizeBoardId(rawHash);
		const normalizedBoardIdToClear = normalizeBoardId(boardIdToClear);
		if (clearDirectHashToken && normalizedHashBoardId) {
			url.hash = "";
			return url.toString();
		}
		if (
			normalizedHashBoardId &&
			normalizedBoardIdToClear &&
			normalizedHashBoardId === normalizedBoardIdToClear
		) {
			url.hash = "";
		}
	}

	return url.toString();
}

export function hasBoardShareContextInUrl(
	href: string,
	boardQueryParam = DEFAULT_BOARD_QUERY_PARAM,
	titleQueryParam = DEFAULT_TITLE_QUERY_PARAM,
	workspaceQueryParam = DEFAULT_WORKSPACE_QUERY_PARAM,
	ownerQueryParam = DEFAULT_OWNER_QUERY_PARAM,
	boardIdToClear: string | null = null,
	clearDirectHashToken = false,
): boolean {
	return (
		buildUrlWithoutBoardShareContext(
			href,
			boardQueryParam,
			titleQueryParam,
			workspaceQueryParam,
			ownerQueryParam,
			boardIdToClear,
			clearDirectHashToken,
		) !== href
	);
}

export function createCanvasUrlStateController({
	boardQueryParam = DEFAULT_BOARD_QUERY_PARAM,
	titleQueryParam = DEFAULT_TITLE_QUERY_PARAM,
	onExternalBoardRequest,
}: CreateCanvasUrlStateControllerOptions = {}): CanvasUrlStateController {
	const windowRef = (globalThis as { window?: Window }).window;
	if (!windowRef) {
		return {
			getInitialBoardId: () => null,
			clearBoardShareContext: () => {},
			replaceBoardId: () => {},
			publishPageTitle: () => {},
			dispose: () => {},
		};
	}

	const getInitialBoardId = (): string | null =>
		parseBoardIdFromUrl(windowRef.location.href, boardQueryParam);

	let lastSyncedBoardId = getInitialBoardId();

	const isEmbedded = windowRef.parent !== windowRef;
	const postToParent = (
		kind: UrlSyncMessageKind,
		boardId: string | null,
		pageTitle: string | null = null,
	): void => {
		if (!isEmbedded) {
			return;
		}

		const message: UrlSyncMessage = {
			namespace: URL_SYNC_NAMESPACE,
			kind,
			boardId,
			pageTitle,
		};
		windowRef.parent.postMessage(message, "*");
	};

	const handleMessage = (event: MessageEvent): void => {
		if (event.source !== windowRef.parent) {
			return;
		}

		const message = parseUrlSyncMessage(event.data);
		if (!message || message.namespace !== URL_SYNC_NAMESPACE || message.kind !== "set-board") {
			return;
		}

		const requestedBoardId = normalizeBoardId(message.boardId);
		if (!requestedBoardId || requestedBoardId === lastSyncedBoardId) {
			return;
		}

		onExternalBoardRequest?.(requestedBoardId);
	};

	windowRef.addEventListener("message", handleMessage);
	postToParent("ready", lastSyncedBoardId, normalizePageTitle(windowRef.document.title));
	return {
		getInitialBoardId,
		clearBoardShareContext: () => {
			const nextUrl = buildUrlWithoutBoardShareContext(
				windowRef.location.href,
				boardQueryParam,
				titleQueryParam,
				DEFAULT_WORKSPACE_QUERY_PARAM,
				DEFAULT_OWNER_QUERY_PARAM,
				null,
				true,
			);
			windowRef.history.replaceState(windowRef.history.state, "", nextUrl);
			lastSyncedBoardId = null;
		},
		replaceBoardId: (boardId) => {
			const normalizedBoardId = normalizeBoardId(boardId);
			if (!normalizedBoardId || normalizedBoardId === lastSyncedBoardId) {
				return;
			}

			const nextUrlWithBoard = buildUrlWithBoardId(
				windowRef.location.href,
				normalizedBoardId,
				boardQueryParam,
			);
			const nextUrl = buildUrlWithPageTitle(
				nextUrlWithBoard,
				windowRef.document.title,
				titleQueryParam,
			);
			const canonicalUrl = new URL(nextUrl);
			canonicalUrl.searchParams.delete(DEFAULT_WORKSPACE_QUERY_PARAM);
			canonicalUrl.searchParams.delete(DEFAULT_OWNER_QUERY_PARAM);
			if (canonicalUrl.toString() !== windowRef.location.href) {
				windowRef.history.replaceState(
					windowRef.history.state,
					"",
					canonicalUrl.toString(),
				);
			}
			lastSyncedBoardId = normalizedBoardId;
			postToParent(
				"board-changed",
				normalizedBoardId,
				normalizePageTitle(windowRef.document.title),
			);
		},
		publishPageTitle: (pageTitle) => {
			const normalizedPageTitle = normalizePageTitle(pageTitle);
			if (!normalizedPageTitle) {
				return;
			}

			const nextUrl = buildUrlWithPageTitle(
				windowRef.location.href,
				normalizedPageTitle,
				titleQueryParam,
			);
			const canonicalUrl = new URL(nextUrl);
			canonicalUrl.searchParams.delete(DEFAULT_WORKSPACE_QUERY_PARAM);
			canonicalUrl.searchParams.delete(DEFAULT_OWNER_QUERY_PARAM);
			if (canonicalUrl.toString() !== windowRef.location.href) {
				windowRef.history.replaceState(
					windowRef.history.state,
					"",
					canonicalUrl.toString(),
				);
			}
			postToParent("title-changed", lastSyncedBoardId, normalizedPageTitle);
		},
		dispose: () => {
			windowRef.removeEventListener("message", handleMessage);
		},
	};
}

function parseUrlSyncMessage(value: unknown): UrlSyncMessage | null {
	if (!isRecord(value)) {
		return null;
	}

	const namespace = value.namespace;
	const kind = value.kind;
	if (
		typeof namespace !== "string" ||
		(kind !== "ready" &&
			kind !== "board-changed" &&
			kind !== "set-board" &&
			kind !== "title-changed")
	) {
		return null;
	}

	const boardId = normalizeBoardId(value.boardId);
	const pageTitle = normalizePageTitle(value.pageTitle);
	return {
		namespace,
		kind,
		boardId,
		pageTitle,
	};
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function normalizePageTitle(value: unknown): string | null {
	if (typeof value !== "string") {
		return null;
	}

	const normalized = value
		.replace(/[\u0000-\u001f\u007f]/g, " ")
		.trim();
	if (!normalized) {
		return null;
	}
	if (normalized.length <= MAX_PAGE_TITLE_LENGTH) {
		return normalized;
	}
	return `${normalized.slice(0, MAX_PAGE_TITLE_LENGTH - 1).trimEnd()}…`;
}
