import type { CanvasNoteHistoryContent } from "./history";
import type { CanvasItem, NoteItem } from "./model";
import type { CanvasStateController } from "./state";

interface NoteEditHistoryOptions {
	state: CanvasStateController;
	getScope: () => string | null;
	onChange: () => void;
}

export function createNoteEditHistoryController({ state, getScope, onChange }: NoteEditHistoryOptions) {
	let pending: {
		item: NoteItem; boardId: string; scope: string;
		before: CanvasNoteHistoryContent & { displacedItemYs: Map<string, number> };
		changed: boolean;
	} | null = null;
	const isCurrent = (): boolean => pending !== null && pending.scope === getScope() &&
		pending.boardId === state.currentBoard().id && state.currentBoard().items.includes(pending.item);
	const reset = (): void => { pending = null; onChange(); };
	const finish = (item?: NoteItem): void => {
		if (!pending || (item && item !== pending.item)) return;
		const current = pending;
		const valid = isCurrent();
		pending = null;
		if (valid) state.recordNoteEditHistory(current.boardId, current.item.id, current.before);
		onChange();
	};
	return {
		begin: (item: NoteItem): void => {
			if (pending?.item === item && isCurrent()) return;
			finish();
			const scope = getScope();
			if (!scope || !state.currentBoard().items.includes(item)) return;
			pending = {
				item, boardId: state.currentBoard().id, scope,
				before: { htmlContent: item.htmlContent, typingBold: item.typingBold, displacedItemYs: new Map() }, changed: false,
			};
		},
		trackItemMove: (item: CanvasItem): void => {
			if (!pending || !isCurrent() || !state.currentBoard().items.includes(item)) return;
			const positions = pending.before.displacedItemYs;
			if (!positions.has(item.id)) positions.set(item.id, item.y);
		},
		update: (item: NoteItem): void => {
			if (!pending || pending.item !== item) return;
			if (!isCurrent()) { reset(); return; }
			pending.changed = pending.before.htmlContent !== item.htmlContent || pending.before.typingBold !== item.typingBold ||
				state.currentBoard().items.some(candidate => pending?.before.displacedItemYs?.has(candidate.id) &&
					pending.before.displacedItemYs.get(candidate.id) !== candidate.y);
			onChange();
		},
		finish,
		checkpoint: (): void => {
			if (!pending) return;
			if (!isCurrent()) { reset(); return; }
			state.recordNoteEditHistory(pending.boardId, pending.item.id, pending.before);
			pending.before = { htmlContent: pending.item.htmlContent, typingBold: pending.item.typingBold, displacedItemYs: new Map() };
			pending.changed = false;
			onChange();
		},
		reset,
		sync: (): void => { if (pending && !isCurrent()) reset(); },
		hasActive: (): boolean => pending !== null,
		hasChanges: (): boolean => pending?.changed ?? false,
		hasTextChanges: (): boolean => pending !== null &&
			(pending.before.htmlContent !== pending.item.htmlContent || pending.before.typingBold !== pending.item.typingBold),
	};
}
