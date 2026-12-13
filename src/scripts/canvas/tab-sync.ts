import type { CanvasDocument } from "./document";
import type { CanvasStateChange } from "./state";
import {
	TAB_SYNC_CHANNEL_NAME, TAB_SYNC_STORAGE_EVENT_KEY, TAB_SYNC_NOTICE_MAX_BYTES, TAB_SYNC_SEEN_EVENTS_MAX,
	compareTabSyncMarkers, createTabSyncMarker, normalizeTabSyncScope, parseTabSyncEnvelope, parseTabSyncNotice,
	type CanvasTabSyncEnvelope, type CanvasTabSyncFreshnessMarker, type CanvasTabSyncIdentity, type CanvasTabSyncNotice,
} from "./tab-sync-protocol";

export type CanvasTabSyncStatus = "broadcast" | "saved-only" | "unavailable";

export interface CanvasTabSyncController {
	publishChange: (change: CanvasStateChange) => void;
	notifyDocumentSaved: () => void;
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
	onRemoteDocument: (document: CanvasDocument) => void;
	channelName?: string;
	storageEventKey?: string;
	getScopeKey?: () => string | null;
	storage?: CanvasTabSyncStorage | null;
	storageEventTarget?: CanvasTabSyncStorageEventTarget | null;
	createBroadcastChannel?: (channelName: string) => CanvasTabSyncBroadcastChannel | null;
	tabId?: string;
	shouldDeferRemoteDocumentApply?: (document?: CanvasDocument) => boolean;
	shouldDeferCommittedDocumentRead?: () => boolean;
	onRemoteDocumentObserved?: (document: CanvasDocument) => void;
	getCurrentDocumentUpdatedAt?: () => string;
	loadCommittedDocument?: () => Promise<CanvasDocument | null>;
	onStatusChange?: (status: CanvasTabSyncStatus) => void;
	onSyncError?: (error: unknown) => void;
}

