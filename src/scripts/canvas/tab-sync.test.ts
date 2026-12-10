import { describe, expect, it, vi } from "vitest";
import { CANVAS_DOCUMENT_VERSION, type CanvasDocumentV1 } from "./document";
import {
	createCanvasTabSyncController,
	type CanvasTabSyncBroadcastChannel,
	type CanvasTabSyncStorage,
	type CanvasTabSyncStorageEventTarget,
} from "./tab-sync";

describe("createCanvasTabSyncController", () => {
	it("publishes through BroadcastChannel without touching storage, including after saving", () => {
		const broadcastChannel = new FakeBroadcastChannel();
		const storage = new FakeStorage();
		const storageEventTarget = new FakeStorageEventTarget();
		const controller = createCanvasTabSyncController({
			onRemoteDocument: () => {
				throw new Error("Should not receive remote document while publishing locally.");
			},
			tabId: "tab-a",
			storage,
			storageEventTarget,
			createBroadcastChannel: () => broadcastChannel,
			storageEventKey: "sync-key",
		});

		controller.publishChange(createStateChange(3, "2026-01-01T00:00:03.000Z", "local-3"));
		controller.notifyDocumentSaved();

		expect(broadcastChannel.postedMessages).toHaveLength(1);
		const envelope = broadcastChannel.postedMessages[0] as Record<string, unknown>;
		expect(envelope.tabId).toBe("tab-a");
		expect(envelope.eventId).toBe("tab-a:1");
		expect(envelope.updatedAt).toBe("2026-01-01T00:00:03.000Z");
		expect(storage.writes).toEqual([]);
	});

	it("applies incoming remote document once and ignores duplicate storage echo", () => {
		const broadcastChannel = new FakeBroadcastChannel();
		const storageEventTarget = new FakeStorageEventTarget();
		const appliedTitles: string[] = [];
		createCanvasTabSyncController({
			onRemoteDocument: (document) => {
				appliedTitles.push(document.rootBoard.title);
			},
			tabId: "tab-a",
			storageEventTarget,
			createBroadcastChannel: () => broadcastChannel,
			storageEventKey: "sync-key",
		});

		const envelope = createEnvelope({
			tabId: "tab-b",
			sequence: 5,
			updatedAt: "2026-01-01T00:00:05.000Z",
			title: "remote-5",
		});
		broadcastChannel.emit(envelope);
		broadcastChannel.emit(envelope);
		storageEventTarget.emit({
			key: "sync-key",
			newValue: JSON.stringify(envelope),
		});

		expect(appliedTitles).toEqual(["remote-5"]);
	});

	it("ignores remote envelopes from different sync scopes", () => {
		const broadcastChannel = new FakeBroadcastChannel();
		const storageEventTarget = new FakeStorageEventTarget();
		const appliedTitles: string[] = [];
		createCanvasTabSyncController({
			onRemoteDocument: (document) => {
				appliedTitles.push(document.rootBoard.title);
			},
			tabId: "tab-a",
			getScopeKey: () => "workspace:owner",
			storageEventTarget,
			createBroadcastChannel: () => broadcastChannel,
			storageEventKey: "sync-key",
		});

		broadcastChannel.emit(
			createEnvelope({
				tabId: "tab-b",
				sequence: 1,
				updatedAt: "2026-01-01T00:00:01.000Z",
				title: "other-scope",
				scopeKey: "workspace:someone-else",
			}),
		);
		broadcastChannel.emit(
			createEnvelope({
				tabId: "tab-b",
				sequence: 2,
				updatedAt: "2026-01-01T00:00:02.000Z",
				title: "matching-scope",
				scopeKey: "workspace:owner",
			}),
		);

		expect(appliedTitles).toEqual(["matching-scope"]);
	});

	it("does not rebroadcast when applying remote envelopes", () => {
		const broadcastChannel = new FakeBroadcastChannel();
		const storageEventTarget = new FakeStorageEventTarget();
		const appliedTitles: string[] = [];
		createCanvasTabSyncController({
			onRemoteDocument: (document) => {
				appliedTitles.push(document.rootBoard.title);
			},
			tabId: "tab-a",
			storageEventTarget,
			createBroadcastChannel: () => broadcastChannel,
			storageEventKey: "sync-key",
		});

		broadcastChannel.emit(
			createEnvelope({
				tabId: "tab-b",
				sequence: 2,
				updatedAt: "2026-01-01T00:00:02.000Z",
				title: "remote-no-rebroadcast",
			}),
		);

		expect(appliedTitles).toEqual(["remote-no-rebroadcast"]);
		expect(broadcastChannel.postedMessages).toHaveLength(0);
	});

	it("ignores self events and stale remote envelopes", () => {
		const broadcastChannel = new FakeBroadcastChannel();
		const storageEventTarget = new FakeStorageEventTarget();
		const appliedTitles: string[] = [];
		createCanvasTabSyncController({
			onRemoteDocument: (document) => {
				appliedTitles.push(document.rootBoard.title);
			},
			tabId: "tab-local",
			storageEventTarget,
			createBroadcastChannel: () => broadcastChannel,
			storageEventKey: "sync-key",
		});

		broadcastChannel.emit(
			createEnvelope({
				tabId: "tab-local",
				sequence: 1,
				updatedAt: "2026-01-01T00:00:03.000Z",
				title: "self-event",
			}),
		);
		broadcastChannel.emit(
			createEnvelope({
				tabId: "tab-b",
				sequence: 2,
				updatedAt: "2026-01-01T00:00:04.000Z",
				title: "newer-remote",
			}),
		);
		broadcastChannel.emit(
			createEnvelope({
				tabId: "tab-c",
				sequence: 3,
				updatedAt: "2026-01-01T00:00:03.000Z",
				title: "stale-remote",
			}),
		);

		expect(appliedTitles).toEqual(["newer-remote"]);
	});

	it("uses deterministic tie-break for simultaneous same-timestamp envelopes", () => {
		const broadcastChannel = new FakeBroadcastChannel();
		const storageEventTarget = new FakeStorageEventTarget();
		const appliedTitles: string[] = [];
		createCanvasTabSyncController({
			onRemoteDocument: (document) => {
				appliedTitles.push(document.rootBoard.title);
			},
			tabId: "tab-local",
			storageEventTarget,
			createBroadcastChannel: () => broadcastChannel,
			storageEventKey: "sync-key",
		});

		broadcastChannel.emit(
			createEnvelope({
				tabId: "tab-z",
				sequence: 1,
				updatedAt: "2026-01-01T00:00:05.000Z",
				title: "tab-z",
			}),
		);
		broadcastChannel.emit(
			createEnvelope({
				tabId: "tab-a",
				sequence: 99,
				updatedAt: "2026-01-01T00:00:05.000Z",
				title: "tab-a",
			}),
		);
		broadcastChannel.emit(
			createEnvelope({
				tabId: "tab-z",
				sequence: 2,
				updatedAt: "2026-01-01T00:00:05.000Z",
				title: "tab-z-newer-seq",
			}),
		);

		expect(appliedTitles).toEqual(["tab-z", "tab-z-newer-seq"]);
	});

	it("defers remote apply while editing and flushes newest deferred snapshot", () => {
		const broadcastChannel = new FakeBroadcastChannel();
		const storageEventTarget = new FakeStorageEventTarget();
		const appliedTitles: string[] = [];
		let isEditing = true;
		const controller = createCanvasTabSyncController({
			onRemoteDocument: (document) => {
				appliedTitles.push(document.rootBoard.title);
			},
			tabId: "tab-local",
			shouldDeferRemoteDocumentApply: () => isEditing,
			storageEventTarget,
			createBroadcastChannel: () => broadcastChannel,
			storageEventKey: "sync-key",
		});

		broadcastChannel.emit(
			createEnvelope({
				tabId: "tab-b",
				sequence: 1,
				updatedAt: "2026-01-01T00:00:04.000Z",
				title: "deferred-older",
			}),
		);
		broadcastChannel.emit(
			createEnvelope({
				tabId: "tab-b",
				sequence: 2,
				updatedAt: "2026-01-01T00:00:05.000Z",
				title: "deferred-newer",
			}),
		);

		expect(appliedTitles).toEqual([]);
		expect(controller.hasDeferredRemoteDocument()).toBe(true);

		isEditing = false;
		expect(controller.flushDeferredRemoteDocument()).toBe(true);
		expect(controller.flushDeferredRemoteDocument()).toBe(false);
		expect(appliedTitles).toEqual(["deferred-newer"]);
	});

	it("drops deferred remote snapshot when local publish becomes fresher", () => {
		const broadcastChannel = new FakeBroadcastChannel();
		const storage = new FakeStorage();
		const storageEventTarget = new FakeStorageEventTarget();
		const appliedTitles: string[] = [];
		let isEditing = true;
		const controller = createCanvasTabSyncController({
			onRemoteDocument: (document) => {
				appliedTitles.push(document.rootBoard.title);
			},
			tabId: "tab-local",
			shouldDeferRemoteDocumentApply: () => isEditing,
			storage,
			storageEventTarget,
			createBroadcastChannel: () => broadcastChannel,
			storageEventKey: "sync-key",
		});

		broadcastChannel.emit(
			createEnvelope({
				tabId: "tab-b",
				sequence: 1,
				updatedAt: "2026-01-01T00:00:05.000Z",
				title: "deferred-remote",
			}),
		);
		controller.publishChange(
			createStateChange(8, "2026-01-01T00:00:06.000Z", "local-fresher"),
		);

		isEditing = false;
		expect(controller.flushDeferredRemoteDocument()).toBe(false);
		expect(appliedTitles).toEqual([]);
		expect(storage.writes).toHaveLength(0);
	});

	it("discards deferred snapshots after the authenticated sync scope changes", () => {
		const broadcastChannel = new FakeBroadcastChannel();
		const appliedTitles: string[] = [];
		let scopeKey = "workspace:user-7:self";
		const controller = createCanvasTabSyncController({
			onRemoteDocument: (document) => { appliedTitles.push(document.rootBoard.title); },
			getScopeKey: () => scopeKey,
			shouldDeferRemoteDocumentApply: () => true,
			storageEventTarget: new FakeStorageEventTarget(),
			createBroadcastChannel: () => broadcastChannel,
		});
		broadcastChannel.emit(createEnvelope({
			tabId: "other-tab",
			sequence: 1,
			updatedAt: "2026-01-01T00:00:00.000Z",
			title: "Previous user's notes",
			scopeKey,
		}));
		scopeKey = "workspace:user-8:self";

		expect(controller.flushDeferredRemoteDocument()).toBe(false);
		expect(appliedTitles).toEqual([]);
	});

	it("resets freshness across scopes and rejects snapshots older than hydrated content", () => {
		const channel = new FakeBroadcastChannel();
		const applied = vi.fn();
		let scopeKey = "user-a";
		let updatedAt = "2026-01-01T00:00:05.000Z";
		const controller = createCanvasTabSyncController({
			onRemoteDocument: applied,
			getScopeKey: () => scopeKey,
			getCurrentDocumentUpdatedAt: () => updatedAt,
			createBroadcastChannel: () => channel,
			storageEventTarget: new FakeStorageEventTarget(),
		});
		controller.publishChange(createStateChange(1, updatedAt, "old-scope"));
		scopeKey = "user-b";
		updatedAt = "2026-01-01T00:00:01.000Z";
		channel.emit(createEnvelope({ tabId: "peer", sequence: 1, updatedAt, title: "new-scope", scopeKey }));
		channel.emit(createEnvelope({ tabId: "peer", sequence: 2, updatedAt: "2025-01-01T00:00:00.000Z", title: "stale", scopeKey }));
		expect(applied).toHaveBeenCalledOnce();
		expect(applied.mock.calls[0][0].rootBoard.title).toBe("new-scope");
	});

	it("does not even resolve a blocked storage getter when broadcasting works", () => {
		const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
		Object.defineProperty(globalThis, "localStorage", {
			configurable: true,
			get: () => { throw new Error("Storage access denied."); },
		});
		try {
			const onSyncError = vi.fn();
			const controller = createCanvasTabSyncController({
				onRemoteDocument: vi.fn(),
				onSyncError,
				createBroadcastChannel: () => new FakeBroadcastChannel(),
				storageEventTarget: new FakeStorageEventTarget(),
			});
			controller.publishChange(createStateChange(1, "2026-01-01T00:00:00.000Z", "local"));
			controller.notifyDocumentSaved();
			expect(onSyncError).not.toHaveBeenCalled();
		} finally {
			if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
			else Reflect.deleteProperty(globalThis, "localStorage");
		}
	});
});

