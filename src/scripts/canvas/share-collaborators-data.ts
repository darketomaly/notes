import type { NotesEffectiveCollaborator } from "./sharing/effective-collaborators-contracts";
import type { NotesShareGrantsClient } from "./sharing/share-grants-client";
import type { Board } from "./model";
import {
	changedCollaboratorBoards, collaboratorDescendants, readCollaboratorBoardHierarchy,
	type CollaboratorBoardHierarchy,
} from "./share-collaborators-hierarchy";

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
	scope: ShareCollaboratorsScope;
	collaborators?: NotesEffectiveCollaborator[];
	loadedAt: number;
	request?: { controller: AbortController; promise: Promise<void> };
}

interface CreateShareCollaboratorsDataControllerOptions {
	getScope: () => ShareCollaboratorsScope | null;
	listCollaborators: NotesShareGrantsClient["listCollaborators"];
	getRootBoard?: () => Board;
	onCollaborators: (collaborators: NotesEffectiveCollaborator[]) => void;
	onError: (error: unknown, options: ShareCollaboratorsRefreshOptions) => void;
	onScopeChange: () => void;
	maxEntries?: number;
	freshnessMs?: number;
	now?: () => number;
}

function getShareCollaboratorsScopeKey(scope: ShareCollaboratorsScope): string {
	return JSON.stringify([scope.userId, scope.ownerUserId, scope.workspaceId, scope.boardId]);
}

function getNamespace(scope: ShareCollaboratorsScope): string {
	return JSON.stringify([scope.userId, scope.ownerUserId, scope.workspaceId]);
}

export function createShareCollaboratorsDataController({
	getScope,
	listCollaborators,
	getRootBoard,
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
	let hierarchy: CollaboratorBoardHierarchy | null = null;
	const blockedBoards = new Set<string>();
	let pendingHierarchyRevision: number | null = null;

	const reset = (): void => {
		for (const entry of entries.values()) entry.request?.controller.abort();
		entries.clear();
		activeNamespace = null;
		hierarchy = null;
		blockedBoards.clear();
		pendingHierarchyRevision = null;
		if (activeKey !== null) {
			activeKey = null;
			onScopeChange();
			onCollaborators([]);
		}
	};

	const ensureNamespace = (scope: ShareCollaboratorsScope): void => {
		const namespace = getNamespace(scope);
		if (namespace !== activeNamespace) reset();
		activeNamespace = namespace;
	};

	const invalidateEntries = (scope: ShareCollaboratorsScope, boards: ReadonlySet<string> | null): boolean => {
		let activeInvalidated = false;
		for (const [key, entry] of entries) {
			if (getNamespace(entry.scope) !== getNamespace(scope) || (boards && !boards.has(entry.scope.boardId))) continue;
			entry.request?.controller.abort();
			entries.delete(key);
			if (key === activeKey && isCurrentScope(entry.scope)) activeInvalidated = true;
		}
		if (activeInvalidated) onCollaborators([]);
		return activeInvalidated;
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
		ensureNamespace(scope);
		if (!hierarchy && getRootBoard) hierarchy = readCollaboratorBoardHierarchy(getRootBoard());
		const key = getShareCollaboratorsScopeKey(scope);
		let entry = entries.get(key);
		const scopeChanged = activeKey !== key;
		activeKey = key;
		if (scopeChanged) {
			onScopeChange();
			onCollaborators(entry?.collaborators ?? []);
		}
		if (blockedBoards.has(scope.boardId)) return Promise.resolve();
		if (!entry) {
			entry = { scope, loadedAt: 0 };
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
		if (!options.force && entry.collaborators !== undefined && now() - entry.loadedAt < freshnessMs) {
			return Promise.resolve();
		}

		const pendingEntry = entry;
		const controller = new AbortController();
		const isValid = (): boolean => entries.get(key) === pendingEntry && !controller.signal.aborted;
		const canPublish = (): boolean => isValid() && activeKey === key && isCurrentScope(scope);
		const promise = Promise.resolve()
			.then(() => {
				controller.signal.throwIfAborted();
				return listCollaborators(scope, { signal: controller.signal });
			})
			.then((collaborators) => {
				if (!isValid()) return;
				pendingEntry.collaborators = collaborators;
				pendingEntry.loadedAt = now();
				if (canPublish()) onCollaborators(collaborators);
			})
			.catch((error: unknown) => {
				if (!isValid()) return;
				pendingEntry.collaborators = undefined;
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
		getCollaborators: (scope: ShareCollaboratorsScope): NotesEffectiveCollaborator[] | undefined =>
			isCurrentScope(scope) ? entries.get(getShareCollaboratorsScopeKey(scope))?.collaborators : undefined,
		invalidateAffected: (scope: ShareCollaboratorsScope, grantingBoardId: string): boolean => {
			const current = getScope();
			const root = current && getNamespace(current) === getNamespace(scope) ? getRootBoard?.() : undefined;
			return invalidateEntries(scope, root ? collaboratorDescendants(root, grantingBoardId) : null);
		},
		observeHierarchy: (root: Board, pendingRevision?: number): boolean => {
			const scope = getScope();
			if (!scope) return false;
			ensureNamespace(scope);
			const next = readCollaboratorBoardHierarchy(root);
			const affected = hierarchy ? changedCollaboratorBoards(hierarchy, next) : new Set<string>();
			hierarchy = next;
			if (affected.size === 0) return false;
			invalidateEntries(scope, affected);
			if (pendingRevision !== undefined) {
				pendingHierarchyRevision = Math.max(pendingHierarchyRevision ?? 0, pendingRevision);
				for (const board of affected) blockedBoards.add(board);
			}
			return true;
		},
		acknowledgeHierarchy: (revision: number): boolean => {
			if (pendingHierarchyRevision === null || revision < pendingHierarchyRevision) return false;
			const activeWasBlocked = blockedBoards.has(getScope()?.boardId ?? "");
			blockedBoards.clear();
			pendingHierarchyRevision = null;
			return activeWasBlocked;
		},
		reset,
	};
}
