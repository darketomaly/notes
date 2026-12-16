import { CanvasCloudAuthError } from "../cloud-persistence";
import {
	CanvasCloudRetryExhaustedError, requestCanvasCloudJson,
	type CanvasFetch, type CanvasCloudRequestPhase,
} from "../cloud-requests";
import { isCanvasDevelopmentEnvironment } from "../development-origin";
import {
	BOARD_LIST_LIMIT, BOARD_QUERY_MAX_LENGTH, boardIdentity, parseAccessibleBoardsPage,
	type AccessibleBoard, type AccessibleBoardsPage,
} from "./contracts";

interface BoardListRequest {
	userId: string;
	query: string;
	cursor?: string | null;
	signal: AbortSignal;
	onProgress?: (phase: CanvasCloudRequestPhase) => void;
}

export function createAccessibleBoardsClient({
	fetchImpl = globalThis.fetch.bind(globalThis),
	development = isCanvasDevelopmentEnvironment(),
	getDevelopmentBoards,
}: {
	fetchImpl?: CanvasFetch;
	development?: boolean;
	getDevelopmentBoards?: () => AccessibleBoard[];
} = {}) {
	let currentUserId: string | null = null;
	let retryNotBefore = 0;
	return {
		list: async ({ userId, query, cursor, signal, onProgress }: BoardListRequest): Promise<AccessibleBoardsPage> => {
			signal.throwIfAborted();
			const normalizedQuery = query.trim();
			if (normalizedQuery.length > BOARD_QUERY_MAX_LENGTH || /[\u0000-\u001f\u007f-\u009f]/.test(query)) {
				throw new Error(`Search must be at most ${BOARD_QUERY_MAX_LENGTH} characters without control characters.`);
			}
			if (development) {
				if (!getDevelopmentBoards) throw new Error("Development board discovery requires live board metadata.");
				const offset = cursor ? Number(atob(cursor)) : 0;
				if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("The development board-list cursor is invalid.");
				const boards = getDevelopmentBoards().filter(board => board.ownerUserId === userId &&
					board.boardTitle.toLowerCase().includes(normalizedQuery.toLowerCase()))
					.sort((left, right) => boardIdentity(left).localeCompare(boardIdentity(right)));
				return {
					boards: boards.slice(offset, offset + BOARD_LIST_LIMIT),
					nextCursor: boards.length > offset + BOARD_LIST_LIMIT ? btoa(String(offset + BOARD_LIST_LIMIT)) : null,
				};
			}
			if (currentUserId !== userId) { currentUserId = userId; retryNotBefore = 0; }
			const url = new URL("https://api.darketomaly.com/v1/notes/boards");
			url.searchParams.set("limit", String(BOARD_LIST_LIMIT));
			if (normalizedQuery) url.searchParams.set("query", normalizedQuery);
			if (cursor) url.searchParams.set("cursor", cursor);
			const { response, payload } = await requestCanvasCloudJson(fetchImpl, url.href, {
				method: "GET", credentials: "include", cache: "no-store",
			}, signal, retryNotBefore, onProgress).catch((error: unknown) => {
				if (currentUserId === userId && error instanceof CanvasCloudRetryExhaustedError) retryNotBefore = error.retryNotBefore;
				throw error;
			});
			if (currentUserId === userId) retryNotBefore = 0;
			if (response.status === 401) throw new CanvasCloudAuthError("Please log in to browse boards.");
			if (!response.ok) throw new Error("Could not load the board list.");
			const page = parseAccessibleBoardsPage(payload, userId, BOARD_LIST_LIMIT);
			if (!page || (cursor && page.nextCursor === cursor)) throw new Error("The board list returned an invalid response.");
			return page;
		},
	};
}
