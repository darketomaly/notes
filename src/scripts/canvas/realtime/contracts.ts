import {
	parseNotesEffectiveAccess,
	type NotesEffectiveAccess,
} from "../sharing/contracts";

export const NOTES_REALTIME_PROTOCOL_VERSION = "notes-realtime.v1";
export const NOTES_REALTIME_EVENT_TYPES = [
	"presence.cursor",
	"presence.selection",
	"presence.caret",
	"presence.leave",
] as const;

export type NotesRealtimeEventType = (typeof NOTES_REALTIME_EVENT_TYPES)[number];
export type NotesRealtimeCaretDirection = "forward" | "backward" | "none";

export interface NotesRealtimeScope {
	boardId: string;
	ancestryBoardIds: string[];
}

export interface NotesRealtimeCapabilities {
	cursorPresence: boolean;
	textCaretPresence: boolean;
	textRangePresence: boolean;
	realtimeDocumentOps: boolean;
}

export interface NotesRealtimeSessionDescriptor {
	protocolVersion: typeof NOTES_REALTIME_PROTOCOL_VERSION;
	sessionId: string;
	actorUserId: number;
	issuedAt: string;
	expiresAt: string;
	heartbeatIntervalMs: number;
	idleTimeoutMs: number;
	capabilities: NotesRealtimeCapabilities;
}

export interface NotesRealtimeSessionResponse {
	workspaceId: string;
	ownerUserId: number;
	version: number;
	updatedAt: string | null;
	scope: NotesRealtimeScope;
	access: NotesEffectiveAccess;
	realtime: NotesRealtimeSessionDescriptor;
}

export interface NotesRealtimeCursorPresenceEventPayload {
	type: "presence.cursor";
	boardId: string;
	pointer: { x: number; y: number } | null;
	camera: { x: number; y: number; zoom: number } | null;
}

export interface NotesRealtimeSelectionPresenceEventPayload {
	type: "presence.selection";
	boardId: string;
	selectedItemIds: string[];
}

export interface NotesRealtimeCaretPresenceEventPayload {
	type: "presence.caret";
	noteId: string;
	start: number;
	end: number;
	direction: NotesRealtimeCaretDirection;
}

export interface NotesRealtimeLeavePresenceEventPayload {
	type: "presence.leave";
	boardId: string;
}

export type NotesRealtimeEventPayload =
	| NotesRealtimeCursorPresenceEventPayload
	| NotesRealtimeSelectionPresenceEventPayload
	| NotesRealtimeCaretPresenceEventPayload
	| NotesRealtimeLeavePresenceEventPayload;

export interface NotesRealtimeParticipant {
	userId: number;
	displayName: string | null;
}

export interface NotesRealtimeEventEnvelope {
	protocolVersion: typeof NOTES_REALTIME_PROTOCOL_VERSION;
	eventId: string;
	workspaceId: string;
	ownerUserId: number;
	sentAt: string;
	participant: NotesRealtimeParticipant;
	payload: NotesRealtimeEventPayload;
}

export function parseNotesRealtimeSessionResponse(
	value: unknown,
): NotesRealtimeSessionResponse | null {
	if (!isRecord(value)) {
		return null;
	}

	const workspaceId = parseNonEmptyString(value.workspaceId);
	const ownerUserId = parsePositiveInteger(value.ownerUserId);
	const version = parseNonNegativeInteger(value.version);
	const updatedAt = parseNullableIsoTimestamp(value.updatedAt);
	const scope = parseNotesRealtimeScope(value.scope);
	const access = parseNotesEffectiveAccess(value.access);
	const realtime = parseNotesRealtimeSessionDescriptor(value.realtime);
	if (
		!workspaceId ||
		ownerUserId === null ||
		version === null ||
		updatedAt === undefined ||
		!scope ||
		!access ||
		!realtime
	) {
		return null;
	}

	return {
		workspaceId,
		ownerUserId,
		version,
		updatedAt,
		scope,
		access,
		realtime,
	};
}

