import { type Board, type CanvasItem, type Connection } from "./model";
import { isAssetId } from "./assets/contracts";

export const CANVAS_DOCUMENT_VERSION = 3 as const;
export const LEGACY_CANVAS_DOCUMENT_VERSION = 0 as const;
export const MIN_CANVAS_ZOOM = 0.25;
export const MAX_CANVAS_ZOOM = 4;
export const DEFAULT_CANVAS_DOCUMENT_UPDATED_AT = "1970-01-01T00:00:00.000Z";

export interface CanvasDocumentCamera {
	x: number;
	y: number;
	zoom: number;
}

export type CanvasDocumentAclRole = "viewer" | "editor";

export interface CanvasDocumentAclEntry {
	userId: string;
	role: CanvasDocumentAclRole;
}

export interface CanvasDocumentAcl {
	sharedWith: CanvasDocumentAclEntry[];
}

export interface CanvasDocumentMetadata {
	ownerId: string | null;
	workspaceId: string | null;
	updatedAt: string;
	acl?: CanvasDocumentAcl;
}

export interface CanvasDocument {
	version: typeof CANVAS_DOCUMENT_VERSION;
	rootBoard: Board;
	boardPathIds: string[];
	selectedItemIds: string[];
	camera?: CanvasDocumentCamera;
	metadata: CanvasDocumentMetadata;
}

export interface CreateCanvasDocumentSnapshotOptions {
	rootBoard: Board;
	boardPathIds: Iterable<string>;
	selectedItemIds?: Iterable<string>;
	camera?: CanvasDocumentCamera;
	metadata?: CanvasDocumentMetadata;
}

type CanvasDocumentRecord = Record<string, unknown>;

export interface CanvasDocumentMigrationStep {
	fromVersion: number;
	toVersion: number;
	migrate: (document: CanvasDocumentRecord) => CanvasDocumentRecord | null;
}

export const CANVAS_DOCUMENT_MIGRATIONS: ReadonlyArray<CanvasDocumentMigrationStep> = [
	{
		fromVersion: LEGACY_CANVAS_DOCUMENT_VERSION,
		toVersion: 1,
		migrate: migrateLegacyDocumentToV1,
	},
	{
		fromVersion: 1,
		toVersion: 2,
		migrate: document => ({ ...document, version: 2 }),
	},
	{
		fromVersion: 2,
		toVersion: CANVAS_DOCUMENT_VERSION,
		migrate: document => ({ ...document, version: CANVAS_DOCUMENT_VERSION }),
	},
];

export function createCanvasDocumentSnapshot({
	rootBoard,
	boardPathIds,
	selectedItemIds,
	camera,
	metadata,
}: CreateCanvasDocumentSnapshotOptions): CanvasDocument {
	return normalizeCanvasDocument({
		version: CANVAS_DOCUMENT_VERSION,
		rootBoard,
		boardPathIds: Array.from(boardPathIds),
		selectedItemIds: selectedItemIds ? Array.from(selectedItemIds) : [],
		camera,
		metadata: metadata ?? createDefaultCanvasDocumentMetadata(),
	});
}

export function normalizeCanvasDocument(document: CanvasDocument): CanvasDocument {
	const rootBoard = normalizeBoardTree(document.rootBoard);
	const boardPathIds = normalizeBoardPathIds(rootBoard, document.boardPathIds);
	const normalized: CanvasDocument = {
		version: CANVAS_DOCUMENT_VERSION,
		rootBoard,
		boardPathIds,
		selectedItemIds: normalizeSelectedItemIds({
			rootBoard,
			boardPathIds,
			selectedItemIds: document.selectedItemIds,
		}),
		metadata: normalizeCanvasDocumentMetadata(document.metadata),
	};
	const normalizedCamera = document.camera
		? normalizeCamera(document.camera)
		: undefined;
	if (normalizedCamera) {
		normalized.camera = normalizedCamera;
	}
	return normalized;
}

export function createDefaultCanvasDocumentMetadata(): CanvasDocumentMetadata {
	return {
		ownerId: null,
		workspaceId: null,
		updatedAt: DEFAULT_CANVAS_DOCUMENT_UPDATED_AT,
	};
}

