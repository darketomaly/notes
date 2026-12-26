import type { CanvasNoteHistoryContent, CanvasTitleHistoryContent } from "./history";
import type { CanvasItem, ImageItem, NoteItem } from "./model";
import type { CanvasStateController } from "./state";

interface ItemEditHistoryOptions {
	state: CanvasStateController;
	getScope: () => string | null;
	onChange: () => void;
}

type EditSession =
	| { type: "note"; item: NoteItem; before: CanvasNoteHistoryContent }
	| { type: "title"; item: NoteItem | ImageItem; before: CanvasTitleHistoryContent };

export function createItemEditHistoryController({ state, getScope, onChange }: ItemEditHistoryOptions) {
	let pending: (EditSession & {
		boardId: string; scope: string; displacedItemYs: Map<string, number>; changed: boolean;
	}) | null = null;
	const isCurrent = (): boolean => pending !== null && pending.scope === getScope() &&
		pending.boardId === state.currentBoard().id && state.currentBoard().items.includes(pending.item);
	const hasContentChanges = (edit: EditSession): boolean => edit.type === "note"
		? edit.before.htmlContent !== edit.item.htmlContent || edit.before.typingBold !== edit.item.typingBold
		: edit.before.title !== edit.item.title;
	const record = (edit: NonNullable<typeof pending>): void => {
		if (edit.type === "note") state.recordNoteEditHistory(edit.boardId, edit.item.id, {
			...edit.before, displacedItemYs: edit.displacedItemYs,
		});
		else state.recordTitleEditHistory(edit.boardId, edit.item.id, {
			...edit.before, displacedItemYs: edit.displacedItemYs,
		});
	};
	const reset = (): void => { pending = null; onChange(); };
	const finish = (item?: NoteItem | ImageItem): void => {
		if (!pending || (item && item !== pending.item)) return;
		const current = pending;
		const valid = isCurrent();
		pending = null;
		if (valid) record(current);
		onChange();
	};
	const begin = (edit: EditSession): void => {
		if (pending?.item === edit.item && pending.type === edit.type && isCurrent()) return;
		finish();
		const scope = getScope();
		if (!scope || !state.currentBoard().items.includes(edit.item)) return;
		pending = {
			...edit, boardId: state.currentBoard().id, scope, displacedItemYs: new Map(), changed: false,
		};
	};
	return {
		begin: (item: NoteItem): void => begin({
			type: "note", item, before: { htmlContent: item.htmlContent, typingBold: item.typingBold },
		}),
		beginTitle: (item: NoteItem | ImageItem): void => begin({ type: "title", item, before: { title: item.title } }),
		trackItemMove: (item: CanvasItem): void => {
			if (!pending || !isCurrent() || !state.currentBoard().items.includes(item)) return;
			const positions = pending.displacedItemYs;
			if (!positions.has(item.id)) positions.set(item.id, item.y);
		},
		update: (item: NoteItem | ImageItem): void => {
			if (!pending || pending.item !== item) return;
			if (!isCurrent()) { reset(); return; }
			const edit = pending;
			edit.changed = hasContentChanges(edit) || state.currentBoard().items.some(candidate =>
				edit.displacedItemYs.has(candidate.id) && edit.displacedItemYs.get(candidate.id) !== candidate.y);
			onChange();
		},
		finish,
		checkpoint: (): void => {
			if (!pending) return;
			if (!isCurrent()) { reset(); return; }
			record(pending);
			if (pending.type === "note") pending.before = { htmlContent: pending.item.htmlContent, typingBold: pending.item.typingBold };
			else pending.before = { title: pending.item.title };
			pending.displacedItemYs.clear();
			pending.changed = false;
			onChange();
		},
		reset,
		sync: (): void => { if (pending && !isCurrent()) reset(); },
		hasActive: (): boolean => pending !== null,
		hasChanges: (): boolean => pending?.changed ?? false,
		hasTextChanges: (): boolean => pending?.type === "note" && hasContentChanges(pending),
	};
}