export function parseNotesRealtimeEventEnvelope(
	value: unknown,
): NotesRealtimeEventEnvelope | null {
	if (!isRecord(value)) {
		return null;
	}

	const protocolVersion = parseNotesRealtimeProtocolVersion(value.protocolVersion);
	const eventId = parseNonEmptyString(value.eventId);
	const workspaceId = parseNonEmptyString(value.workspaceId);
	const ownerUserId = parsePositiveInteger(value.ownerUserId);
	const sentAt = parseIsoTimestamp(value.sentAt);
	const participant = parseRealtimeParticipant(value.participant);
	const payload = parseNotesRealtimeEventPayload(value.payload);
	if (
		!protocolVersion ||
		!eventId ||
		!workspaceId ||
		ownerUserId === null ||
		!sentAt ||
		!participant ||
		!payload
	) {
		return null;
	}

	return {
		protocolVersion,
		eventId,
		workspaceId,
		ownerUserId,
		sentAt,
		participant,
		payload,
	};
}

function parseNotesRealtimeScope(value: unknown): NotesRealtimeScope | null {
	if (!isRecord(value)) {
		return null;
	}

	const boardId = parseNonEmptyString(value.boardId);
	if (!boardId) {
		return null;
	}
	const ancestryBoardIds = parseStringArray(value.ancestryBoardIds);
	if (!ancestryBoardIds) {
		return null;
	}

	return {
		boardId,
		ancestryBoardIds,
	};
}

function parseNotesRealtimeSessionDescriptor(
	value: unknown,
): NotesRealtimeSessionDescriptor | null {
	if (!isRecord(value)) {
		return null;
	}

	const protocolVersion = parseNotesRealtimeProtocolVersion(value.protocolVersion);
	const sessionId = parseNonEmptyString(value.sessionId);
	const actorUserId = parsePositiveInteger(value.actorUserId);
	const issuedAt = parseIsoTimestamp(value.issuedAt);
	const expiresAt = parseIsoTimestamp(value.expiresAt);
	const heartbeatIntervalMs = parsePositiveInteger(value.heartbeatIntervalMs);
	const idleTimeoutMs = parsePositiveInteger(value.idleTimeoutMs);
	const capabilities = parseRealtimeCapabilities(value.capabilities);
	if (
		!protocolVersion ||
		!sessionId ||
		actorUserId === null ||
		!issuedAt ||
		!expiresAt ||
		heartbeatIntervalMs === null ||
		idleTimeoutMs === null ||
		!capabilities
	) {
		return null;
	}

	return {
		protocolVersion,
		sessionId,
		actorUserId,
		issuedAt,
		expiresAt,
		heartbeatIntervalMs,
		idleTimeoutMs,
		capabilities,
	};
}

function parseRealtimeCapabilities(value: unknown): NotesRealtimeCapabilities | null {
	if (!isRecord(value)) {
		return null;
	}
	if (
		typeof value.cursorPresence !== "boolean" ||
		typeof value.textCaretPresence !== "boolean" ||
		typeof value.textRangePresence !== "boolean" ||
		typeof value.realtimeDocumentOps !== "boolean"
	) {
		return null;
	}

	return {
		cursorPresence: value.cursorPresence,
		textCaretPresence: value.textCaretPresence,
		textRangePresence: value.textRangePresence,
		realtimeDocumentOps: value.realtimeDocumentOps,
	};
}

function parseRealtimeParticipant(value: unknown): NotesRealtimeParticipant | null {
	if (!isRecord(value)) {
		return null;
	}

	const userId = parsePositiveInteger(value.userId);
	const displayName = parseNullableTrimmedString(value.displayName);
	if (userId === null || displayName === undefined) {
		return null;
	}

	return {
		userId,
		displayName,
	};
}