export function normalizeCanvasDocumentMetadata(
	metadata: CanvasDocumentMetadata | undefined,
): CanvasDocumentMetadata {
	const normalized: CanvasDocumentMetadata = {
		ownerId: normalizeNullableId(metadata?.ownerId),
		workspaceId: normalizeNullableId(metadata?.workspaceId),
		updatedAt: normalizeTimestamp(metadata?.updatedAt),
	};
	const normalizedAcl = normalizeCanvasDocumentAcl(metadata?.acl);
	if (normalizedAcl) {
		normalized.acl = normalizedAcl;
	}
	return normalized;
}

export function serializeCanvasDocument(document: CanvasDocument): string {
	return JSON.stringify(normalizeCanvasDocument(document));
}

export function parseCanvasDocument(serializedDocument: string): CanvasDocument | null {
	try {
		return parseCanvasDocumentValue(JSON.parse(serializedDocument));
	} catch {
		return null;
	}
}

export function parseCanvasDocumentValue(value: unknown): CanvasDocument | null {
	if (!isRecord(value)) {
		return null;
	}

	const migratedValue = migrateCanvasDocumentValue(value);
	if (!migratedValue) {
		return null;
	}

	if (hasInvalidAssetReferences(migratedValue.rootBoard)) return null;
	const rootBoard = parseBoard(migratedValue.rootBoard, new Set<string>());
	if (!rootBoard) {
		return null;
	}
	const boardPathIds = parseStringArray(migratedValue.boardPathIds);
	if (!boardPathIds) {
		return null;
	}
	const selectedItemIds = parseStringArray(migratedValue.selectedItemIds) ?? [];
	const camera = parseCamera(migratedValue.camera);
	const metadata = parseDocumentMetadata(migratedValue.metadata);

	return normalizeCanvasDocument({
		version: CANVAS_DOCUMENT_VERSION,
		rootBoard,
		boardPathIds,
		selectedItemIds,
		camera: camera ?? undefined,
		metadata,
	});
}

export function migrateCanvasDocumentValue(value: CanvasDocumentRecord): CanvasDocumentRecord | null {
	let workingDocument = value;
	let version = parseDocumentVersion(workingDocument.version);
	if (version === null) {
		return null;
	}

	while (version < CANVAS_DOCUMENT_VERSION) {
		const migration = CANVAS_DOCUMENT_MIGRATIONS.find(
			(candidate) => candidate.fromVersion === version,
		);
		if (!migration) {
			return null;
		}

		const migrated = migration.migrate(workingDocument);
		if (!migrated) {
			return null;
		}
		const migratedVersion = parseDocumentVersion(migrated.version);
		if (migratedVersion !== migration.toVersion) {
			return null;
		}

		workingDocument = migrated;
		version = migratedVersion;
	}

	return version === CANVAS_DOCUMENT_VERSION ? workingDocument : null;
}

export function cloneBoardTree(board: Board): Board {
	return {
		id: board.id,
		title: board.title,
		items: board.items.map(cloneItemTree),
		connections: board.connections.map((connection) => ({ ...connection })),
	};
}

export function normalizeBoardPathIds(rootBoard: Board, boardPathIds: Iterable<string>): string[] {
	const normalizedPathIds = [rootBoard.id];
	let currentBoard = rootBoard;

	for (const boardId of boardPathIds) {
		if (boardId === currentBoard.id) {
			continue;
		}
		const childGroup = currentBoard.items.find(
			(candidate): candidate is Extract<CanvasItem, { type: "group" }> =>
				candidate.type === "group" && candidate.board.id === boardId,
		);
		if (!childGroup) {
			break;
		}
		currentBoard = childGroup.board;
		normalizedPathIds.push(currentBoard.id);
	}

	return normalizedPathIds;
}

interface NormalizeSelectedItemIdsOptions {
	rootBoard: Board;
	boardPathIds: string[];
	selectedItemIds: Iterable<string>;
}

function normalizeSelectedItemIds({
	rootBoard,
	boardPathIds,
	selectedItemIds,
}: NormalizeSelectedItemIdsOptions): string[] {
	const resolvedBoardPath = resolveBoardPathByIds(rootBoard, boardPathIds);
	const currentBoard = resolvedBoardPath[resolvedBoardPath.length - 1];
	const currentItemIds = new Set(currentBoard.items.map((item) => item.id));
	const normalized = new Set<string>();

	for (const itemId of selectedItemIds) {
		if (!currentItemIds.has(itemId)) {
			continue;
		}
		normalized.add(itemId);
	}

	return Array.from(normalized).sort();
}

