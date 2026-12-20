export interface ReadableBoardAncestor {
	boardId: string;
	boardTitle: string;
}

export function parseReadableBoardAncestors(value: unknown, scopeBoardId: string | null): ReadableBoardAncestor[] | null {
	if (!Array.isArray(value) || !scopeBoardId) return null;
	const ancestors: ReadableBoardAncestor[] = [];
	const seen = new Set([scopeBoardId]);
	for (const entry of value) {
		if (typeof entry !== "object" || entry === null || !("boardId" in entry) || !("boardTitle" in entry) ||
			typeof entry.boardId !== "string" || !/^[A-Za-z0-9._-]{1,128}$/.test(entry.boardId) ||
			typeof entry.boardTitle !== "string" || !entry.boardTitle.trim() || seen.has(entry.boardId)) return null;
		seen.add(entry.boardId);
		ancestors.push({ boardId: entry.boardId, boardTitle: entry.boardTitle.trim() });
	}
	return ancestors;
}

export function renderCanvasBreadcrumbs({
	element, boardPath, ancestors, onNavigateLive, onNavigateAncestor,
}: {
	element: HTMLElement;
	boardPath: readonly { id: string; title: string }[];
	ancestors: readonly ReadableBoardAncestor[];
	onNavigateLive: (index: number) => void;
	onNavigateAncestor: (board: ReadableBoardAncestor) => void;
}): void {
	element.replaceChildren();
	const path = [
		...ancestors.map(board => ({ id: board.boardId, title: board.boardTitle, index: null, ancestor: board })),
		...boardPath.map((board, index) => ({ id: board.id, title: board.title, index, ancestor: null })),
	];
	for (let index = 0; index < path.length; index += 1) {
		const board = path[index];
		if (index > 0) {
			const separator = document.createElement("span");
			separator.className = "breadcrumbs-separator";
			separator.textContent = "/";
			element.appendChild(separator);
		}
		if (index === path.length - 1) {
			const current = document.createElement("span");
			current.className = "breadcrumbs-current";
			current.textContent = board.title;
			current.dataset.tooltip = board.title;
			element.appendChild(current);
			continue;
		}
		const link = document.createElement("button");
		link.type = "button";
		link.className = "breadcrumbs-link";
		link.dataset.boardId = board.id;
		link.textContent = board.title;
		link.dataset.tooltip = board.title;
		link.setAttribute("aria-label", `Go to ${board.title}`);
		link.addEventListener("click", () => {
			if (board.ancestor) onNavigateAncestor(board.ancestor);
			else if (board.index !== null) onNavigateLive(board.index);
		});
		element.appendChild(link);
	}
	element.scrollLeft = element.scrollWidth;
}