function parseNotesRealtimeEventPayload(
	value: unknown,
): NotesRealtimeEventPayload | null {
	if (!isRecord(value)) {
		return null;
	}
	const type = parseNotesRealtimeEventType(value.type);
	if (!type) {
		return null;
	}

	if (type === "presence.cursor") {
		const boardId = parseNonEmptyString(value.boardId);
		const pointer = parseNullablePoint(value.pointer);
		const camera = parseNullableCamera(value.camera);
		if (!boardId || pointer === undefined || camera === undefined) {
			return null;
		}
		return {
			type,
			boardId,
			pointer,
			camera,
		};
	}

	if (type === "presence.selection") {
		const boardId = parseNonEmptyString(value.boardId);
		const selectedItemIds = parseStringArray(value.selectedItemIds);
		if (!boardId || !selectedItemIds) {
			return null;
		}
		return {
			type,
			boardId,
			selectedItemIds,
		};
	}

	if (type === "presence.caret") {
		const noteId = parseNonEmptyString(value.noteId);
		const start = parseNonNegativeInteger(value.start);
		const end = parseNonNegativeInteger(value.end);
		const direction = parseCaretDirection(value.direction);
		if (!noteId || start === null || end === null || !direction) {
			return null;
		}
		return {
			type,
			noteId,
			start,
			end,
			direction,
		};
	}

	const boardId = parseNonEmptyString(value.boardId);
	if (!boardId) {
		return null;
	}
	return {
		type,
		boardId,
	};
}

function parseNotesRealtimeProtocolVersion(
	value: unknown,
): typeof NOTES_REALTIME_PROTOCOL_VERSION | null {
	return value === NOTES_REALTIME_PROTOCOL_VERSION
		? NOTES_REALTIME_PROTOCOL_VERSION
		: null;
}

function parseNotesRealtimeEventType(value: unknown): NotesRealtimeEventType | null {
	if (typeof value !== "string") {
		return null;
	}
	return NOTES_REALTIME_EVENT_TYPES.includes(value as NotesRealtimeEventType)
		? (value as NotesRealtimeEventType)
		: null;
}

function parseCaretDirection(value: unknown): NotesRealtimeCaretDirection | null {
	if (value === "forward" || value === "backward" || value === "none") {
		return value;
	}
	return null;
}

function parseNullablePoint(
	value: unknown,
): { x: number; y: number } | null | undefined {
	if (value === null || value === undefined) {
		return null;
	}
	if (!isRecord(value)) {
		return undefined;
	}
	const x = parseFiniteNumber(value.x);
	const y = parseFiniteNumber(value.y);
	if (x === null || y === null) {
		return undefined;
	}
	return { x, y };
}

function parseNullableCamera(
	value: unknown,
): { x: number; y: number; zoom: number } | null | undefined {
	if (value === null || value === undefined) {
		return null;
	}
	if (!isRecord(value)) {
		return undefined;
	}
	const x = parseFiniteNumber(value.x);
	const y = parseFiniteNumber(value.y);
	const zoom = parseFiniteNumber(value.zoom);
	if (x === null || y === null || zoom === null || zoom <= 0) {
		return undefined;
	}
	return { x, y, zoom };
}

function parseStringArray(value: unknown): string[] | null {
	if (!Array.isArray(value)) {
		return null;
	}

	const normalizedValues: string[] = [];
	for (const candidate of value) {
		const normalized = parseNonEmptyString(candidate);
		if (!normalized) {
			return null;
		}
		normalizedValues.push(normalized);
	}
	return normalizedValues;
}

function parsePositiveInteger(value: unknown): number | null {
	if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
		return null;
	}
	return value;
}

function parseNonNegativeInteger(value: unknown): number | null {
	if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
		return null;
	}
	return value;
}

function parseFiniteNumber(value: unknown): number | null {
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function parseNullableTrimmedString(value: unknown): string | null | undefined {
	if (value === null || value === undefined) {
		return null;
	}
	if (typeof value !== "string") {
		return undefined;
	}
	const normalized = value.trim();
	return normalized.length > 0 ? normalized : null;
}

function parseNonEmptyString(value: unknown): string | null {
	if (typeof value !== "string") {
		return null;
	}
	const normalized = value.trim();
	return normalized.length > 0 ? normalized : null;
}

function parseIsoTimestamp(value: unknown): string | null {
	if (typeof value !== "string") {
		return null;
	}
	const timestamp = Date.parse(value);
	if (!Number.isFinite(timestamp)) {
		return null;
	}
	return new Date(timestamp).toISOString();
}

function parseNullableIsoTimestamp(value: unknown): string | null | undefined {
	if (value === null || value === undefined) {
		return null;
	}
	const parsedTimestamp = parseIsoTimestamp(value);
	return parsedTimestamp === null ? undefined : parsedTimestamp;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}