export function createCanvasTabSyncController({
	onRemoteDocument,
	channelName = TAB_SYNC_CHANNEL_NAME,
	storageEventKey = TAB_SYNC_STORAGE_EVENT_KEY,
	getScopeKey,
	storage,
	storageEventTarget = resolveCanvasTabSyncStorageEventTarget(),
	createBroadcastChannel = createBrowserBroadcastChannel,
	tabId = createCanvasTabId(),
	shouldDeferRemoteDocumentApply,
	shouldDeferCommittedDocumentRead = () => shouldDeferRemoteDocumentApply?.() ?? false,
	onRemoteDocumentObserved,
	getCurrentDocumentUpdatedAt,
	loadCommittedDocument,
	onStatusChange,
	onSyncError,
}: CreateCanvasTabSyncControllerOptions): CanvasTabSyncController {
	let broadcastChannel: CanvasTabSyncBroadcastChannel | null = null;
	let canBroadcast = false;
	let canListenToStorage = false;
	let storageFailed = false;
	let reloadFailed = false;
	let status: CanvasTabSyncStatus | null = null;
	const seenEventIds = new Set<string>();
	const seenEventIdQueue: string[] = [];
	let outboundSequence = 0;
	let lastAppliedMarker: CanvasTabSyncFreshnessMarker | null = null;
	let deferredRemoteEnvelope: CanvasTabSyncEnvelope | null = null;
	let pendingNotice: CanvasTabSyncNotice | null = null;
	let isReloading = false;
	let localGeneration = 0;
	let currentScope = normalizeTabSyncScope(getScopeKey?.());

	const resolveScopeKey = (): string | null => {
		const scope = normalizeTabSyncScope(getScopeKey?.());
		if (scope !== currentScope) {
			currentScope = scope;
			localGeneration += 1;
			lastAppliedMarker = null;
			deferredRemoteEnvelope = null;
			pendingNotice = null;
			seenEventIds.clear();
			seenEventIdQueue.length = 0;
			reloadFailed = false;
			updateStatus();
		}
		return scope;
	};
	const updateStatus = (error?: unknown): void => {
		const nextStatus = reloadFailed || (!canBroadcast && (!canListenToStorage || storageFailed))
			? "unavailable" : canBroadcast ? "broadcast" : "saved-only";
		if (status === nextStatus) return;
		status = nextStatus;
		onStatusChange?.(status);
		if (status === "unavailable") onSyncError?.(error ?? new Error("No working same-origin tab sync transport."));
	};
	const resolveStorage = (): CanvasTabSyncStorage => {
		const candidate = storage === undefined ? resolveCanvasTabSyncStorage() : storage;
		if (!candidate) throw new Error("Browser storage is unavailable for tab sync.");
		return candidate;
	};

	const markEventAsSeen = (eventId: string): void => {
		if (seenEventIds.has(eventId)) {
			return;
		}
		seenEventIds.add(eventId);
		seenEventIdQueue.push(eventId);
		if (seenEventIdQueue.length <= TAB_SYNC_SEEN_EVENTS_MAX) {
			return;
		}
		const evictedEventId = seenEventIdQueue.shift();
		if (!evictedEventId) {
			return;
		}
		seenEventIds.delete(evictedEventId);
	};

	const applyEnvelope = (envelope: CanvasTabSyncEnvelope, allowEqual = false): boolean => {
		const envelopeMarker = createTabSyncMarker(envelope);
		const comparison = lastAppliedMarker ? compareTabSyncMarkers(envelopeMarker, lastAppliedMarker) : 1;
		if (comparison < 0 || (!allowEqual && comparison === 0) ||
			Date.parse(envelope.updatedAt) < Date.parse(getCurrentDocumentUpdatedAt?.() ?? "")) {
			return false;
		}
		lastAppliedMarker = envelopeMarker;
		onRemoteDocumentObserved?.(envelope.document);
		if (shouldDeferRemoteDocumentApply?.(envelope.document)) {
			deferredRemoteEnvelope = envelope;
			return false;
		}
		deferredRemoteEnvelope = null;
		onRemoteDocument(envelope.document);
		return true;
	};
	const acceptIdentity = (identity: CanvasTabSyncIdentity): boolean => {
		if (identity.tabId === tabId || identity.scopeKey !== resolveScopeKey() || seenEventIds.has(identity.eventId)) {
			return false;
		}
		markEventAsSeen(identity.eventId);
		return true;
	};
	const reloadCommittedDocument = async (): Promise<void> => {
		resolveScopeKey();
		if (isReloading || !pendingNotice || shouldDeferCommittedDocumentRead()) return;
		const notice = pendingNotice;
		pendingNotice = null;
		const generation = localGeneration;
		isReloading = true;
		let failed = false;
		try {
			if (!loadCommittedDocument) throw new Error("Committed tab sync reload is not configured.");
			const document = await loadCommittedDocument();
			if (notice.scopeKey !== resolveScopeKey()) return;
			if (generation !== localGeneration) {
				pendingNotice ??= notice;
				return;
			}
			reloadFailed = false;
			updateStatus();
			if (document) applyEnvelope({ ...notice, version: 1, updatedAt: document.metadata.updatedAt, document });
		} catch (error) {
			if (notice.scopeKey !== resolveScopeKey()) return;
			pendingNotice ??= notice;
			failed = true;
			reloadFailed = true;
			updateStatus(error);
		} finally {
			isReloading = false;
			if (pendingNotice && !failed) void reloadCommittedDocument();
		}
	};
	const handleBroadcastMessage = (event: CanvasTabSyncMessageEvent): void => {
		const envelope = parseTabSyncEnvelope(event.data);
		if (envelope && acceptIdentity(envelope)) applyEnvelope(envelope);
	};
	const handleStorageEvent = (event: CanvasTabSyncStorageEvent): void => {
		if (event.key !== storageEventKey || !event.newValue) return;
		const notice = parseTabSyncNotice(event.newValue);
		if (!notice || !acceptIdentity(notice)) return;
		pendingNotice = notice;
		void reloadCommittedDocument();
	};

	try {
		broadcastChannel = createBroadcastChannel(channelName);
		broadcastChannel?.addEventListener("message", handleBroadcastMessage);
		canBroadcast = broadcastChannel !== null;
	} catch {
		canBroadcast = false;
		// A failed primary is recoverable; only report an error if the fallback also fails.
		broadcastChannel = null;
	}
	try {
		storageEventTarget?.addEventListener("storage", handleStorageEvent);
		canListenToStorage = storageEventTarget !== null;
		if (!canBroadcast) resolveStorage();
		updateStatus();
	} catch (error) {
		storageFailed = true;
		updateStatus(error);
	}

	return {
		publishChange: (change) => {
			const scopeKey = resolveScopeKey();
			localGeneration += 1;
			outboundSequence += 1;
			const envelope: CanvasTabSyncEnvelope = {
				version: 1,
				eventId: `${tabId}:${outboundSequence}`,
				tabId,
				sequence: outboundSequence,
				scopeKey,
				updatedAt: change.document.metadata.updatedAt,
				document: change.document,
			};
			markEventAsSeen(envelope.eventId);
			const marker = createTabSyncMarker(envelope);
			if (!lastAppliedMarker || compareTabSyncMarkers(marker, lastAppliedMarker) > 0) lastAppliedMarker = marker;
			if (!canBroadcast) return;
			try {
				broadcastChannel?.postMessage(envelope);
			} catch {
				canBroadcast = false;
				try {
					resolveStorage();
					updateStatus();
				} catch (storageError) {
					storageFailed = true;
					updateStatus(storageError);
				}
			}
		},
		notifyDocumentSaved: () => {
			const scopeKey = resolveScopeKey();
			if (canBroadcast) return;
			outboundSequence += 1;
			const notice: CanvasTabSyncNotice = {
				version: 2,
				kind: "document-saved",
				eventId: `${tabId}:${outboundSequence}`,
				tabId,
				sequence: outboundSequence,
				scopeKey,
			};
			try {
				const serialized = JSON.stringify(notice);
				if (new TextEncoder().encode(serialized).byteLength > TAB_SYNC_NOTICE_MAX_BYTES) {
					throw new Error("Tab sync notice exceeds its bounded transport size.");
				}
				resolveStorage().setItem(storageEventKey, serialized);
				markEventAsSeen(notice.eventId);
				storageFailed = false;
				updateStatus();
			} catch (error) {
				storageFailed = true;
				updateStatus(error);
			}
		},
		flushDeferredRemoteDocument: () => {
			resolveScopeKey();
			if (shouldDeferRemoteDocumentApply?.(deferredRemoteEnvelope?.document)) return false;
			if (deferredRemoteEnvelope) {
				const envelope = deferredRemoteEnvelope;
				deferredRemoteEnvelope = null;
				return applyEnvelope(envelope, true);
			}
			if (pendingNotice) {
				void reloadCommittedDocument();
				return true;
			}
			return false;
		},
		hasDeferredRemoteDocument: () => {
			resolveScopeKey();
			return deferredRemoteEnvelope !== null || pendingNotice !== null;
		},
	};
}

function resolveCanvasTabSyncStorage(): CanvasTabSyncStorage | undefined {
	const storageCandidate = (globalThis as { localStorage?: unknown }).localStorage;
	if (!isStorageLike(storageCandidate)) {
		return undefined;
	}
	return storageCandidate;
}

function resolveCanvasTabSyncStorageEventTarget(): CanvasTabSyncStorageEventTarget | null {
	const windowCandidate = (globalThis as { window?: unknown }).window;
	if (!isStorageEventTargetLike(windowCandidate)) {
		return null;
	}
	return windowCandidate;
}

function createBrowserBroadcastChannel(channelName: string): CanvasTabSyncBroadcastChannel | null {
	const ctor = (globalThis as { BroadcastChannel?: new (name: string) => BroadcastChannel }).BroadcastChannel;
	return ctor ? new ctor(channelName) : null;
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
	return isRecord(value) && typeof value.addEventListener === "function" && typeof value.removeEventListener === "function";
}
