const DEFAULT_BOARD_QUERY_PARAM = "board";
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
	onExternalBoardRequest?: (boardId: string) => void;
}

interface CanvasUrlStateController {
	getInitialBoardId: () => string | null;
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

export function createCanvasUrlStateController({
	boardQueryParam = DEFAULT_BOARD_QUERY_PARAM,
	onExternalBoardRequest,
}: CreateCanvasUrlStateControllerOptions = {}): CanvasUrlStateController {
	const windowRef = (globalThis as { window?: Window }).window;
	if (!windowRef) {
		return {
			getInitialBoardId: () => null,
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
		replaceBoardId: (boardId) => {
			const normalizedBoardId = normalizeBoardId(boardId);
			if (!normalizedBoardId || normalizedBoardId === lastSyncedBoardId) {
				return;
			}

			const nextUrl = buildUrlWithBoardId(
				windowRef.location.href,
				normalizedBoardId,
				boardQueryParam,
			);
			if (nextUrl !== windowRef.location.href) {
				windowRef.history.replaceState(windowRef.history.state, "", nextUrl);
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

	const normalized = value.trim();
	return normalized.length > 0 ? normalized : null;
}