function createEnvelope({
	tabId,
	sequence,
	updatedAt,
	title,
	scopeKey = null,
}: {
	tabId: string;
	sequence: number;
	updatedAt: string;
	title: string;
	scopeKey?: string | null;
}): Record<string, unknown> {
	return {
		version: 1,
		eventId: `${tabId}:${sequence}`,
		tabId,
		sequence,
		scopeKey,
		updatedAt,
		document: createDocument(updatedAt, title),
	};
}

function createDocument(updatedAt: string, title: string): CanvasDocumentV1 {
	return {
		version: CANVAS_DOCUMENT_VERSION,
		rootBoard: {
			id: "root",
			title,
			items: [],
			connections: [],
		},
		boardPathIds: ["root"],
		selectedItemIds: [],
		metadata: {
			ownerId: null,
			workspaceId: null,
			updatedAt,
		},
	};
}

function createStateChange(revision: number, updatedAt: string, title: string) {
	return {
		reason: "transaction-commit" as const,
		revision,
		document: createDocument(updatedAt, title),
	};
}

class FakeBroadcastChannel implements CanvasTabSyncBroadcastChannel {
	public readonly postedMessages: unknown[] = [];
	private readonly listeners = new Set<(event: { data: unknown }) => void>();

	postMessage(message: unknown): void {
		this.postedMessages.push(message);
	}

