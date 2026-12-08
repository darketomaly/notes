import { parseCanvasDocumentValue, type CanvasDocumentV1 } from "./document";
import type { CanvasStateChange } from "./state";

export interface CanvasTabSyncController {
	publishChange: (change: CanvasStateChange) => void;
	flushDeferredRemoteDocument: () => boolean;
	hasDeferredRemoteDocument: () => boolean;
}

export interface CanvasTabSyncStorage {
	setItem: (key: string, value: string) => void;
}

interface CanvasTabSyncStorageEvent {
	key: string | null;
	newValue: string | null;
}

type CanvasTabSyncStorageListener = (event: CanvasTabSyncStorageEvent) => void;

export interface CanvasTabSyncStorageEventTarget {
	addEventListener: (type: "storage", listener: CanvasTabSyncStorageListener) => void;
	removeEventListener: (type: "storage", listener: CanvasTabSyncStorageListener) => void;
}

interface CanvasTabSyncMessageEvent {
	data: unknown;
}

type CanvasTabSyncMessageListener = (event: CanvasTabSyncMessageEvent) => void;

export interface CanvasTabSyncBroadcastChannel {
	postMessage: (message: unknown) => void;
	addEventListener: (type: "message", listener: CanvasTabSyncMessageListener) => void;
	removeEventListener: (type: "message", listener: CanvasTabSyncMessageListener) => void;
	close?: () => void;
}

export interface CreateCanvasTabSyncControllerOptions {
	onRemoteDocument: (document: CanvasDocumentV1) => void;
	channelName?: string;
	storageEventKey?: string;
	getScopeKey?: () => string | null;
	storage?: CanvasTabSyncStorage;
	storageEventTarget?: CanvasTabSyncStorageEventTarget | null;
	createBroadcastChannel?: (channelName: string) => CanvasTabSyncBroadcastChannel | null;
	tabId?: string;
	shouldDeferRemoteDocumentApply?: () => boolean;
	onSyncError?: (error: unknown) => void;
}

interface CanvasTabSyncEnvelopeV1 {
	version: 1;
	eventId: string;
	tabId: string;
	sequence: number;
	scopeKey: string | null;
	updatedAt: string;
	document: CanvasDocumentV1;
}

interface CanvasTabSyncFreshnessMarker {
	updatedAt: string;
	tabId: string;
	sequence: number;
	eventId: string;
}

const TAB_SYNC_CHANNEL_NAME = "notes.canvas.tab-sync";
const TAB_SYNC_STORAGE_EVENT_KEY = "notes.canvas.tab-sync-event";
const SEEN_EVENT_IDS_MAX = 256;

export function createCanvasTabSyncController({
	onRemoteDocument,
	channelName = TAB_SYNC_CHANNEL_NAME,
	storageEventKey = TAB_SYNC_STORAGE_EVENT_KEY,
	getScopeKey,
	storage = resolveCanvasTabSyncStorage(),
	storageEventTarget = resolveCanvasTabSyncStorageEventTarget(),
	createBroadcastChannel = createBrowserBroadcastChannel,
	tabId = createCanvasTabId(),
	shouldDeferRemoteDocumentApply,
	onSyncError,
}: CreateCanvasTabSyncControllerOptions): CanvasTabSyncController {
	const broadcastChannel = createBroadcastChannel(channelName);
	const seenEventIds = new Set<string>();
	const seenEventIdQueue: string[] = [];
	let outboundSequence = 0;
	let lastAppliedMarker: CanvasTabSyncFreshnessMarker | null = null;
	let deferredRemoteEnvelope: CanvasTabSyncEnvelopeV1 | null = null;
	const resolveScopeKey = (): string | null => normalizeScopeKey(getScopeKey?.());

	const markEventAsSeen = (eventId: string): void => {
		if (seenEventIds.has(eventId)) {
			return;
		}
		seenEventIds.add(eventId);
		seenEventIdQueue.push(eventId);
		if (seenEventIdQueue.length <= SEEN_EVENT_IDS_MAX) {
			return;
		}
		const evictedEventId = seenEventIdQueue.shift();
		if (!evictedEventId) {
			return;
		}
		seenEventIds.delete(evictedEventId);
	};

	const handleIncomingEnvelope = (incomingEnvelope: unknown): void => {
		const envelope = parseCanvasTabSyncEnvelope(incomingEnvelope);
		if (!envelope || envelope.tabId === tabId) {
			return;
		}
		if (envelope.scopeKey !== resolveScopeKey()) {
			return;
		}
		if (seenEventIds.has(envelope.eventId)) {
			return;
		}
		markEventAsSeen(envelope.eventId);

		const envelopeMarker = createFreshnessMarker(envelope);
		if (lastAppliedMarker && compareFreshnessMarkers(envelopeMarker, lastAppliedMarker) <= 0) {
			return;
		}

		if (shouldDeferRemoteDocumentApply?.()) {
			deferredRemoteEnvelope = envelope;
			lastAppliedMarker = envelopeMarker;
			return;
		}

		lastAppliedMarker = envelopeMarker;
		onRemoteDocument(envelope.document);
	};

	const handleBroadcastMessage = (event: CanvasTabSyncMessageEvent): void => {
		handleIncomingEnvelope(event.data);
	};

	const handleStorageEvent = (event: CanvasTabSyncStorageEvent): void => {
		if (event.key !== storageEventKey || !event.newValue) {
			return;
		}

		let parsedPayload: unknown = null;
		try {
			parsedPayload = JSON.parse(event.newValue);
		} catch {
			return;
		}
		handleIncomingEnvelope(parsedPayload);
	};

	broadcastChannel?.addEventListener("message", handleBroadcastMessage);
	storageEventTarget?.addEventListener("storage", handleStorageEvent);

	return {
		publishChange: (change) => {
			outboundSequence += 1;
			const envelope: CanvasTabSyncEnvelopeV1 = {
				version: 1,
				eventId: `${tabId}:${outboundSequence}`,
				tabId,
				sequence: outboundSequence,
				scopeKey: resolveScopeKey(),
				updatedAt: change.document.metadata.updatedAt,
				document: change.document,
			};

			markEventAsSeen(envelope.eventId);
			const marker = createFreshnessMarker(envelope);
			if (!lastAppliedMarker || compareFreshnessMarkers(marker, lastAppliedMarker) > 0) {
				lastAppliedMarker = marker;
			}

			try {
				broadcastChannel?.postMessage(envelope);
				if (storage) {
					storage.setItem(storageEventKey, JSON.stringify(envelope));
				}
			} catch (error) {
				onSyncError?.(error);
			}
		},
		flushDeferredRemoteDocument: () => {
			if (!deferredRemoteEnvelope) {
				return false;
			}

			const envelopeToApply = deferredRemoteEnvelope;
			deferredRemoteEnvelope = null;
			if (envelopeToApply.scopeKey !== resolveScopeKey()) {
				return false;
			}
			const deferredMarker = createFreshnessMarker(envelopeToApply);
			if (
				lastAppliedMarker &&
				compareFreshnessMarkers(deferredMarker, lastAppliedMarker) < 0
			) {
				return false;
			}

			onRemoteDocument(envelopeToApply.document);
			return true;
		},
		hasDeferredRemoteDocument: () => deferredRemoteEnvelope !== null,
	};
}

