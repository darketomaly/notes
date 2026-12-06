const DEFAULT_BOARD_QUERY_PARAM = "board";
const DEFAULT_TITLE_QUERY_PARAM = "title";
const DEFAULT_WORKSPACE_QUERY_PARAM = "workspaceId";
const DEFAULT_OWNER_QUERY_PARAM = "ownerUserId";
const MAX_PAGE_TITLE_LENGTH = 120;
const URL_SYNC_NAMESPACE = "notes-canvas-url-sync.v1";

type UrlSyncMessageKind = "ready" | "board-changed" | "set-board" | "title-changed";

export interface CanvasUrlSyncPersistenceContext {
	workspaceId: string | null;
	ownerUserId: string | null;
}

interface UrlSyncMessage {
	namespace: string;
	kind: UrlSyncMessageKind;
	boardId: string | null;
	pageTitle: string | null;
	workspaceId: string | null;
	ownerUserId: string | null;
}

interface CreateCanvasUrlStateControllerOptions {
	boardQueryParam?: string;
	titleQueryParam?: string;
	workspaceQueryParam?: string;
	ownerQueryParam?: string;
	onExternalBoardRequest?: (boardId: string) => void;
	onExternalPersistenceContextRequest?: (context: CanvasUrlSyncPersistenceContext) => void;
}