	addEventListener(type: "message", listener: (event: { data: unknown }) => void): void {
		if (type === "message") {
			this.listeners.add(listener);
		}
	}

	removeEventListener(type: "message", listener: (event: { data: unknown }) => void): void {
		if (type === "message") {
			this.listeners.delete(listener);
		}
	}

	emit(message: unknown): void {
		for (const listener of this.listeners) {
			listener({ data: message });
		}
	}
}

class FakeStorage implements CanvasTabSyncStorage {
	public readonly writes: Array<{ key: string; value: string }> = [];

	setItem(key: string, value: string): void {
		this.writes.push({ key, value });
	}
}

class FakeStorageEventTarget implements CanvasTabSyncStorageEventTarget {
	private readonly listeners = new Set<
		(event: { key: string | null; newValue: string | null }) => void
	>();

	addEventListener(
		type: "storage",
		listener: (event: { key: string | null; newValue: string | null }) => void,
	): void {
		if (type === "storage") {
			this.listeners.add(listener);
		}
	}

	removeEventListener(
		type: "storage",
		listener: (event: { key: string | null; newValue: string | null }) => void,
	): void {
		if (type === "storage") {
			this.listeners.delete(listener);
		}
	}

	emit(event: { key: string | null; newValue: string | null }): void {
		for (const listener of this.listeners) {
			listener(event);
		}
	}
}
