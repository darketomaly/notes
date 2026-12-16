export interface BoardNavigationTarget {
	ownerUserId: string | null;
	workspaceId: string;
	boardId: string | null;
	boardTitle?: string;
	effectiveRole?: "owner" | "editor" | "viewer";
}

interface BoardNavigationScope {
	userId: string;
	ownerUserId: string | null;
	workspaceId: string;
	key: string;
	signal: AbortSignal;
}

export function createBoardNavigation({
	getScope, canStart, finishEditing, navigateLive, flush, switchDocument, onBusyChange,
}: {
	getScope: () => BoardNavigationScope | null;
	canStart: () => boolean;
	finishEditing: () => void;
	navigateLive: (target: BoardNavigationTarget) => boolean;
	flush: () => Promise<void>;
	switchDocument: (target: BoardNavigationTarget) => Promise<void>;
	onBusyChange: (busy: boolean) => void;
}) {
	let busy = false;
	return {
		navigate: async (target: BoardNavigationTarget): Promise<void> => {
			const scope = getScope();
			if (!scope) throw new Error("Please log in before opening a board.");
			if (busy || !canStart()) throw new Error("Finish the current editing or canvas interaction before opening another board.");
			scope.signal.throwIfAborted();
			finishEditing();
			const sameDocument = scope.workspaceId === target.workspaceId &&
				(scope.ownerUserId ?? scope.userId) === (target.ownerUserId ?? scope.userId);
			if (sameDocument && navigateLive(target)) return;
			busy = true;
			onBusyChange(true);
			try {
				await flush();
				scope.signal.throwIfAborted();
				if (getScope()?.key !== scope.key) throw new Error("Your account or board changed before navigation. Open Boards again.");
				await switchDocument(target);
				if (getScope()?.userId !== scope.userId) throw new Error("Your account changed while opening the board.");
			} finally {
				busy = false;
				onBusyChange(false);
			}
		},
	};
}
