import { type Board, type CanvasItem, type ImageItem, type NoteItem } from "./model";

const NOTE_GROWTH_GAP = 12;

interface ItemBounds {
	item: CanvasItem;
	x: number;
	y: number;
	width: number;
	height: number;
}

interface NoteGrowthOptions {
	getBoard: () => Board;
	getScope: () => string | null;
	getSize: (item: CanvasItem) => { width: number; height: number };
	moveItem: (item: CanvasItem, y: number) => void;
	gap?: number;
}

type GrowingItem = NoteItem | ImageItem;

export function createNoteGrowthReflow({
	getBoard, getScope, getSize, moveItem, gap = NOTE_GROWTH_GAP,
}: NoteGrowthOptions) {
	let pending: { item: GrowingItem; board: Board; scope: string; bounds: ItemBounds } | null = null;
	const measure = (item: CanvasItem): ItemBounds => ({ item, x: item.x, y: item.y, ...getSize(item) });
	const getRoot = (item: GrowingItem, board: Board): CanvasItem => item.parentOrganizerId
		? board.items.find(candidate => candidate.type === "organizer" && candidate.id === item.parentOrganizerId) ?? item
		: item;
	const isCurrent = (): boolean => pending !== null && getScope() === pending.scope &&
		getBoard() === pending.board && pending.board.items.includes(pending.item) &&
		getRoot(pending.item, pending.board) === pending.bounds.item;

	return {
		begin(item: GrowingItem): void {
			const scope = getScope();
			const board = getBoard();
			if (pending?.item === item && isCurrent()) return;
			pending = scope && board.items.includes(item)
				? { item, board, scope, bounds: measure(getRoot(item, board)) }
				: null;
		},
		reflow(item: GrowingItem): boolean {
			if (!pending || pending.item !== item) return false;
			const { board, bounds: previous } = pending;
			if (!isCurrent()) {
				pending = null;
				return false;
			}
			const current = measure(previous.item);
			pending.bounds = current;
			if (current.y !== previous.y || current.height <= previous.height) return false;

			const organizers = new Set(board.items.filter(item => item.type === "organizer").map(item => item.id));
			const candidates = board.items.filter(item => item !== current.item &&
				!(item.type !== "organizer" && item.parentOrganizerId && organizers.has(item.parentOrganizerId)))
				.map(measure).sort((left, right) => left.y - right.y || left.item.id.localeCompare(right.item.id));
			// Original bounds retain downward ordering even when growth crosses several rows.
			const affected = [{ ...previous, width: current.width, bottom: current.y + current.height }];
			let changed = false;
			for (const candidate of candidates) {
				let y = candidate.y;
				for (const blocker of affected) {
					if (candidate.y >= blocker.y + blocker.height &&
						candidate.x < blocker.x + blocker.width && candidate.x + candidate.width > blocker.x) {
						y = Math.max(y, blocker.bottom + gap);
					}
				}
				if (y === candidate.y) continue;
				changed = true;
				moveItem(candidate.item, y);
				if (candidate.item.type === "organizer") {
					for (const child of board.items) {
						if (child.type !== "organizer" && child.parentOrganizerId === candidate.item.id) {
							moveItem(child, child.y + y - candidate.y);
						}
					}
				}
				affected.push({ ...candidate, bottom: y + candidate.height });
			}
			return changed;
		},
		finish(item: GrowingItem): void {
			if (pending?.item === item) pending = null;
		},
		sync(): void {
			if (pending && !isCurrent()) pending = null;
		},
		reset(): void { pending = null; },
	};
}
