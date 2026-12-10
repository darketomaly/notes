import { parseCanvasDocumentValue, type CanvasDocumentV1 } from "./document";

export const TAB_SYNC_CHANNEL_NAME = "notes.canvas.tab-sync";
export const TAB_SYNC_STORAGE_EVENT_KEY = "notes.canvas.tab-sync-event";
export const TAB_SYNC_NOTICE_MAX_BYTES = 2_048;
export const TAB_SYNC_SEEN_EVENTS_MAX = 256;

export interface CanvasTabSyncIdentity {
	eventId: string;
	tabId: string;
	sequence: number;
	scopeKey: string | null;
}

export interface CanvasTabSyncEnvelope extends CanvasTabSyncIdentity {
	version: 1;
	updatedAt: string;
	document: CanvasDocumentV1;
}

export interface CanvasTabSyncNotice extends CanvasTabSyncIdentity {
	version: 2;
	kind: "document-saved";
}

export interface CanvasTabSyncFreshnessMarker {
	updatedAt: string;
	tabId: string;
	sequence: number;
	eventId: string;
}

export function normalizeTabSyncScope(value: unknown): string | null {
	return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

export function parseTabSyncEnvelope(value: unknown): CanvasTabSyncEnvelope | null {
	if (!isRecord(value) || value.version !== 1 || typeof value.updatedAt !== "string" || !isIdentity(value)) return null;
	const document = parseCanvasDocumentValue(value.document);
	if (!document) return null;
	return {
		version: 1,
		eventId: value.eventId,
		tabId: value.tabId,
		sequence: value.sequence,
		scopeKey: value.scopeKey,
		updatedAt: document.metadata.updatedAt,
		document,
	};
}

export function parseTabSyncNotice(serialized: string): CanvasTabSyncNotice | null {
	if (serialized.length > TAB_SYNC_NOTICE_MAX_BYTES ||
		new TextEncoder().encode(serialized).byteLength > TAB_SYNC_NOTICE_MAX_BYTES) return null;
	let value: unknown;
	try {
		value = JSON.parse(serialized);
	} catch {
		return null;
	}
	if (!isRecord(value) || value.version !== 2 || value.kind !== "document-saved" || !isIdentity(value)) return null;
	return {
		version: 2,
		kind: "document-saved",
		eventId: value.eventId,
		tabId: value.tabId,
		sequence: value.sequence,
		scopeKey: value.scopeKey,
	};
}

export function createTabSyncMarker(envelope: CanvasTabSyncEnvelope): CanvasTabSyncFreshnessMarker {
	return {
		updatedAt: envelope.updatedAt,
		tabId: envelope.tabId,
		sequence: envelope.sequence,
		eventId: envelope.eventId,
	};
}

export function compareTabSyncMarkers(
	left: CanvasTabSyncFreshnessMarker,
	right: CanvasTabSyncFreshnessMarker,
): number {
	const leftTimestamp = Date.parse(left.updatedAt);
	const rightTimestamp = Date.parse(right.updatedAt);
	const leftFinite = Number.isFinite(leftTimestamp);
	const rightFinite = Number.isFinite(rightTimestamp);
	if (leftFinite && rightFinite && leftTimestamp !== rightTimestamp) {
		return leftTimestamp - rightTimestamp;
	}
	if (leftFinite !== rightFinite) return leftFinite ? 1 : -1;
	if (left.tabId !== right.tabId) return left.tabId.localeCompare(right.tabId);
	if (left.sequence !== right.sequence) return left.sequence - right.sequence;
	return left.eventId.localeCompare(right.eventId);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function isIdentity(value: Record<string, unknown>): value is Record<string, unknown> & CanvasTabSyncIdentity {
	return typeof value.tabId === "string" && value.tabId.length > 0 && value.tabId.length <= 256 &&
		typeof value.eventId === "string" && value.eventId.length > 0 && value.eventId.length <= 320 &&
		typeof value.sequence === "number" && Number.isSafeInteger(value.sequence) && value.sequence > 0 &&
		(value.scopeKey === null || (typeof value.scopeKey === "string" &&
			value.scopeKey === normalizeTabSyncScope(value.scopeKey)));
}