interface CanvasUrlStateController {
	getInitialBoardId: () => string | null;
	getInitialPersistenceContext: () => CanvasUrlSyncPersistenceContext;
	replaceBoardId: (boardId: string) => void;
	replacePersistenceContext: (context: CanvasUrlSyncPersistenceContext) => void;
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

export function normalizeWorkspaceId(value: unknown): string | null {
	if (typeof value !== "string") {
		return null;
	}

	const normalized = value.trim();
	return normalized.length > 0 ? normalized : null;
}

export function normalizeOwnerUserId(value: unknown): string | null {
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

export function parsePersistenceContextFromUrl(
	href: string,
	workspaceQueryParam = DEFAULT_WORKSPACE_QUERY_PARAM,
	ownerQueryParam = DEFAULT_OWNER_QUERY_PARAM,
): CanvasUrlSyncPersistenceContext {
	const url = new URL(href);
	return {
		workspaceId: normalizeWorkspaceId(url.searchParams.get(workspaceQueryParam)),
		ownerUserId: normalizeOwnerUserId(url.searchParams.get(ownerQueryParam)),
	};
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

export function buildUrlWithPersistenceContext(
	href: string,
	context: CanvasUrlSyncPersistenceContext,
	workspaceQueryParam = DEFAULT_WORKSPACE_QUERY_PARAM,
	ownerQueryParam = DEFAULT_OWNER_QUERY_PARAM,
): string {
	const normalizedContext = normalizePersistenceContext(context);
	const url = new URL(href);
	if (normalizedContext.workspaceId) {
		url.searchParams.set(workspaceQueryParam, normalizedContext.workspaceId);
	} else {
		url.searchParams.delete(workspaceQueryParam);
	}
	if (normalizedContext.ownerUserId) {
		url.searchParams.set(ownerQueryParam, normalizedContext.ownerUserId);
	} else {
		url.searchParams.delete(ownerQueryParam);
	}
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

export function createCanvasUrlStateController({
	boardQueryParam = DEFAULT_BOARD_QUERY_PARAM,
	titleQueryParam = DEFAULT_TITLE_QUERY_PARAM,
	workspaceQueryParam = DEFAULT_WORKSPACE_QUERY_PARAM,
	ownerQueryParam = DEFAULT_OWNER_QUERY_PARAM,
	onExternalBoardRequest,
	onExternalPersistenceContextRequest,
}: CreateCanvasUrlStateControllerOptions = {}): CanvasUrlStateController {
	const windowRef = (globalThis as { window?: Window }).window;
	if (!windowRef) {
		return {
			getInitialBoardId: () => null,
			getInitialPersistenceContext: () => ({ workspaceId: null, ownerUserId: null }),
			replaceBoardId: () => {},
			replacePersistenceContext: () => {},
			publishPageTitle: () => {},
			dispose: () => {},
		};
	}

	const getInitialBoardId = (): string | null =>
		parseBoardIdFromUrl(windowRef.location.href, boardQueryParam);
	const getInitialPersistenceContext = (): CanvasUrlSyncPersistenceContext =>
		parsePersistenceContextFromUrl(
			windowRef.location.href,
			workspaceQueryParam,
			ownerQueryParam,
		);

	let lastSyncedBoardId = getInitialBoardId();
	let lastSyncedPersistenceContext = getInitialPersistenceContext();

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
			workspaceId: lastSyncedPersistenceContext.workspaceId,
			ownerUserId: lastSyncedPersistenceContext.ownerUserId,
		};
		windowRef.parent.postMessage(message, "*");
	};

	const replacePersistenceContextInternal = (
		context: CanvasUrlSyncPersistenceContext,
		notifyParent: boolean,
	): void => {
		const normalizedContext = normalizePersistenceContext(context);
		if (arePersistenceContextsEqual(lastSyncedPersistenceContext, normalizedContext)) {
			return;
		}

		const nextUrl = buildUrlWithPersistenceContext(
			windowRef.location.href,
			normalizedContext,
			workspaceQueryParam,
			ownerQueryParam,
		);
		if (nextUrl !== windowRef.location.href) {
			windowRef.history.replaceState(windowRef.history.state, "", nextUrl);
		}
		lastSyncedPersistenceContext = normalizedContext;
		if (notifyParent) {
			postToParent(
				"board-changed",
				lastSyncedBoardId,
				normalizePageTitle(windowRef.document.title),
			);
		}
	};

	const handleMessage = (event: MessageEvent): void => {
		if (event.source !== windowRef.parent) {
			return;
		}

		const message = parseUrlSyncMessage(event.data);
		if (!message || message.namespace !== URL_SYNC_NAMESPACE || message.kind !== "set-board") {
			return;
		}

		const requestedContext = normalizePersistenceContext({
			workspaceId: message.workspaceId,
			ownerUserId: message.ownerUserId,
		});
		if (!arePersistenceContextsEqual(lastSyncedPersistenceContext, requestedContext)) {
			replacePersistenceContextInternal(requestedContext, false);
			onExternalPersistenceContextRequest?.(requestedContext);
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
		getInitialPersistenceContext,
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
			const nextUrlWithContext = buildUrlWithPersistenceContext(
				nextUrlWithBoard,
				lastSyncedPersistenceContext,
				workspaceQueryParam,
				ownerQueryParam,
			);
			const nextUrl = buildUrlWithPageTitle(
				nextUrlWithContext,
				windowRef.document.title,
				titleQueryParam,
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
		replacePersistenceContext: (context) => {
			replacePersistenceContextInternal(context, true);
		},
		publishPageTitle: (pageTitle) => {
			const normalizedPageTitle = normalizePageTitle(pageTitle);
			if (!normalizedPageTitle) {
				return;
			}

			const nextUrlWithContext = buildUrlWithPersistenceContext(
				windowRef.location.href,
				lastSyncedPersistenceContext,
				workspaceQueryParam,
				ownerQueryParam,
			);
			const nextUrl = buildUrlWithPageTitle(
				nextUrlWithContext,
				normalizedPageTitle,
				titleQueryParam,
			);
			if (nextUrl !== windowRef.location.href) {
				windowRef.history.replaceState(windowRef.history.state, "", nextUrl);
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
	const workspaceId = normalizeWorkspaceId(value.workspaceId);
	const ownerUserId = normalizeOwnerUserId(value.ownerUserId);
	return {
		namespace,
		kind,
		boardId,
		pageTitle,
		workspaceId,
		ownerUserId,
	};
}

function normalizePersistenceContext(
	context: CanvasUrlSyncPersistenceContext,
): CanvasUrlSyncPersistenceContext {
	return {
		workspaceId: normalizeWorkspaceId(context.workspaceId),
		ownerUserId: normalizeOwnerUserId(context.ownerUserId),
	};
}

function arePersistenceContextsEqual(
	left: CanvasUrlSyncPersistenceContext,
	right: CanvasUrlSyncPersistenceContext,
): boolean {
	return left.workspaceId === right.workspaceId && left.ownerUserId === right.ownerUserId;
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
