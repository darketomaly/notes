import { MAX_CANVAS_ZOOM, MIN_CANVAS_ZOOM } from "../document";
import type { CameraState } from "./camera-controls";

const CAMERA_SESSION_KEY = "notes.canvas.camera.session.v1";
const LEGACY_ZOOM_SESSION_KEY = "notes.canvas.zoom.session.v1";
const MAX_CAMERA_ENTRIES = 100;
const CAMERA_WRITE_INTERVAL_MS = 100;

interface CanvasCameraScope {
	userId: string;
	ownerUserId: string;
	workspaceId: string;
	rootBoardId: string;
	boardId: string;
}

interface CameraPreference {
	x?: number;
	y?: number;
	zoom: number;
}

interface CameraSessionOptions {
	getScope: () => CanvasCameraScope | null;
	storageProvider?: () => Pick<Storage, "getItem" | "setItem">;
	onError?: (error: unknown) => void;
}

function parseCameraPreference(value: unknown): CameraPreference | null {
	const validZoom = (zoom: unknown): zoom is number => typeof zoom === "number" &&
		Number.isFinite(zoom) && zoom >= MIN_CANVAS_ZOOM && zoom <= MAX_CANVAS_ZOOM;
	if (validZoom(value)) return { zoom: value };
	if (typeof value !== "object" || value === null || !("zoom" in value) || !validZoom(value.zoom)) return null;
	const x = "x" in value ? value.x : undefined;
	const y = "y" in value ? value.y : undefined;
	if (x === undefined && y === undefined) return { zoom: value.zoom };
	if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y)) return null;
	return { x, y, zoom: value.zoom };
}

export function createCanvasCameraSession({
	getScope,
	storageProvider = () => window.sessionStorage,
	onError = (error) => console.warn("Could not restore or retain canvas view for this tab.", error),
}: CameraSessionOptions) {
	const cameras = new Map<string, CameraPreference>();
	let storage: Pick<Storage, "getItem" | "setItem"> | null = null;
	let loaded = false;
	let reportedError = false;
	let timer: ReturnType<typeof setTimeout> | null = null;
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
			const raw = storage.getItem(CAMERA_SESSION_KEY) ?? storage.getItem(LEGACY_ZOOM_SESSION_KEY);
			if (raw === null) return;
			const entries: unknown = JSON.parse(raw);
			if (!Array.isArray(entries) || entries.length > MAX_CAMERA_ENTRIES) {
				throw new Error("Invalid canvas camera session.");
			}
			for (const entry of entries) {
				if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== "string") {
					throw new Error("Invalid canvas camera session entry.");
				}
				const camera = parseCameraPreference(entry[1]);
				if (!camera) throw new Error("Invalid canvas camera session entry.");
				cameras.set(entry[0], camera);
			}
		} catch (error) {
			cameras.clear();
			reportError(error);
		}
	};
	const scopeKey = (): string | null => {
		const scope = getScope();
		return scope ? JSON.stringify([
			scope.userId, scope.ownerUserId, scope.workspaceId, scope.rootBoardId, scope.boardId,
		]) : null;
	};
	const flush = (): void => {
		if (timer === null) return;
		clearTimeout(timer);
		timer = null;
		if (!storage) return;
		try {
			storage.setItem(CAMERA_SESSION_KEY, JSON.stringify([...cameras]));
		} catch (error) {
			storage = null;
			reportError(error);
		}
	};
	return {
		getCamera: (): CameraPreference | undefined => {
			const key = scopeKey();
			if (key === null) return undefined;
			load();
			const camera = cameras.get(key);
			return camera ? { ...camera } : undefined;
		},
		rememberCamera: (camera: CameraState): void => {
			const key = scopeKey();
			if (key === null) return;
			load();
			const previous = cameras.get(key);
			if (previous?.x === camera.x && previous.y === camera.y && previous.zoom === camera.zoom) return;
			cameras.delete(key);
			cameras.set(key, { ...camera });
			if (cameras.size > MAX_CAMERA_ENTRIES) {
				const oldestKey = cameras.keys().next().value;
				if (oldestKey !== undefined) cameras.delete(oldestKey);
			}
			if (storage && timer === null) {
				timer = setTimeout(flush, CAMERA_WRITE_INTERVAL_MS);
			}
		},
		flush,
	};
}