function normalizeBoardTree(rootBoard: Board): Board {
	return normalizeBoardRecursive(rootBoard, new Set<string>());
}

function normalizeBoardRecursive(board: Board, activeBoardIds: Set<string>): Board {
	if (activeBoardIds.has(board.id)) {
		return { ...board, items: [], connections: [] };
	}
	activeBoardIds.add(board.id);

	const normalizedItems: CanvasItem[] = [];
	const seenItemIds = new Set<string>();
	const organizerIds = new Set<string>();
	for (const item of board.items) {
		if (seenItemIds.has(item.id)) {
			continue;
		}
		seenItemIds.add(item.id);

		if (item.type === "organizer") {
			organizerIds.add(item.id);
		}
		if (item.type === "group") {
			const normalizedBoard = normalizeBoardRecursive(item.board, activeBoardIds);
			normalizedItems.push({ ...item, board: normalizedBoard });
			continue;
		}
		normalizedItems.push({ ...item });
	}

	for (const item of normalizedItems) {
		if (!isContainableItem(item) || !item.parentOrganizerId) {
			continue;
		}
		if (!organizerIds.has(item.parentOrganizerId)) {
			delete item.parentOrganizerId;
		}
	}

	const normalizedConnections = normalizeConnections(board.connections, seenItemIds);

	activeBoardIds.delete(board.id);
	return {
		id: board.id,
		title: board.title,
		items: normalizedItems,
		connections: normalizedConnections,
	};
}

function normalizeConnections(
	connections: Connection[],
	presentItemIds: Set<string>,
): Connection[] {
	const normalizedConnections: Connection[] = [];
	const seenConnectionIds = new Set<string>();

	for (const connection of connections) {
		if (seenConnectionIds.has(connection.id)) {
			continue;
		}
		seenConnectionIds.add(connection.id);
		if (
			!presentItemIds.has(connection.fromItemId) ||
			!presentItemIds.has(connection.toItemId)
		) {
			continue;
		}
		normalizedConnections.push({ ...connection });
	}

	return normalizedConnections;
}

function cloneItemTree(item: CanvasItem): CanvasItem {
	if (item.type === "group") {
		return {
			...item,
			board: cloneBoardTree(item.board),
		};
	}
	return { ...item };
}

function resolveBoardPathByIds(rootBoard: Board, boardPathIds: string[]): Board[] {
	const path: Board[] = [rootBoard];
	const pathIds = boardPathIds[0] === rootBoard.id ? boardPathIds.slice(1) : boardPathIds;
	let currentBoard = rootBoard;

	for (const boardId of pathIds) {
		const childGroup = currentBoard.items.find(
			(candidate): candidate is Extract<CanvasItem, { type: "group" }> =>
				candidate.type === "group" && candidate.board.id === boardId,
		);
		if (!childGroup) {
			break;
		}
		currentBoard = childGroup.board;
		path.push(currentBoard);
	}

	return path;
}

function normalizeCamera(camera: CanvasDocumentCamera): CanvasDocumentCamera {
	return {
		x: Number.isFinite(camera.x) ? camera.x : 0,
		y: Number.isFinite(camera.y) ? camera.y : 0,
		zoom: normalizeZoom(camera.zoom),
	};
}

function normalizeZoom(zoom: number): number {
	if (!Number.isFinite(zoom)) {
		return 1;
	}
	return Math.min(Math.max(zoom, MIN_CANVAS_ZOOM), MAX_CANVAS_ZOOM);
}

function migrateLegacyDocumentToV1(document: CanvasDocumentRecord): CanvasDocumentRecord {
	const migrated: CanvasDocumentRecord = {
		...document,
		version: 1,
	};
	if (!("metadata" in migrated) || !isRecord(migrated.metadata)) {
		migrated.metadata = createDefaultCanvasDocumentMetadata();
	}
	return migrated;
}

function parseDocumentVersion(value: unknown): number | null {
	if (value === undefined) {
		return LEGACY_CANVAS_DOCUMENT_VERSION;
	}
	if (typeof value !== "number" || !Number.isInteger(value)) {
		return null;
	}
	if (value < LEGACY_CANVAS_DOCUMENT_VERSION) {
		return null;
	}
	return value;
}