function parseCanvasTabSyncEnvelope(value: unknown): CanvasTabSyncEnvelopeV1 | null {
	if (!isRecord(value)) {
		return null;
	}
	if (value.version !== 1) {
		return null;
	}
	if (typeof value.eventId !== "string" || value.eventId.length === 0) {
		return null;
	}
	if (typeof value.tabId !== "string" || value.tabId.length === 0) {
		return null;
	}
	if (typeof value.sequence !== "number" || !Number.isInteger(value.sequence) || value.sequence <= 0) {
		return null;
	}
	const scopeKey = normalizeScopeKey(value.scopeKey);
	if (typeof value.updatedAt !== "string") {
		return null;
	}

	const parsedDocument = parseCanvasDocumentValue(value.document);
	if (!parsedDocument) {
		return null;
	}

	return {
		version: 1,
		eventId: value.eventId,
		tabId: value.tabId,
		sequence: value.sequence,
		scopeKey,
		updatedAt: parsedDocument.metadata.updatedAt,
		document: parsedDocument,
	};
}

function normalizeScopeKey(value: unknown): string | null {
	if (typeof value !== "string") {
		return null;
	}
	const normalized = value.trim();
	return normalized.length > 0 ? normalized : null;
}

function createFreshnessMarker(envelope: CanvasTabSyncEnvelopeV1): CanvasTabSyncFreshnessMarker {
	return {
		updatedAt: envelope.updatedAt,
		tabId: envelope.tabId,
		sequence: envelope.sequence,
		eventId: envelope.eventId,
	};
}

function compareFreshnessMarkers(
	left: CanvasTabSyncFreshnessMarker,
	right: CanvasTabSyncFreshnessMarker,
): number {
	const leftTimestamp = Date.parse(left.updatedAt);
	const rightTimestamp = Date.parse(right.updatedAt);
	const leftTimestampFinite = Number.isFinite(leftTimestamp);
	const rightTimestampFinite = Number.isFinite(rightTimestamp);
	if (leftTimestampFinite && rightTimestampFinite && leftTimestamp !== rightTimestamp) {
		return leftTimestamp - rightTimestamp;
	}
	if (leftTimestampFinite !== rightTimestampFinite) {
		return leftTimestampFinite ? 1 : -1;
	}

	if (left.tabId !== right.tabId) {
		return left.tabId.localeCompare(right.tabId);
	}

	if (left.sequence !== right.sequence) {
		return left.sequence - right.sequence;
	}

	if (left.eventId === right.eventId) {
		return 0;
	}
	return left.eventId.localeCompare(right.eventId);
}

function resolveCanvasTabSyncStorage(): CanvasTabSyncStorage | undefined {
	const storageCandidate = (globalThis as { localStorage?: unknown }).localStorage;
	if (!storageCandidate || !isStorageLike(storageCandidate)) {
		return undefined;
	}
	return storageCandidate;
}

function resolveCanvasTabSyncStorageEventTarget(): CanvasTabSyncStorageEventTarget | null {
	const windowCandidate = (globalThis as { window?: unknown }).window;
	if (!windowCandidate || !isStorageEventTargetLike(windowCandidate)) {
		return null;
	}
	return windowCandidate;
}

function createBrowserBroadcastChannel(
	channelName: string,
): CanvasTabSyncBroadcastChannel | null {
	const broadcastChannelCtor = (globalThis as {
		BroadcastChannel?: new (name: string) => BroadcastChannel;
	}).BroadcastChannel;
	if (!broadcastChannelCtor) {
		return null;
	}

	return new broadcastChannelCtor(channelName);
}

function createCanvasTabId(): string {
	return `tab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

function isStorageLike(value: unknown): value is CanvasTabSyncStorage {
	return isRecord(value) && typeof value.setItem === "function";
}

function isStorageEventTargetLike(value: unknown): value is CanvasTabSyncStorageEventTarget {
	return (
		isRecord(value) &&
		typeof value.addEventListener === "function" &&
		typeof value.removeEventListener === "function"
	);
}
