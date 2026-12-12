import { MAX_CANVAS_ZOOM, MIN_CANVAS_ZOOM } from "../document";

const ZOOM_SESSION_KEY = "notes.canvas.zoom.session.v1";
const MAX_ZOOM_ENTRIES = 100;

interface CanvasZoomScope {
	userId: string;
	ownerUserId: string;
	workspaceId: string;
	rootBoardId: string;
	boardId: string;
}

interface ZoomSessionOptions {
	getScope: () => CanvasZoomScope | null;
	storageProvider?: () => Pick<Storage, "getItem" | "setItem">;
	onError?: (error: unknown) => void;
}

export function createCanvasZoomSession({
	getScope,
	storageProvider = () => window.sessionStorage,
	onError = (error) => console.warn("Could not restore or retain canvas zoom for this tab.", error),
}: ZoomSessionOptions) {
	const zooms = new Map<string, number>();
	let storage: Pick<Storage, "getItem" | "setItem"> | null = null;
	let loaded = false;
	let reportedError = false;
	const reportError = (error: unknown): void => {
		if (reportedError) return;
		reportedError = true;
		onError(error);
	};
	const load = (): void => {
		if (loaded) return;
		loaded = true;
		try {
			storage = storageProvider();
			const raw = storage.getItem(ZOOM_SESSION_KEY);
			if (raw === null) return;
			const entries: unknown = JSON.parse(raw);
			if (!Array.isArray(entries) || entries.length > MAX_ZOOM_ENTRIES) {
				throw new Error("Invalid canvas zoom session.");
			}
			for (const entry of entries) {
				if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== "string" ||
					typeof entry[1] !== "number" || !Number.isFinite(entry[1]) ||
					entry[1] < MIN_CANVAS_ZOOM || entry[1] > MAX_CANVAS_ZOOM) {
					throw new Error("Invalid canvas zoom session entry.");
				}
				zooms.set(entry[0], entry[1]);
			}
		} catch (error) {
			zooms.clear();
			reportError(error);
		}
	};
	const scopeKey = (): string | null => {
		const scope = getScope();
		return scope ? JSON.stringify([
			scope.userId, scope.ownerUserId, scope.workspaceId, scope.rootBoardId, scope.boardId,
		]) : null;
	};
	return {
		getZoom: (): number | undefined => {
			const key = scopeKey();
			if (key === null) return undefined;
			load();
			return zooms.get(key);
		},
		rememberZoom: (zoom: number): void => {
			const key = scopeKey();
			if (key === null) return;
			load();
			if (zooms.get(key) === zoom) return;
			zooms.delete(key);
			zooms.set(key, zoom);
			if (zooms.size > MAX_ZOOM_ENTRIES) {
				const oldestKey = zooms.keys().next().value;
				if (oldestKey !== undefined) zooms.delete(oldestKey);
			}
			if (!storage) return;
			try {
				storage.setItem(ZOOM_SESSION_KEY, JSON.stringify([...zooms]));
			} catch (error) {
				storage = null;
				reportError(error);
			}
		},
	};
}