function parseBoard(value: unknown, activeBoardIds: Set<string>): Board | null {
	if (!isRecord(value)) {
		return null;
	}

	const id = parseString(value.id);
	if (!id || activeBoardIds.has(id)) {
		return null;
	}
	activeBoardIds.add(id);

	const rawItems = Array.isArray(value.items) ? value.items : [];
	const rawConnections = Array.isArray(value.connections) ? value.connections : [];

	const items: CanvasItem[] = [];
	for (const candidate of rawItems) {
		const item = parseCanvasItem(candidate, activeBoardIds);
		if (!item) {
			continue;
		}
		items.push(item);
	}

	const connections: Connection[] = [];
	for (const candidate of rawConnections) {
		const connection = parseConnection(candidate);
		if (!connection) {
			continue;
		}
		connections.push(connection);
	}

	activeBoardIds.delete(id);
	return {
		id,
		title: parseString(value.title) ?? "",
		items,
		connections,
	};
}

function parseCanvasItem(value: unknown, activeBoardIds: Set<string>): CanvasItem | null {
	if (!isRecord(value)) {
		return null;
	}

	const type = value.type;
	const id = parseString(value.id);
	if (!id || typeof type !== "string") {
		return null;
	}

	const base = {
		id,
		x: parseNumber(value.x, 0),
		y: parseNumber(value.y, 0),
	};

	if (type === "note") {
		return {
			...base,
			type: "note",
			title: parseString(value.title)?.trim() || undefined,
			htmlContent: parseString(value.htmlContent) ?? "",
			typingBold: Boolean(value.typingBold),
			width: parseOptionalNumber(value.width),
			height: parseOptionalNullableNumber(value.height),
			minHeight: parseOptionalNumber(value.minHeight),
			parentOrganizerId: parseString(value.parentOrganizerId) ?? undefined,
		};
	}

	if (type === "group") {
		const board = parseBoard(value.board, activeBoardIds);
		if (!board) {
			return null;
		}
		return {
			...base,
			type: "group",
			title: parseString(value.title) ?? "",
			board,
			backgroundImageUrl: parseString(value.backgroundImageUrl) ?? undefined,
			backgroundAssetId: isAssetId(value.backgroundAssetId) ? value.backgroundAssetId.toLowerCase() : undefined,
			width: parseOptionalNumber(value.width),
			parentOrganizerId: parseString(value.parentOrganizerId) ?? undefined,
		};
	}

	if (type === "image") {
		return {
			...base,
			type: "image",
			title: parseString(value.title)?.trim() || undefined,
			src: parseString(value.src) ?? (isAssetId(value.assetId) ? undefined : ""),
			assetId: isAssetId(value.assetId) ? value.assetId.toLowerCase() : undefined,
			width: parseNumber(value.width, 220),
			height: parseNumber(value.height, 140),
			parentOrganizerId: parseString(value.parentOrganizerId) ?? undefined,
		};
	}

	if (type === "organizer") {
		return {
			...base,
			type: "organizer",
			title: parseString(value.title) ?? "",
			width: parseNumber(value.width, 360),
			height: parseNumber(value.height, 220),
			minWidth: parseOptionalNumber(value.minWidth),
			minHeight: parseOptionalNumber(value.minHeight),
		};
	}

	return null;
}

function hasInvalidAssetReferences(value: unknown, seen = new Set<unknown>()): boolean {
	if (!isRecord(value) || seen.has(value)) return false;
	seen.add(value);
	if (!Array.isArray(value.items)) return false;
	return value.items.some(item => {
		if (!isRecord(item)) return false;
		const reference = item.type === "image" ? item.assetId : item.type === "group" ? item.backgroundAssetId : null;
		return (reference !== null && reference !== undefined && !isAssetId(reference)) ||
			(item.type === "group" && hasInvalidAssetReferences(item.board, seen));
	});
}

function parseConnection(value: unknown): Connection | null {
	if (!isRecord(value)) {
		return null;
	}

	const id = parseString(value.id);
	const fromItemId = parseString(value.fromItemId);
	const toItemId = parseString(value.toItemId);
	if (!id || !fromItemId || !toItemId) {
		return null;
	}

	return {
		id,
		fromItemId,
		toItemId,
	};
}

function parseCamera(value: unknown): CanvasDocumentCamera | null {
	if (!value) {
		return null;
	}
	if (!isRecord(value)) {
		return null;
	}

	return normalizeCamera({
		x: parseNumber(value.x, 0),
		y: parseNumber(value.y, 0),
		zoom: parseNumber(value.zoom, 1),
	});
}

