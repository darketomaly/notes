import { CanvasCloudAuthError } from "./cloud-persistence";
import { positionCanvasOverlay } from "./overlay-position";
import { BOARD_QUERY_MAX_LENGTH, boardIdentity, type AccessibleBoard, type AccessibleBoardsPage } from "./boards/contracts";
import type { CanvasCloudRequestPhase } from "./cloud-requests";
import type { BoardNavigationTarget } from "./board-navigation";
import { buildBoardDirectory, type BoardDirectoryEntry } from "./boards/hierarchy";

const SEARCH_DEBOUNCE_MS = 250;
const ACTIVATION_CHAIN_MAX_MS = 800;
const ACTIVATION_CHAIN_SLOP = 8;

export function createBoardPickerControls({
	canvas, getUserId, canOpen, getLiveBoards, listBoards, onOpen, onNavigate, onAuthError,
}: {
	canvas: HTMLElement;
	getUserId: () => string | null;
	canOpen: () => boolean;
	getLiveBoards: () => AccessibleBoard[];
	listBoards: (request: {
		userId: string; query: string; cursor?: string | null; signal: AbortSignal;
		onProgress?: (phase: CanvasCloudRequestPhase) => void;
	}) => Promise<AccessibleBoardsPage>;
	onOpen: () => void;
	onNavigate: (board: BoardNavigationTarget) => Promise<void>;
	onAuthError: () => void;
}) {
	const button = canvas.querySelector<HTMLButtonElement>("#board-picker-button");
	const panel = canvas.querySelector<HTMLElement>("#share-board-picker");
	const input = panel?.querySelector<HTMLInputElement>("[data-board-picker-search]");
	const list = panel?.querySelector<HTMLElement>("[data-board-picker-list]");
	const status = panel?.querySelector<HTMLElement>("[data-board-picker-status]");
	const retry = panel?.querySelector<HTMLButtonElement>("[data-board-picker-retry]");
	const more = panel?.querySelector<HTMLButtonElement>("[data-board-picker-more]");
	const closeButton = panel?.querySelector<HTMLButtonElement>("[data-board-picker-close]");
	if (!button || !panel || !input || !list || !status || !retry || !more || !closeButton) {
		throw new Error("Board picker controls are missing.");
	}
	const events = new AbortController();
	let userId: string | null = null;
	let generation = 0;
	let request: AbortController | null = null;
	let timer: ReturnType<typeof setTimeout> | null = null;
	const rows = new Map<string, AccessibleBoard>();
	const ownerLogins = new Map<string, string | null>();
	let renderedRows = new Map<string, BoardDirectoryEntry>();
	let liveBoards: AccessibleBoard[] = [];
	let nextCursor: string | null = null;
	let lastCursor: string | null = null;
	let loading = false;
	let navigating = false;
	let query = "";
	let lastRowActivation: { x: number; y: number; at: number } | null = null;
	const stopRequest = (): void => {
		request?.abort();
		request = null;
		if (timer !== null) clearTimeout(timer);
		timer = null;
	};
	const close = (restoreFocus = false): void => {
		if (panel.hidden) return;
		generation += 1;
		stopRequest();
		userId = null;
		rows.clear();
		ownerLogins.clear();
		renderedRows.clear();
		liveBoards = [];
		if (document.activeElement instanceof HTMLElement && panel.contains(document.activeElement)) document.activeElement.blur();
		list.replaceChildren();
		panel.hidden = true;
		input.value = "";
		input.disabled = false;
		status.textContent = "";
		loading = false;
		navigating = false;
		query = "";
		nextCursor = null;
		lastCursor = null;
		retry.hidden = true;
		more.hidden = true;
		panel.setAttribute("aria-busy", "false");
		button.setAttribute("aria-expanded", "false");
		if (restoreFocus && !button.hidden && !button.disabled) button.focus({ preventScroll: true });
	};
	const current = (version: number): boolean => version === generation && !panel.hidden &&
		userId !== null && userId === getUserId();
	const place = (): void => {
		const rect = canvas.getBoundingClientRect();
		const anchor = button.getBoundingClientRect();
		positionCanvasOverlay(canvas, panel, { x: anchor.right - rect.left - panel.offsetWidth, y: anchor.bottom - rect.top + 6 });
	};
	const message = (text: string, error = false): void => {
		status.textContent = text;
		status.dataset.tone = error ? "error" : "normal";
	};
	const select = async (board: BoardDirectoryEntry): Promise<void> => {
		if (!current(generation) || navigating) return;
		stopRequest();
		const version = ++generation;
		loading = false;
		navigating = true;
		message(`Opening ${board.boardTitle}...`);
		refreshControls();
		try {
			await onNavigate(board);
			if (current(version)) close();
		} catch (error) {
			console.error("Could not open the selected board.", error);
			if (current(version)) {
				navigating = false;
				message(error instanceof Error ? error.message : "Could not open this board. Please try again.", true);
				refreshControls();
			}
		}
	};
	const refreshControls = (): void => {
		input.disabled = navigating;
		more.hidden = nextCursor === null;
		more.disabled = loading || navigating;
		retry.disabled = loading || navigating;
		panel.setAttribute("aria-busy", String(loading || navigating));
		for (const control of list.querySelectorAll<HTMLButtonElement>("button")) control.disabled = navigating;
	};
	const render = (): number => {
		const directory = buildBoardDirectory(rows.values(), liveBoards, query);
		list.replaceChildren();
		renderedRows = new Map(directory.rows.map(row => [boardIdentity(row.board), row.board]));
		const groups = new Map<string, typeof directory.rows>();
		for (const row of directory.rows) {
			const group = groups.get(row.board.ownerUserId);
			if (group) group.push(row);
			else groups.set(row.board.ownerUserId, [row]);
		}
		const owners = Array.from(groups).sort(([left], [right]) =>
			Number(right === userId) - Number(left === userId) || left.localeCompare(right));
		for (const [ownerId, group] of owners) {
			const own = ownerId === userId;
			const ownerLabel = ownerLogins.get(ownerId) ?? `GitHub user ${ownerId}`;
			const heading = document.createElement("h3");
			heading.textContent = own ? "Your boards" : `${ownerLabel}'s boards`;
			list.append(heading);
			const members = document.createElement("ul");
			for (const { board, depth, context } of group) {
				const item = document.createElement("li");
				item.style.setProperty("--board-depth", String(depth));
				const control = document.createElement("button");
				control.type = "button";
				control.className = "canvas-action-button";
				control.dataset.boardId = board.boardId;
				control.dataset.ownerUserId = board.ownerUserId;
				control.dataset.workspaceId = board.workspaceId;
				control.dataset.boardKey = boardIdentity(board);
				control.dataset.boardDepth = String(depth);
				if (context) control.dataset.boardContext = "true";
				const title = document.createElement("span");
				title.className = "board-picker-name";
				title.textContent = board.boardTitle;
				let description = own ? "Your board" :
					`${board.effectiveRole === "editor" ? "Editor" : board.effectiveRole === "viewer" ? "Viewer" : "Shared board"} - ${ownerLabel}`;
				if (board.workspaceId !== "default") description += ` - ${board.workspaceId}`;
				control.setAttribute("aria-label", `${board.boardTitle}, ${description}, level ${depth + 1}`);
				control.append(title);
				item.append(control);
				members.append(item);
			}
			list.append(members);
		}
		refreshControls();
		return query.trim() ? directory.matchCount : directory.rows.length;
	};
	const fetchPage = async (cursor: string | null): Promise<void> => {
		stopRequest();
		const version = ++generation;
		const account = userId;
		if (!account) return;
		const controller = new AbortController();
		request = controller;
		lastCursor = cursor;
		loading = true;
		retry.hidden = true;
		message("Loading boards...");
		if (cursor === null && list.childElementCount === 0 && liveBoards.length) render();
		else refreshControls();
		try {
			const page = await listBoards({
				userId: account, query, cursor, signal: controller.signal,
				onProgress: phase => { if (current(version)) message(phase === "retrying" ? "Retrying board list..." : "Loading boards..."); },
			});
			if (!current(version) || controller.signal.aborted) return;
			for (const board of page.boards) {
				rows.set(boardIdentity(board), board);
				if (board.ownerLogin !== undefined) ownerLogins.set(board.ownerUserId, board.ownerLogin);
			}
			nextCursor = page.nextCursor;
			loading = false;
			liveBoards = getLiveBoards();
			const count = render();
			message(count ? "" : query.trim() ? "No boards match this search." : "No accessible boards yet.");
			place();
		} catch (error) {
			if (controller.signal.aborted || !current(version)) return;
			console.error("Could not load accessible boards.", error);
			loading = false;
			if (error instanceof CanvasCloudAuthError) {
				close();
				onAuthError();
				return;
			}
			retry.hidden = false;
			message("Could not load boards. Please retry.", true);
			render();
			place();
		} finally {
			if (request === controller) request = null;
		}
	};
	const startSearch = (): void => {
		stopRequest();
		generation += 1;
		query = input.value;
		rows.clear();
		ownerLogins.clear();
		nextCursor = null;
		retry.hidden = true;
		loading = true;
		list.replaceChildren();
		renderedRows.clear();
		refreshControls();
		message("Loading boards...");
		timer = setTimeout(() => { timer = null; void fetchPage(null); }, SEARCH_DEBOUNCE_MS);
	};
	const sync = (): void => {
		const account = getUserId();
		button.hidden = account === null;
		button.disabled = !canOpen();
		if (userId !== null && userId !== account) close();
	};
	button.addEventListener("pointerdown", event => { event.preventDefault(); event.stopPropagation(); }, { signal: events.signal });
	button.addEventListener("click", () => {
		if (!panel.hidden) { close(true); return; }
		const account = getUserId();
		if (!account || !canOpen()) return;
		onOpen();
		userId = account;
		query = "";
		panel.hidden = false;
		button.setAttribute("aria-expanded", "true");
		input.maxLength = BOARD_QUERY_MAX_LENGTH;
		input.focus({ preventScroll: true });
		liveBoards = getLiveBoards();
		render();
		place();
		void fetchPage(null);
	}, { signal: events.signal });
	input.addEventListener("input", startSearch, { signal: events.signal });
	retry.addEventListener("click", () => { void fetchPage(lastCursor); }, { signal: events.signal });
	list.addEventListener("click", event => {
		const control = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button[data-board-key]") : null;
		const board = control?.dataset.boardKey ? renderedRows.get(control.dataset.boardKey) : undefined;
		if (board) {
			lastRowActivation = event.detail > 0 ? { x: event.clientX, y: event.clientY, at: event.timeStamp } : null;
			void select(board);
		}
	}, { signal: events.signal });
	for (const name of ["mousedown", "click", "dblclick"] as const) {
		canvas.addEventListener(name, event => {
			if (name === "mousedown" && event.detail === 1) lastRowActivation = null;
			const activation = lastRowActivation;
			if (!panel.hidden || !activation || event.detail < 2 ||
				event.timeStamp - activation.at > ACTIVATION_CHAIN_MAX_MS ||
				Math.hypot(event.clientX - activation.x, event.clientY - activation.y) > ACTIVATION_CHAIN_SLOP) return;
			// A second click must not hit the newly revealed board after its row disappears.
			event.preventDefault();
			event.stopImmediatePropagation();
		}, { capture: true, signal: events.signal });
	}
	more.addEventListener("click", () => { if (nextCursor) void fetchPage(nextCursor); }, { signal: events.signal });
	closeButton.addEventListener("click", () => close(true), { signal: events.signal });
	for (const name of ["pointerdown", "mousedown", "click", "dblclick", "contextmenu", "wheel"]) {
		panel.addEventListener(name, event => event.stopPropagation(), { signal: events.signal });
	}
	panel.addEventListener("keydown", event => {
		event.stopPropagation();
		if (event.key === "Escape" && !event.isComposing) { event.preventDefault(); close(true); }
	}, { signal: events.signal });
	document.addEventListener("pointerdown", event => {
		if (!panel.hidden && event.target instanceof Node && !panel.contains(event.target) && !button.contains(event.target)) close();
	}, { capture: true, signal: events.signal });
	window.addEventListener("blur", () => close(), { signal: events.signal });
	window.addEventListener("pagehide", () => close(), { signal: events.signal });
	document.addEventListener("visibilitychange", () => { if (document.visibilityState !== "visible") close(); }, { signal: events.signal });
	sync();
	return { close, sync, dispose: (): void => { close(); events.abort(); } };
}
