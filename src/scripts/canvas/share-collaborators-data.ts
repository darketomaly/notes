import type { NotesShareGrant } from "./sharing/contracts";
import type { NotesShareGrantsClient } from "./sharing/share-grants-client";

const DEFAULT_MAX_ENTRIES = 100;
const DEFAULT_FRESHNESS_MS = 30_000;

export interface ShareCollaboratorsScope {
	userId: string;
	ownerUserId: string | null;
	workspaceId: string;
	boardId: string;
}

export interface ShareCollaboratorsRefreshOptions {
	force?: boolean;
	suppressErrorStatus?: boolean;
}

interface CacheEntry {
	grants?: NotesShareGrant[];
	loadedAt: number;
	request?: { controller: AbortController; promise: Promise<void> };
}

interface CreateShareCollaboratorsDataControllerOptions {
	getScope: () => ShareCollaboratorsScope | null;
	listGrants: NotesShareGrantsClient["listGrants"];
	onCollaborators: (grants: NotesShareGrant[]) => void;
	onError: (error: unknown, options: ShareCollaboratorsRefreshOptions) => void;
	onScopeChange: () => void;
	maxEntries?: number;
	freshnessMs?: number;
	now?: () => number;
}

function getShareCollaboratorsScopeKey(scope: ShareCollaboratorsScope): string {
	return JSON.stringify([scope.userId, scope.ownerUserId, scope.workspaceId, scope.boardId]);
}

export function createShareCollaboratorsDataController({
	getScope,
	listGrants,
	onCollaborators,
	onError,
	onScopeChange,
	maxEntries = DEFAULT_MAX_ENTRIES,
	freshnessMs = DEFAULT_FRESHNESS_MS,
	now = Date.now,
}: CreateShareCollaboratorsDataControllerOptions) {
	if (!Number.isInteger(maxEntries) || maxEntries < 1 || !Number.isFinite(freshnessMs) || freshnessMs < 0) {
		throw new Error("Collaborator cache requires a positive entry limit and nonnegative freshness.");
	}
	const entries = new Map<string, CacheEntry>();
	let activeKey: string | null = null;
	let activeNamespace: string | null = null;

	const reset = (): void => {
		for (const entry of entries.values()) entry.request?.controller.abort();
		entries.clear();
		activeNamespace = null;
		if (activeKey !== null) {
			activeKey = null;
			onScopeChange();
			onCollaborators([]);
		}
	};

	const isCurrentScope = (scope: ShareCollaboratorsScope): boolean => {
		const current = getScope();
		return current !== null && getShareCollaboratorsScopeKey(current) === getShareCollaboratorsScopeKey(scope);
	};

	const refresh = (options: ShareCollaboratorsRefreshOptions = {}): Promise<void> => {
		const scope = getScope();
		if (!scope) {
			reset();
			return Promise.resolve();
		}
		const namespace = JSON.stringify([scope.userId, scope.ownerUserId, scope.workspaceId]);
		if (namespace !== activeNamespace) reset();
		activeNamespace = namespace;
		const key = getShareCollaboratorsScopeKey(scope);
		let entry = entries.get(key);
		const scopeChanged = activeKey !== key;
		activeKey = key;
		if (scopeChanged) {
			onScopeChange();
			onCollaborators(entry?.grants ?? []);
		}
		if (!entry) {
			entry = { loadedAt: 0 };
		}
		entries.delete(key);
		entries.set(key, entry);
		while (entries.size > maxEntries) {
			const oldestKey = entries.keys().next().value;
			if (oldestKey === undefined) break;
			entries.get(oldestKey)?.request?.controller.abort();
			entries.delete(oldestKey);
		}
		if (entry.request) return entry.request.promise;
		if (!options.force && entry.grants !== undefined && now() - entry.loadedAt < freshnessMs) {
			return Promise.resolve();
		}

		const pendingEntry = entry;
		const controller = new AbortController();
		const isValid = (): boolean => entries.get(key) === pendingEntry && !controller.signal.aborted;
		const canPublish = (): boolean => isValid() && activeKey === key && isCurrentScope(scope);
		const promise = Promise.resolve()
			.then(() => {
				controller.signal.throwIfAborted();
				return listGrants(scope, { signal: controller.signal });
			})
			.then((grants) => {
				if (!isValid()) return;
				pendingEntry.grants = grants;
				pendingEntry.loadedAt = now();
				if (canPublish()) onCollaborators(grants);
			})
			.catch((error: unknown) => {
				if (!isValid()) return;
				pendingEntry.grants = undefined;
				if (canPublish()) {
					onCollaborators([]);
					onError(error, options);
				}
			})
			.finally(() => {
				if (pendingEntry.request?.controller === controller) pendingEntry.request = undefined;
			});
		pendingEntry.request = { controller, promise };
		return promise;
	};

	return {
		refresh,
		isCurrentScope,
		invalidate: (scope: ShareCollaboratorsScope): void => {
			const key = getShareCollaboratorsScopeKey(scope);
			entries.get(key)?.request?.controller.abort();
			entries.delete(key);
		},
		reset,
	};
}