function parseDocumentMetadata(value: unknown): CanvasDocumentMetadata {
	if (!isRecord(value)) {
		return createDefaultCanvasDocumentMetadata();
	}

	return normalizeCanvasDocumentMetadata({
		ownerId: parseNullableString(value.ownerId),
		workspaceId: parseNullableString(value.workspaceId),
		updatedAt:
			parseString(value.updatedAt) ?? DEFAULT_CANVAS_DOCUMENT_UPDATED_AT,
		acl: parseDocumentAcl(value.acl),
	});
}

function parseDocumentAcl(value: unknown): CanvasDocumentAcl | undefined {
	if (!isRecord(value)) {
		return undefined;
	}
	const rawSharedWith = Array.isArray(value.sharedWith) ? value.sharedWith : [];
	const sharedWith: CanvasDocumentAclEntry[] = [];
	for (const candidate of rawSharedWith) {
		if (!isRecord(candidate)) {
			continue;
		}
		const userId = parseNonEmptyString(candidate.userId);
		const role = parseAclRole(candidate.role);
		if (!userId || !role) {
			continue;
		}
		sharedWith.push({ userId, role });
	}
	if (sharedWith.length === 0) {
		return undefined;
	}
	return { sharedWith };
}

function parseStringArray(value: unknown): string[] | null {
	if (!Array.isArray(value)) {
		return null;
	}

	const parsed: string[] = [];
	for (const candidate of value) {
		if (typeof candidate !== "string") {
			continue;
		}
		if (!candidate) {
			continue;
		}
		parsed.push(candidate);
	}
	return parsed;
}

function parseString(value: unknown): string | null {
	return typeof value === "string" ? value : null;
}

function parseNullableString(value: unknown): string | null {
	if (value === null || value === undefined) {
		return null;
	}
	return parseNonEmptyString(value);
}

function parseNonEmptyString(value: unknown): string | null {
	if (typeof value !== "string") {
		return null;
	}
	const trimmed = value.trim();
	return trimmed.length > 0 ? trimmed : null;
}

function parseNumber(value: unknown, fallback: number): number {
	return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function parseOptionalNumber(value: unknown): number | undefined {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		return undefined;
	}
	return value;
}

function parseOptionalNullableNumber(value: unknown): number | null | undefined {
	if (value === null) {
		return null;
	}
	return parseOptionalNumber(value);
}

function parseAclRole(value: unknown): CanvasDocumentAclRole | null {
	return value === "viewer" || value === "editor" ? value : null;
}

function normalizeNullableId(value: string | null | undefined): string | null {
	if (!value) {
		return null;
	}
	const trimmed = value.trim();
	return trimmed.length > 0 ? trimmed : null;
}

function normalizeTimestamp(value: string | undefined): string {
	if (!value) {
		return DEFAULT_CANVAS_DOCUMENT_UPDATED_AT;
	}
	const parsedTime = Date.parse(value);
	if (!Number.isFinite(parsedTime)) {
		return DEFAULT_CANVAS_DOCUMENT_UPDATED_AT;
	}
	return new Date(parsedTime).toISOString();
}

function normalizeCanvasDocumentAcl(acl: CanvasDocumentAcl | undefined): CanvasDocumentAcl | undefined {
	if (!acl || acl.sharedWith.length === 0) {
		return undefined;
	}

	const seenUserIds = new Set<string>();
	const sharedWith: CanvasDocumentAclEntry[] = [];
	for (const entry of acl.sharedWith) {
		const userId = normalizeNullableId(entry.userId);
		if (!userId) {
			continue;
		}
		const role = parseAclRole(entry.role);
		if (!role) {
			continue;
		}
		if (seenUserIds.has(userId)) {
			continue;
		}
		seenUserIds.add(userId);
		sharedWith.push({ userId, role });
	}
	if (sharedWith.length === 0) {
		return undefined;
	}
	sharedWith.sort((left, right) => left.userId.localeCompare(right.userId));
	return { sharedWith };
}

function isContainableItem(
	item: CanvasItem,
): item is Extract<CanvasItem, { type: "note" | "group" | "image" }> {
	return item.type === "note" || item.type === "group" || item.type === "image";
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}
