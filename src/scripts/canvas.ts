import interact from "interactjs";
import {
	DRAG_SNAP_RELEASE_DISTANCE,
	DRAG_SNAP_DISTANCE,
	GROUP_WIDTH,
	NOTE_HEIGHT,
	NOTE_WIDTH,
	ORGANIZER_BODY_INSET,
	ORGANIZER_GRID_SIZE,
	ORGANIZER_HEADER_HEIGHT,
	SVG_NS,
	createBoard,
	createId,
	getItemFallbackSize,
	type Board,
	type CanvasItem,
	type ContainableItem,
	type GroupItem,
	type ImageItem,
	type NoteItem,
	type OrganizerItem,
	type Point,
} from "./canvas/model";
import {
	getOrganizerVerticalInsertIndex,
	getOrganizerBodyBounds as getOrganizerBodyBoundsImpl,
	isContainableItem,
	layoutOrganizerItems as layoutOrganizerItemsImpl,
	moveContainedItemToOrganizerIndex,
	resolveOrganizerForPoint as resolveOrganizerForPointImpl,
	type OrganizerContainedItemBounds,
} from "./canvas/organizer-layout";
import {
	moveItemsToBoard,
	moveItemsToGroupBoard,
	previewBoardTransfer,
	previewGroupBoardTransfer,
	resolveGroupForPoint as resolveGroupForPointImpl,
} from "./canvas/group-drop";
import {
	getClosestEdgeAnchor,
	getElementCenter,
	renderConnectionsLayer,
} from "./canvas/connections";
import {
	createNoteItemElement,
	disposeNoteItemElement,
	editNoteItemElement,
	finishNoteEditor,
	type NoteItemRenderDeps,
} from "./canvas/items/note";
import {
	createGroupItemElement,
	type GroupItemRenderDeps,
} from "./canvas/items/group";
import {
	createOrganizerItemElement,
	type OrganizerItemRenderDeps,
} from "./canvas/items/organizer";
import {
	createImageItemElement,
} from "./canvas/items/image";
import { createCanvasContextMenu } from "./canvas/context-menu";
import { createCanvasChromeControls } from "./canvas/chrome-controls";
import { createItemCommandControls } from "./canvas/item-command-controls";
import { resizeCanvasItem } from "./canvas/items/resize";
import { createCanvasChromeLayout } from "./canvas/chrome-layout";
import { createCanvasItemRendering } from "./canvas/item-rendering";
import { createCanvasRemoteContentController } from "./canvas/remote-content";
import { updateCanvasItemPresentation } from "./canvas/items/presentation";
import { syncNoteChecklistAccess } from "./canvas/items/note-checklists";
import { createCameraControls } from "./canvas/interactions/camera-controls";
import { createCanvasCursorControls } from "./canvas/interactions/cursor-controls";
import { CANVAS_THEMES, DEFAULT_CANVAS_THEME } from "./canvas/themes";
import { createCanvasThemeControls } from "./canvas/theme-controls";
import { createCanvasThemePickerControls } from "./canvas/theme-picker-controls";
import {
	createCanvasScrollbarsControls,
	type CanvasScrollbarsControls,
} from "./canvas/interactions/scrollbar-controls";
import { createSelectionControls } from "./canvas/interactions/selection-controls";
import { createCanvasSelectionMode } from "./canvas/interactions/selection-mode";
import { createZoomIndicatorControls } from "./canvas/interactions/zoom-indicator-controls";
import { createCanvasCameraSession } from "./canvas/interactions/camera-session";
import { createCanvasTouchControls } from "./canvas/interactions/touch-controls";
import { attachCanvasTouchChrome, type CanvasTouchSurface } from "./canvas/interactions/touch-surfaces";
import { attachTouchStructuralActions, createTouchStructuralGestures } from "./canvas/interactions/touch-structural";
import {
	setupKeyboardShortcuts,
	type EditableRenameTarget,
} from "./canvas/keyboard-shortcuts";
import { createCanvasAutosaveController } from "./canvas/autosave";
import { createNotesAssetsClient } from "./canvas/assets/client";
import { createCanvasAssetUploadControls } from "./canvas/assets/upload-controls";
import { createCanvasAssetRendering } from "./canvas/assets/rendering";
import { initialImageSize } from "./canvas/assets/files";
import type { NotesAssetScope } from "./canvas/assets/contracts";
import { createCanvasCloudConflictApplyController } from "./canvas/cloud-conflict-apply";
import {
	createAuthAwareCanvasDocumentPersistenceAdapter,
	createCanvasCloudDocumentPersistenceAdapter,
	createDeniedCanvasDocumentAccessState,
	createCanvasCloudSessionClient,
	CanvasCloudAuthError,
	CanvasCloudConflictError,
	type CanvasDocumentLoadSource,
	type CanvasDocumentAccessState,
	type CanvasCloudSessionClient,
	type CanvasCloudSession,
} from "./canvas/cloud-persistence";
import { createDevelopmentCanvasDocumentPersistenceAdapter } from "./canvas/persistence";
import { isCanvasDevelopmentEnvironment } from "./canvas/development-origin";
import {
	createCanvasDocumentSnapshot,
	type CanvasDocument,
} from "./canvas/document";
import { createItemActions } from "./canvas/item-actions";
import { resolveBoardPathById } from "./canvas/history";
import { createCanvasPermissionsController } from "./canvas/permissions";
import { createCanvasStateController } from "./canvas/state";
import { createCanvasTabSyncController } from "./canvas/tab-sync";
import { createCanvasTabSyncStatusController } from "./canvas/tab-sync-status";
import { createCanvasSaveStatusController } from "./canvas/save-status";
import { createCanvasRecoveryDocument, downloadCanvasRecoveryDocument } from "./canvas/recovery";
import { createTextToolbarController } from "./canvas/text-toolbar";
import { createEditingControls } from "./canvas/editing-controls";
import { createNoteEditHistoryController } from "./canvas/note-edit-history";
import { createNoteGrowthReflow } from "./canvas/note-growth";
import { createShareInviteControls } from "./canvas/share-invite-controls";
import { createShareLinkControls } from "./canvas/share-link-controls";
import { createCanvasTooltipControls } from "./canvas/tooltips";
import { createAccessibleBoardsClient } from "./canvas/boards/client";
import { collectLiveBoards } from "./canvas/boards/live";
import { createBoardPickerControls } from "./canvas/board-picker-controls";
import { createBoardNavigation, type BoardNavigationTarget } from "./canvas/board-navigation";
import { renderCanvasBreadcrumbs } from "./canvas/board-breadcrumbs";
import { createCanvasStatusPillController } from "./canvas/status-pill";
import { createNotesUserSuggestionsClient } from "./canvas/sharing/user-suggestions-client";
import {
	mapEffectiveCollaborator,
	createShareCollaboratorsController,
} from "./canvas/share-collaborators";
import { createShareCollaboratorPopoverControls } from "./canvas/share-collaborator-popover-controls";
import {
	createShareCollaboratorsDataController,
	type ShareCollaboratorsScope,
	type ShareCollaboratorsRefreshOptions,
} from "./canvas/share-collaborators-data";
import {
	createCanvasUrlStateController,
	normalizeBoardId,
} from "./canvas/url-state";
import { createCanvasAccessStateUiController } from "./canvas/access-state-ui";
import {
	NotesShareGrantsAuthError,
	NotesShareGrantsRequestError,
	createNotesShareGrantsClient,
} from "./canvas/sharing/share-grants-client";
import {
	NotesBoardLinkResolverRequestError,
	createNotesBoardLinkResolverClient,
} from "./canvas/sharing/board-link-resolver-client";

interface ConnectionDraft {
	fixedItemId: string;
	scope: string;
}

interface DragPointerLikeEvent {
	clientX?: number;
	clientY?: number;
	client?: {
		x?: number;
		y?: number;
	};
}

interface DomRefs {
	canvas: HTMLElement;
	itemsLayer: HTMLElement;
	verticalScrollbar: HTMLElement;
	verticalScrollbarThumb: HTMLElement;
	horizontalScrollbar: HTMLElement;
	horizontalScrollbarThumb: HTMLElement;
	zoomIndicator: HTMLElement;
	sourceStatus: HTMLElement;
	tabSyncStatus: HTMLElement;
	saveStatus: HTMLElement;
	zoomMenu: HTMLElement;
	zoomResetAction: HTMLButtonElement;
	zoomCenterAction: HTMLButtonElement;
	contextMenu: HTMLElement;
	createNoteAction: HTMLButtonElement;
	createGroupAction: HTMLButtonElement;
	createOrganizerAction: HTMLButtonElement;
	createImageAction: HTMLButtonElement;
	renameGroupAction: HTMLButtonElement;
	renameOrganizerAction: HTMLButtonElement;
	replaceGroupBgAction: HTMLButtonElement;
	deleteGroupAction: HTMLButtonElement;
	deleteOrganizerAction: HTMLButtonElement;
	connectNoteAction: HTMLButtonElement;
	deleteImageAction: HTMLButtonElement;
	deleteConnectionAction: HTMLButtonElement;
	deleteNoteAction: HTMLButtonElement;
	duplicateSelectionAction: HTMLButtonElement;
	deleteSelectionAction: HTMLButtonElement;
	boardBreadcrumbs: HTMLElement;
	homeAction: HTMLButtonElement;
	noAccessState: HTMLElement;
	noAccessTitle: HTMLElement;
	noAccessDescription: HTMLElement;
	noAccessHomeAction: HTMLButtonElement;
	shareToolbar: HTMLElement;
	shareCollaborators: HTMLElement;
	shareLinkButton: HTMLButtonElement;
	shareInviteButton: HTMLButtonElement;
	shareInvitePopover: HTMLElement;
	shareInviteTokenInput: HTMLElement;
	shareInviteChips: HTMLElement;
	shareInviteInput: HTMLInputElement;
	shareInviteSuggestions: HTMLElement;
	shareInviteFeedback: HTMLElement;
	shareInviteSubmitAction: HTMLButtonElement;
	shareInviteCancelAction: HTMLButtonElement;
	shareCollaboratorPopover: HTMLElement;
	shareCollaboratorProfileAvatar: HTMLImageElement;
	shareCollaboratorProfileFallback: HTMLElement;
	shareCollaboratorUsername: HTMLElement;
	shareCollaboratorSources: HTMLElement;
	shareCollaboratorFeedback: HTMLElement;
	connectionsCameraLayer: SVGGElement;
	connectionsPermanent: SVGGElement;
	connectionPreview: SVGLineElement;
	textToolbar: HTMLElement;
	boldAction: HTMLButtonElement;
	textColorAction: HTMLButtonElement;
	textColorPicker: HTMLElement;
	textListControl: HTMLElement;
	textListAction: HTMLButtonElement;
	textListMenuAction: HTMLButtonElement;
	textListMenu: HTMLElement;
	editingDoneAction: HTMLButtonElement;
}

const GROUP_FEED_ANIMATION_MS = 230;
const GROUP_FEED_PUNCH_MS = 280;
const AUTH_STATE_REFRESH_INTERVAL_MS = 5_000;
const SESSION_UNAVAILABLE_CONTEXT_KEY = "session-unavailable";
const STATUS_PILL_HIDE_DELAY_MS = 2_000;
const DEFAULT_SHARE_WORKSPACE_ID = "default";

export function initCanvas(): void {
	const canvas = document.getElementById("canvas");
	const itemsLayer = document.getElementById("canvas-items-layer");
	const verticalScrollbar = document.getElementById("canvas-vertical-scrollbar");
	const verticalScrollbarThumb = document.getElementById("canvas-vertical-scrollbar-thumb");
	const horizontalScrollbar = document.getElementById("canvas-horizontal-scrollbar");
	const horizontalScrollbarThumb = document.getElementById("canvas-horizontal-scrollbar-thumb");
	const zoomIndicator = document.getElementById("zoom-indicator");
	const sourceStatus = document.getElementById("canvas-source-status");
	const tabSyncStatus = document.getElementById("canvas-tab-sync-status");
	const saveStatus = document.getElementById("canvas-save-status");
	const zoomMenu = document.getElementById("zoom-menu");
	const zoomResetAction = document.getElementById("zoom-reset-action");
	const zoomCenterAction = document.getElementById("zoom-center-action");
	const contextMenu = document.getElementById("context-menu");
	const createNoteAction = document.getElementById("create-note-action");
	const createGroupAction = document.getElementById("create-group-action");
	const createOrganizerAction = document.getElementById("create-organizer-action");
	const createImageAction = document.getElementById("create-image-action");
	const renameGroupAction = document.getElementById("rename-group-action");
	const renameOrganizerAction = document.getElementById("rename-organizer-action");
	const replaceGroupBgAction = document.getElementById("replace-group-bg-action");
	const deleteGroupAction = document.getElementById("delete-group-action");
	const deleteOrganizerAction = document.getElementById("delete-organizer-action");
	const connectNoteAction = document.getElementById("connect-note-action");
	const deleteImageAction = document.getElementById("delete-image-action");
	const deleteConnectionAction = document.getElementById("delete-connection-action");
	const deleteNoteAction = document.getElementById("delete-note-action");
	const duplicateSelectionAction = document.getElementById("duplicate-selection-action");
	const deleteSelectionAction = document.getElementById("delete-selection-action");
	const boardBreadcrumbs = document.getElementById("board-breadcrumbs");
	const homeAction = document.getElementById("canvas-home-action");
	const noAccessState = document.getElementById("canvas-no-access-state");
	const noAccessTitle = document.getElementById("canvas-no-access-title");
	const noAccessDescription = document.getElementById("canvas-no-access-description");
	const noAccessHomeAction = document.getElementById("canvas-no-access-home-action");
	const shareToolbar = document.getElementById("share-toolbar");
	const shareCollaborators = document.getElementById("share-collaborators");
	const shareRoster = document.getElementById("share-roster-popover");
	const shareLinkButton = document.getElementById("share-link-button");
	const shareInviteButton = document.getElementById("share-invite-button");
	const shareInvitePopover = document.getElementById("share-invite-popover");
	const shareInviteTokenInput = document.getElementById("share-invite-token-input");
	const shareInviteChips = document.getElementById("share-invite-chips");
	const shareInviteInput = document.getElementById("share-invite-input");
	const shareInviteSuggestions = document.getElementById("share-invite-suggestions");
	const shareInviteFeedback = document.getElementById("share-invite-feedback");
	const shareInviteSubmitAction = document.getElementById("share-invite-submit-action");
	const shareInviteCancelAction = document.getElementById("share-invite-cancel-action");
	const shareCollaboratorPopover = document.getElementById("share-collaborator-popover");
	const shareCollaboratorProfileAvatar = document.getElementById("share-collaborator-profile-avatar");
	const shareCollaboratorProfileFallback = document.getElementById("share-collaborator-profile-fallback");
	const shareCollaboratorUsername = document.getElementById("share-collaborator-username");
	const shareCollaboratorSources = document.getElementById("share-collaborator-access-sources");
	const shareCollaboratorFeedback = document.getElementById("share-collaborator-feedback");
	const connectionsCameraLayer = document.getElementById("connections-camera-layer");
	const connectionsPermanent = document.getElementById("connections-permanent");
	const connectionPreview = document.getElementById("connection-preview");
	const textToolbar = document.getElementById("text-toolbar");
	const boldAction = document.getElementById("bold-action");
	const textColorAction = document.getElementById("text-color-action");
	const textColorPicker = document.getElementById("text-color-picker");
	const textListControl = document.getElementById("text-list-control");
	const textListAction = document.getElementById("text-list-action");
	const textListMenuAction = document.getElementById("text-list-menu-action");
	const textListMenu = document.getElementById("text-list-menu");
	const editingDoneAction = document.getElementById("editing-done-action");

	if (
		!(canvas instanceof HTMLElement) ||
		!(itemsLayer instanceof HTMLElement) ||
		!(verticalScrollbar instanceof HTMLElement) ||
		!(verticalScrollbarThumb instanceof HTMLElement) ||
		!(horizontalScrollbar instanceof HTMLElement) ||
		!(horizontalScrollbarThumb instanceof HTMLElement) ||
		!(zoomIndicator instanceof HTMLElement) ||
		!(sourceStatus instanceof HTMLElement) ||
		!(tabSyncStatus instanceof HTMLElement) ||
		!(saveStatus instanceof HTMLElement) ||
		!(zoomMenu instanceof HTMLElement) ||
		!(zoomResetAction instanceof HTMLButtonElement) ||
		!(zoomCenterAction instanceof HTMLButtonElement) ||
		!(contextMenu instanceof HTMLElement) ||
		!(createNoteAction instanceof HTMLButtonElement) ||
		!(createGroupAction instanceof HTMLButtonElement) ||
		!(createOrganizerAction instanceof HTMLButtonElement) ||
		!(createImageAction instanceof HTMLButtonElement) ||
		!(renameGroupAction instanceof HTMLButtonElement) ||
		!(renameOrganizerAction instanceof HTMLButtonElement) ||
		!(replaceGroupBgAction instanceof HTMLButtonElement) ||
		!(deleteGroupAction instanceof HTMLButtonElement) ||
		!(deleteOrganizerAction instanceof HTMLButtonElement) ||
		!(connectNoteAction instanceof HTMLButtonElement) ||
		!(deleteImageAction instanceof HTMLButtonElement) ||
		!(deleteConnectionAction instanceof HTMLButtonElement) ||
		!(deleteNoteAction instanceof HTMLButtonElement) ||
		!(duplicateSelectionAction instanceof HTMLButtonElement) ||
		!(deleteSelectionAction instanceof HTMLButtonElement) ||
		!(boardBreadcrumbs instanceof HTMLElement) ||
		!(homeAction instanceof HTMLButtonElement) ||
		!(noAccessState instanceof HTMLElement) ||
		!(noAccessTitle instanceof HTMLElement) ||
		!(noAccessDescription instanceof HTMLElement) ||
		!(noAccessHomeAction instanceof HTMLButtonElement) ||
		!(shareToolbar instanceof HTMLElement) ||
		!(shareCollaborators instanceof HTMLElement) ||
		!(shareRoster instanceof HTMLElement) ||
		!(shareLinkButton instanceof HTMLButtonElement) ||
		!(shareInviteButton instanceof HTMLButtonElement) ||
		!(shareInvitePopover instanceof HTMLElement) ||
		!(shareInviteTokenInput instanceof HTMLElement) ||
		!(shareInviteChips instanceof HTMLElement) ||
		!(shareInviteInput instanceof HTMLInputElement) ||
		!(shareInviteSuggestions instanceof HTMLElement) ||
		!(shareInviteFeedback instanceof HTMLElement) ||
		!(shareInviteSubmitAction instanceof HTMLButtonElement) ||
		!(shareInviteCancelAction instanceof HTMLButtonElement) ||
		!(shareCollaboratorPopover instanceof HTMLElement) ||
		!(shareCollaboratorProfileAvatar instanceof HTMLImageElement) ||
		!(shareCollaboratorProfileFallback instanceof HTMLElement) ||
		!(shareCollaboratorUsername instanceof HTMLElement) ||
		!(shareCollaboratorSources instanceof HTMLElement) ||
		!(shareCollaboratorFeedback instanceof HTMLElement) ||
		!(connectionsCameraLayer instanceof SVGGElement) ||
		!(connectionsPermanent instanceof SVGGElement) ||
		!(connectionPreview instanceof SVGLineElement) ||
		!(textToolbar instanceof HTMLElement) ||
		!(boldAction instanceof HTMLButtonElement) ||
		!(textColorAction instanceof HTMLButtonElement) ||
		!(textColorPicker instanceof HTMLElement) ||
		!(textListControl instanceof HTMLElement) ||
		!(textListAction instanceof HTMLButtonElement) ||
		!(textListMenuAction instanceof HTMLButtonElement) ||
		!(textListMenu instanceof HTMLElement) ||
		!(editingDoneAction instanceof HTMLButtonElement)
	) {
		return;
	}

	if (canvas.dataset.initialized === "true") {
		return;
	}
	canvas.dataset.initialized = "true";

	const dom: DomRefs = {
		canvas,
		itemsLayer,
		verticalScrollbar,
		verticalScrollbarThumb,
		horizontalScrollbar,
		horizontalScrollbarThumb,
		zoomIndicator,
		sourceStatus,
		tabSyncStatus,
		saveStatus,
		zoomMenu,
		zoomResetAction,
		zoomCenterAction,
		contextMenu,
		createNoteAction,
		createGroupAction,
		createOrganizerAction,
		createImageAction,
		renameGroupAction,
		renameOrganizerAction,
		replaceGroupBgAction,
		deleteGroupAction,
		deleteOrganizerAction,
		connectNoteAction,
		deleteImageAction,
		deleteConnectionAction,
		deleteNoteAction,
		duplicateSelectionAction,
		deleteSelectionAction,
		boardBreadcrumbs,
		homeAction,
		noAccessState,
		noAccessTitle,
		noAccessDescription,
		noAccessHomeAction,
		shareToolbar,
		shareCollaborators,
		shareLinkButton,
		shareInviteButton,
		shareInvitePopover,
		shareInviteTokenInput,
		shareInviteChips,
		shareInviteInput,
		shareInviteSuggestions,
		shareInviteFeedback,
		shareInviteSubmitAction,
		shareInviteCancelAction,
		shareCollaboratorPopover,
		shareCollaboratorProfileAvatar,
		shareCollaboratorProfileFallback,
		shareCollaboratorUsername,
		shareCollaboratorSources,
		shareCollaboratorFeedback,
		connectionsCameraLayer,
		connectionsPermanent,
		connectionPreview,
		textToolbar,
		boldAction,
		textColorAction,
		textColorPicker,
		textListControl,
		textListAction,
		textListMenuAction,
		textListMenu,
		editingDoneAction,
	};

	const noteElements = new Map<string, HTMLElement>();
	const tabSyncStatusController = createCanvasTabSyncStatusController(dom.tabSyncStatus);
	const saveStatusController = createCanvasSaveStatusController({
		element: dom.saveStatus,
		isDirty: () => Boolean(autosaveController?.getState().dirty),
		onRetry: async () => {
			if (!canEditCurrentBoard()) throw new CanvasCloudAuthError("Saving requires current edit access.");
			const scopeKey = getTabSyncScopeKey();
			await autosaveController?.retry(async () => {
				await loadCommittedDocumentForCurrentScope(true);
				if (scopeKey !== getTabSyncScopeKey() || !canEditCurrentBoard()) {
					throw new CanvasCloudAuthError("Save recovery requires verified access to the same document.");
				}
			});
		},
		onRecover: () => {
			if (!canEditCurrentBoard() || !autosaveController?.getState().dirty) {
				throw new CanvasCloudAuthError("Notes recovery requires current access and pending changes.");
			}
			downloadCanvasRecoveryDocument(createCanvasRecoveryDocument(
				canvasState.createDocumentSnapshot(), canReadBoardById,
			));
		},
		onActionError: (error, action) => {
			if (action === "retry") {
				reportCanvasSaveError(error);
				return;
			}
			console.error("Failed to download canvas recovery notes.", error);
			if (permissionsController.canReadDocument()) {
				statusPillController.show({
					message: "Could not download your recovery copy. Pending notes remain in this page.",
					tone: "error", icon: "cross",
				});
			}
		},
	});
	const itemElements = new Map<string, HTMLElement>();
	let connectionDraft: ConnectionDraft | null = null;
	let connectionPreviewMousePoint: Point | null = null;
	let chromeControls: ReturnType<typeof createCanvasChromeControls> | null = null;
	let selectionMode: ReturnType<typeof createCanvasSelectionMode> | null = null;
	let itemCommandControls: ReturnType<typeof createItemCommandControls> | null = null;
	let boardPickerControls: ReturnType<typeof createBoardPickerControls> | null = null;
	let themePickerControls: ReturnType<typeof createCanvasThemePickerControls> | null = null;
	const selectionControls = createSelectionControls({ canvas: dom.canvas, onDidChange: () => {
		chromeControls?.refresh();
		selectionMode?.refresh();
	} });
	const selectedItemIds = selectionControls.selectedItemIds;
	let lastPointerClientPoint: Point | null = null;
	let suppressNextCanvasClick = false;
	let activeDropTargetOrganizerId: string | null = null;
	let activeDropTargetGroupId: string | null = null;
	let activeDropTargetBreadcrumbBoardId: string | null = null;
	let activeOrganizerInsertPreview: {
		organizerId: string;
		insertIndex: number;
		leftWorld: number;
		rightWorld: number;
		lineWorldY: number;
	} | null = null;
	const organizerInsertGuide = document.createElement("div");
	organizerInsertGuide.className = "organizer-insert-guide";
	organizerInsertGuide.hidden = true;
	dom.canvas.appendChild(organizerInsertGuide);
	let scrollbarsControlsRef: CanvasScrollbarsControls | null = null;
	let zoomIndicatorControlsRef: ReturnType<typeof createZoomIndicatorControls> | null = null;
	let touchControls: ReturnType<typeof createCanvasTouchControls> | null = null;
	const cursorControls = createCanvasCursorControls(dom.canvas);
	let editingControls: ReturnType<typeof createEditingControls> | null = null;
	let noteEditHistory: ReturnType<typeof createNoteEditHistoryController> | null = null;
	const finishInlineEditing = (editor: HTMLElement): void => { editor.blur(); finishNoteEditor(editor); };
	const textToolbarController = createTextToolbarController({
		canvas: dom.canvas,
		textToolbar: dom.textToolbar,
		boldAction: dom.boldAction,
		colorAction: dom.textColorAction,
		colorPicker: dom.textColorPicker,
		listAction: dom.textListAction,
		listMenuAction: dom.textListMenuAction,
		listMenu: dom.textListMenu,
		canFormat: () => canEditCurrentBoard() && !editingControls?.isComposing(),
		getScope: getInteractionScope,
		finishEditing: finishInlineEditing,
		onFormatError: error => {
			console.error("Failed to format note text.", error);
			statusPillController.show({ message: error.message, tone: "error", icon: "cross" });
		},
	});
	const cameraControls = createCameraControls({
		canvas: dom.canvas,
		itemsLayer: dom.itemsLayer,
		connectionsCameraLayer: dom.connectionsCameraLayer,
		onChange: (camera) => {
			editingControls?.suspendReveal();
			cameraSession.rememberCamera(camera);
		},
		onTransform: () => {
			textToolbarController.repositionActive();
			scrollbarsControlsRef?.scheduleRefresh();
			zoomIndicatorControlsRef?.refresh();
			refreshOrganizerInsertGuide();
			editingControls?.refreshViewport();
		},
	});
	let isApplyingRemoteDocument = false;
	const activeHistoryTransactions = new Set<number>();
	let autosaveController: ReturnType<typeof createCanvasAutosaveController> | null = null;
	let assetUploadControls: ReturnType<typeof createCanvasAssetUploadControls> | null = null;
	let assetRendering: ReturnType<typeof createCanvasAssetRendering> | null = null;
	let tabSyncController: ReturnType<typeof createCanvasTabSyncController> | null = null;
	let lastLoadedDocumentSource: CanvasDocumentLoadSource | null = null;
	const sessionClient = createCanvasCloudSessionClient();
	const isLocalDevelopmentMode = isCanvasDevelopmentEnvironment();
	const persistenceSessionClient: CanvasCloudSessionClient = isLocalDevelopmentMode
		? {
				getSession: async () => ({ authenticated: true, userId: "localhost-development" }),
			}
		: sessionClient;
	const permissionsController = createCanvasPermissionsController();
	let pendingBoardIdFromUrl: string | null = null;
	let isApplyingBoardIdFromUrl = false;
	let isBoardIdFromUrlApplyScheduled = false;
	const resolvePersistenceContext = (
		context: { workspaceId: string | null; ownerUserId: string | null },
	): { workspaceId: string; ownerUserId: string | null } => {
		const normalizedWorkspaceId = context.workspaceId?.trim() ?? "";
		return {
			workspaceId:
				normalizedWorkspaceId.length > 0
					? normalizedWorkspaceId
					: DEFAULT_SHARE_WORKSPACE_ID,
			ownerUserId: context.ownerUserId,
		};
	};
	const urlStateController = createCanvasUrlStateController({
		onExternalBoardRequest: (boardId) => {
			const normalizedBoardId = normalizeBoardId(boardId);
			if (!normalizedBoardId) {
				return;
			}
			pendingBoardIdFromUrl = normalizedBoardId;
			scheduleBoardIdFromUrlApply();
		},
	});
	pendingBoardIdFromUrl = urlStateController.getInitialBoardId();
	let activePersistenceContext = resolvePersistenceContext(
		{ workspaceId: DEFAULT_SHARE_WORKSPACE_ID, ownerUserId: null },
	);
	let authenticatedSessionUserId: string | null = null;
	let verifiedDirectoryUserId: string | null = null;
	const getTabSyncScopeKey = (): string => {
		const ownerScope = activePersistenceContext.ownerUserId ?? "self";
		return `${activePersistenceContext.workspaceId}:${authenticatedSessionUserId ?? "signed-out"}:${ownerScope}`;
	};
	const normalizeUserIdForComparison = (
		value: string | number | null | undefined,
	): string | null => {
		if (typeof value === "number" && Number.isFinite(value)) {
			const normalized = String(Math.trunc(value)).trim();
			return normalized.length > 0 ? normalized : null;
		}
		if (typeof value === "string") {
			const normalized = value.trim();
			return normalized.length > 0 ? normalized : null;
		}
		return null;
	};
	const resolveSessionUserId = (session: CanvasCloudSession): string | null =>
		normalizeUserIdForComparison(session.userId);
	const hasExternalOwnerContext = (): boolean => {
		const ownerUserId = normalizeUserIdForComparison(activePersistenceContext.ownerUserId);
		if (!ownerUserId) {
			return false;
		}
		if (!authenticatedSessionUserId) {
			return true;
		}
		return ownerUserId !== authenticatedSessionUserId;
	};
	const cameraSession = createCanvasCameraSession({
		getScope: () => {
			const userId = authenticatedSessionUserId;
			if (!userId || !permissionsController.canReadDocument()) return null;
			const rootBoard = canvasState.getBoardStack()[0];
			const boardId = canvasState.currentBoard().id;
			if (!rootBoard || !permissionsController.canReadBoard(rootBoard, boardId)) return null;
			return {
				userId, ownerUserId: activePersistenceContext.ownerUserId ?? userId,
				workspaceId: activePersistenceContext.workspaceId, rootBoardId: rootBoard.id, boardId,
			};
		},
	});
	const canvasState = createCanvasStateController({
		selectedItemIds,
		onWillNavigate: () => {
			if (noteEditHistory?.hasActive()) {
				if (editingControls?.isComposing()) noteEditHistory.checkpoint();
				else textToolbarController.blurActiveEditor();
			}
		},
		onDidApplyHistory: () => {
			clearConnectionPreview();
			renderBoard();
		},
		getCameraState: () => cameraControls.getState(),
		setCameraState: (camera) => {
			editingControls?.reset();
			touchControls?.reset();
			const remembered = cameraSession.getCamera();
			cameraControls.setState(remembered ? { ...camera, ...remembered } : camera);
		},
		onDidNavigate: () => {
			cursorControls.reset();
			scrollbarsControls.releasePointer();
			boardPickerControls?.close();
			themePickerControls?.close();
			selectionMode?.exit();
			itemCommandControls?.close();
			clearConnectionPreview();
			editingControls?.reset();
			touchControls?.reset();
			assetUploadControls?.sync();
			assetRendering?.reset();
			if (!returnToOwnHomeAfterHydration && !isApplyingBoardIdFromUrl) {
				syncCurrentBoardIdToUrl();
			}
		},
		onDidChange: (change) => {
			assetUploadControls?.sync();
			if (returnToOwnHomeAfterHydration) {
				return;
			}
			if (shareCollaboratorsDataController.observeHierarchy(
				change.document.rootBoard, change.reason === "document-apply" ? undefined : change.revision,
			)) scheduleShareCollaboratorsRefresh();
			if (!isApplyingBoardIdFromUrl) {
				syncCurrentBoardIdToUrl();
			}
			if (change.reason === "document-apply" || isApplyingRemoteDocument) {
				return;
			}
			if (!permissionsController.canEditDocument()) {
				return;
			}
			autosaveController?.enqueueChange(change);
			autosaveController?.setOnline(navigator.onLine);
			tabSyncController?.publishChange(change);
		},
	});
	const acceptCommittedDocumentVersion = new WeakMap<CanvasDocument, () => void>();
	const applyRemoteDocument = (
		document: CanvasDocument,
		options = { preserveView: true },
	): void => {
		const sanitizedDocument = sanitizeDocumentForPermissions(document);
		if (!sanitizedDocument) {
			return;
		}
		isApplyingRemoteDocument = true;
		try {
			canvasState.applyDocumentSnapshot(sanitizedDocument, {
				...options,
				canReadBoard: (root, boardId) => permissionsController.canReadBoard(root, boardId),
			});
			remoteContentController.rememberBoardContent(sanitizedDocument.rootBoard);
			autosaveController?.clearSavedStatus();
			acceptCommittedDocumentVersion.get(document)?.();
		} finally {
			isApplyingRemoteDocument = false;
		}
		renderBoard();
	};
	const remoteContentController = createCanvasRemoteContentController({
		state: canvasState,
		selectedItemIds,
		getActiveEditorItem: activeEditorItem,
		canReadDocument: () => permissionsController.canReadDocument(),
		shouldDeferContent: () => Boolean(autosaveController?.hasPendingChanges()) ||
			activeHistoryTransactions.size > 0 || isHydratingPersistenceDocument || returnToOwnHomeAfterHydration || isNavigatingDocument,
		hasActiveEditor: hasActiveInlineEditor,
		finishEditing: () => {
			textToolbarController.blurActiveEditor();
			const active = document.activeElement;
			if (active instanceof HTMLElement && dom.itemsLayer.contains(active)) active.blur();
		},
		onEditorRemoved: () => {
			renderBoard();
			statusPillController.show({
				message: "The item you were editing was removed in another tab.", tone: "error", icon: "cross",
			});
		},
	});
	const cloudConflictApplyController = createCanvasCloudConflictApplyController({
		shouldDeferApply: remoteContentController.shouldDeferApply,
		onRemoteDocumentObserved: remoteContentController.observeRemoval,
		applyDocument: (document) => {
			applyRemoteDocument(document);
		},
	});
	const cloudDocumentPersistenceAdapter = createCanvasCloudDocumentPersistenceAdapter({
		requestContextProvider: () => ({
			workspaceId: activePersistenceContext.workspaceId,
			ownerUserId: activePersistenceContext.ownerUserId,
			boardId: resolveCloudScopeRootBoardId(),
		}),
	});
	const persistenceAdapter = createAuthAwareCanvasDocumentPersistenceAdapter({
		sessionClient: persistenceSessionClient,
		cloudAdapter: isLocalDevelopmentMode
			? createDevelopmentCanvasDocumentPersistenceAdapter()
			: cloudDocumentPersistenceAdapter,
		onCloudSyncError: (error) => {
			console.error("Failed to sync canvas document with cloud persistence.", error);
		},
		onRemoteDocument: async (document) => {
			cloudConflictApplyController.queueRemoteDocument(document);
		},
		onDocumentLoaded: (source) => {
			showLoadedDocumentSourceStatus(source);
		},
		onResolvedAccessState: (state) => {
			applyResolvedAccessState(state);
		},
	});
	autosaveController = createCanvasAutosaveController({
		persistenceAdapter,
		onSaveSuccess: () => {
			const saveState = autosaveController?.getState();
			if (saveState && saveState.revision === saveState.acknowledgedRevision) {
				remoteContentController.rememberBoardContent(canvasState.getBoardStack()[0]);
			}
			assetRendering?.acknowledge(autosaveController?.getState().acknowledgedRevision ?? null);
			tabSyncController?.notifyDocumentSaved();
			scheduleDeferredRemoteFlushIfIdle();
			syncShareHierarchyAfterSave();
		},
		onSaveError: reportCanvasSaveError,
		onStateChange: (state) => saveStatusController.setState(state),
	});
	autosaveController.setOnline(navigator.onLine);
	tabSyncController = createCanvasTabSyncController({
		getScopeKey: getTabSyncScopeKey,
		getCurrentDocumentUpdatedAt: () => canvasState.getDocumentMetadata().updatedAt,
		shouldDeferRemoteDocumentApply: remoteContentController.shouldDeferApply,
		shouldDeferCommittedDocumentRead: () => !permissionsController.canReadDocument() ||
			Boolean(autosaveController?.hasPendingChanges()) || isHydratingPersistenceDocument || returnToOwnHomeAfterHydration || isNavigatingDocument,
		onRemoteDocumentObserved: remoteContentController.observeRemoval,
		loadCommittedDocument: () => loadCommittedDocumentForCurrentScope(),
		onStatusChange: (status) => tabSyncStatusController.setStatus(status),
		onRemoteDocument: (document) => {
			applyRemoteDocument(document);
		},
		onSyncError: (error) => {
			console.error("Failed to sync canvas document across tabs.", error);
		},
	});
	let isHydratingPersistenceDocument = false;
	let queuedPersistenceHydration = false;
	let hasCompletedInitialPersistenceHydration = false;
	let isRefreshingAuthContext = false;
	let queuedAuthContextRefresh = false;
	let queuedAuthContextForceHydrate = false;
	let returnToOwnHomeAfterHydration = false;
	let isNavigatingDocument = false;
	const assetsClient = createNotesAssetsClient();
	const onAssetAuthError = () => applyResolvedAccessState(createDeniedCanvasDocumentAccessState("login-required"));
	assetRendering = createCanvasAssetRendering({ client: assetsClient, onAuthError: onAssetAuthError });
	const assetUploadElement = document.getElementById("canvas-asset-upload");
	if (!(assetUploadElement instanceof HTMLElement)) throw new Error("Canvas asset upload UI is missing.");
	assetUploadControls = createCanvasAssetUploadControls({
		element: assetUploadElement,
		client: assetsClient,
		privateAssets: !isLocalDevelopmentMode && import.meta.env.PUBLIC_NOTES_PRIVATE_ASSETS_ENABLED === "true",
		getScope: () => canEditCurrentBoard() && !isHydratingPersistenceDocument && !isNavigatingDocument
			? getReadableAssetScope(true) : null,
		onAuthError: onAssetAuthError,
	});
	let lastHydratedAuthContextKey: string | null = null;
	let resolvedBoardLinkContextBoardId: string | null = null;
	let resolvedBoardLinkContextBoardTitle: string | null = null;
	let failedBoardLinkContextBoardId: string | null = null;
	let boardLinkResolutionGeneration = 0;
	let authStateRefreshIntervalHandle: ReturnType<typeof setInterval> | null = null;

	const scrollbarsControls = createCanvasScrollbarsControls({
		canvas: dom.canvas,
		verticalScrollbar: dom.verticalScrollbar,
		verticalScrollbarThumb: dom.verticalScrollbarThumb,
		horizontalScrollbar: dom.horizontalScrollbar,
		horizontalScrollbarThumb: dom.horizontalScrollbarThumb,
		cameraControls,
		getItems: () => currentBoard().items,
		getItemSize: getItemFallbackSize,
	});
	scrollbarsControlsRef = scrollbarsControls;

	const zoomIndicatorControls = createZoomIndicatorControls({
		canvas: dom.canvas,
		zoomIndicator: dom.zoomIndicator,
		zoomMenu: dom.zoomMenu,
		cameraControls,
		getItemElements: () => getInteractionScope() ? itemElements.values() : [],
	});
	zoomIndicatorControlsRef = zoomIndicatorControls;
	const statusPillController = createCanvasStatusPillController({
		element: dom.sourceStatus,
		defaultHideAfterMs: STATUS_PILL_HIDE_DELAY_MS,
	});
	const accessStateUiController = createCanvasAccessStateUiController({
		noAccessState: dom.noAccessState,
		noAccessTitle: dom.noAccessTitle,
		noAccessDescription: dom.noAccessDescription,
		noAccessHomeAction: dom.noAccessHomeAction,
	});
	const userSuggestionsClient = createNotesUserSuggestionsClient();
	const shareGrantsClient = createNotesShareGrantsClient({
		resolveLocalBoardPath: (boardId) => resolveBoardPathById(canvasState.getBoardStack()[0], boardId)
			?.map((board) => ({ boardId: board.id, boardTitle: board.title })) ?? null,
	});
	const boardLinkResolverClient = createNotesBoardLinkResolverClient();
	const tooltipControls = createCanvasTooltipControls(dom.canvas);
	const canStartBoardNavigation = (): boolean => Boolean(verifiedDirectoryUserId) &&
		hasCompletedInitialPersistenceHydration && !isHydratingPersistenceDocument &&
		!isNavigatingDocument && !returnToOwnHomeAfterHydration &&
		permissionsController.getAccessState().unavailableReason !== "loading" &&
		activeHistoryTransactions.size === 0 && !editingControls?.isComposing();
	const getLiveDirectoryBoards = () => verifiedDirectoryUserId ? collectLiveBoards(
		canvasState.getBoardStack()[0],
		{ userId: verifiedDirectoryUserId, ...activePersistenceContext },
		canReadBoardById, canEditBoardById,
		permissionsController.getAccessState().scopeBoardId === canvasState.getBoardStack()[0].id
			? permissionsController.getAccessState().readableAncestors : undefined,
	) : [];
	const accessibleBoardsClient = createAccessibleBoardsClient({ getDevelopmentBoards: getLiveDirectoryBoards });
	const boardNavigation = createBoardNavigation({
		getScope: () => verifiedDirectoryUserId ? {
			userId: verifiedDirectoryUserId, ...activePersistenceContext,
			key: JSON.stringify([getTabSyncScopeKey(), canvasState.getBoardStack()[0].id, currentBoard().id]),
			signal: persistenceAdapter.getScopeSignal(),
		} : null,
		canStart: canStartBoardNavigation,
		finishEditing: () => {
			boardLinkResolutionGeneration += 1;
			touchControls?.reset();
			assetUploadControls?.reset();
			textToolbarController.blurActiveEditor();
			const active = document.activeElement;
			if (active instanceof HTMLElement && dom.itemsLayer.contains(active)) active.blur();
		},
		navigateLive: target => {
			const boardId = target.boardId ?? canvasState.getBoardStack()[0].id;
			if (!canReadBoardById(boardId)) return false;
			if (target.ownerUserId && target.ownerUserId !== verifiedDirectoryUserId && target.effectiveRole &&
				target.effectiveRole !== (canEditBoardById(boardId) ? "editor" : "viewer")) return false;
			pendingBoardIdFromUrl = null;
			resolvedBoardLinkContextBoardId = null;
			resolvedBoardLinkContextBoardTitle = null;
			failedBoardLinkContextBoardId = null;
			boardLinkResolutionGeneration += 1;
			if (target.boardId === null) urlStateController.clearBoardShareContext();
			boardPickerControls?.close();
			if (navigateToBoardId(boardId)) renderBoard();
			syncCurrentBoardIdToUrl();
			return true;
		},
		flush: async () => { await autosaveController?.flush(); },
		switchDocument: switchBoardNavigationDocument,
		onBusyChange: busy => {
			isNavigatingDocument = busy;
			dom.homeAction.disabled = busy || Boolean(permissionsController.getAccessState().unavailableReason);
			dom.noAccessHomeAction.disabled = busy;
			syncShareUiAccessState();
			syncCanvasSaveUiAccess();
			if (!busy) {
				renderBoard();
				scheduleDeferredRemoteFlushIfIdle();
			}
		},
	});
	boardPickerControls = createBoardPickerControls({
		canvas: dom.canvas,
		getUserId: () => verifiedDirectoryUserId,
		canOpen: canStartBoardNavigation,
		getLiveBoards: getLiveDirectoryBoards,
		listBoards: accessibleBoardsClient.list,
		onOpen: () => {
			tooltipControls.hide();
			themePickerControls?.close();
			shareInviteControls.close();
			shareCollaboratorsController.closeRoster();
			shareCollaboratorPopoverControls?.close();
			zoomIndicatorControls.closeMenu();
			itemCommandControls?.close();
			closeContextMenu();
		},
		onNavigate: board => boardNavigation.navigate(board),
		onAuthError: () => applyResolvedAccessState(createDeniedCanvasDocumentAccessState("login-required")),
	});
	let shareCollaboratorPopoverControls: ReturnType<
		typeof createShareCollaboratorPopoverControls
	> | null = null;
	let sharingMutationFeedbackScope: ShareCollaboratorsScope | null = null;
	const shareCollaboratorsController = createShareCollaboratorsController({
		container: dom.shareCollaborators,
		roster: shareRoster,
		onRosterOpen: () => {
			themePickerControls?.close();
			shareInviteControls.close();
			shareCollaboratorPopoverControls?.close();
			closeContextMenu();
		},
		onCollaboratorActivate: (collaborator) => {
			themePickerControls?.close();
			shareCollaboratorsController.closeRoster();
			shareInviteControls.close();
			shareCollaboratorPopoverControls?.open(collaborator);
		},
	});
	const shareCollaboratorsDataController = createShareCollaboratorsDataController({
		getScope: getCurrentShareCollaboratorsScope,
		listCollaborators: (request, options) => shareGrantsClient.listCollaborators(request, options),
		getRootBoard: () => canvasState.getBoardStack()[0],
		onCollaborators: (grants) => {
			tooltipControls.hideWithin(dom.shareCollaborators);
			shareCollaboratorPopoverControls?.close();
			shareCollaboratorsController.setCollaborators(grants.map(mapEffectiveCollaborator));
		},
		onScopeChange: () => {
			tooltipControls.hide();
			shareCollaboratorsController.closeRoster();
			shareCollaboratorPopoverControls?.close();
			if (sharingMutationFeedbackScope &&
				!shareCollaboratorsDataController.isCurrentScope(sharingMutationFeedbackScope)) {
				sharingMutationFeedbackScope = null;
				statusPillController.clear();
			}
		},
		onError: (error, options) => {
			console.error("Failed to refresh shared collaborators.", error);
			if (!options.suppressErrorStatus && !shouldSuppressShareCollaboratorStatusError(error)) {
				statusPillController.show({
					message: getShareGrantErrorMessage(error, "Could not load collaborators for this board."),
					tone: "error",
					icon: "cross",
				});
			}
		},
	});
	const shareLinkControls = createShareLinkControls({
		button: dom.shareLinkButton,
		getScope: getCurrentShareCollaboratorsScope,
		isCurrentScope: shareCollaboratorsDataController.isCurrentScope,
		getBoardTitle: () => currentBoard().title.trim() || "Home",
		statusPill: statusPillController,
	});
	const shareInviteControls = createShareInviteControls({
		shareToolbar: dom.shareToolbar,
		inviteButton: dom.shareInviteButton,
		invitePopover: dom.shareInvitePopover,
		inviteTokenInput: dom.shareInviteTokenInput,
		inviteChips: dom.shareInviteChips,
		inviteInput: dom.shareInviteInput,
		inviteSuggestions: dom.shareInviteSuggestions,
		inviteFeedback: dom.shareInviteFeedback,
		inviteSubmitAction: dom.shareInviteSubmitAction,
		inviteCancelAction: dom.shareInviteCancelAction,
		copyLinkButton: dom.shareLinkButton,
		canOpen: () => !isNavigatingDocument && canViewSharingForCurrentBoard(),
		canInvite: canManageSharingForCurrentBoard,
		userSuggestionsClient,
		onOpen: () => {
			themePickerControls?.close();
			shareCollaboratorsController.closeRoster();
			shareCollaboratorPopoverControls?.close();
		},
		onInviteSubmit: async (invitees) => {
			const scope = getCurrentShareCollaboratorsScope();
			if (!scope || !canManageSharingForCurrentBoard()) {
				const message = "You do not have permission to manage sharing for this board.";
				statusPillController.show({
					message,
					tone: "error",
					icon: "cross",
				});
				throw new Error(message);
			}

			const { workspaceId, ownerUserId, boardId: scopeRootBoardId } = scope;
			sharingMutationFeedbackScope = scope;
			statusPillController.show({
				message:
					invitees.length === 1
						? "Adding collaborator..."
						: "Adding collaborators...",
				tone: "neutral",
				icon: "none",
				hideAfterMs: 0,
			});

			let addedCount = 0;
			let failedCount = 0;
			let firstFailedInviteError: unknown = null;
			for (const inviteeLogin of invitees) {
				try {
					await shareGrantsClient.createGrant({
						workspaceId,
						scopeRootBoardId,
						role: "editor",
						inviteeLogin,
						ownerUserId,
					});
					addedCount += 1;
				} catch (error) {
					failedCount += 1;
					if (firstFailedInviteError === null) {
						firstFailedInviteError = error;
					}
					console.error(
						`Failed to add collaborator "${inviteeLogin}" for scope ${scopeRootBoardId}.`,
						error,
					);
				}
				if (!shareCollaboratorsDataController.isCurrentScope(scope)) break;
			}

			const activeInvalidated = shareCollaboratorsDataController.invalidateAffected(scope, scopeRootBoardId);
			if (!shareCollaboratorsDataController.isCurrentScope(scope)) {
				if (activeInvalidated) scheduleShareCollaboratorsRefresh({ force: true, suppressErrorStatus: true });
				return;
			}
			await refreshShareCollaboratorsForCurrentBoard({
				force: true,
				suppressErrorStatus: true,
			});
			if (!shareCollaboratorsDataController.isCurrentScope(scope)) return;
			if (sharingMutationFeedbackScope === scope) sharingMutationFeedbackScope = null;

			if (failedCount > 0) {
				const message =
					addedCount > 0
						? `Added ${addedCount} collaborator${addedCount === 1 ? "" : "s"}, but ${failedCount} failed.`
						: getShareGrantErrorMessage(
								firstFailedInviteError,
								"Could not add collaborator. Try again.",
							);
				statusPillController.show({
					message,
					tone: "error",
					icon: "cross",
				});
				throw new Error(message);
			}

			dom.canvas.dispatchEvent(
				new CustomEvent("canvas-share-invite-submit", {
					detail: {
						invitees,
						workspaceId,
						scopeRootBoardId,
						ownerUserId,
					},
				}),
			);
			statusPillController.show({
				message: addedCount === 1 ? "Collaborator added." : "Collaborators added.",
				tone: "success",
				icon: "check",
			});
		},
	});
	shareCollaboratorPopoverControls = createShareCollaboratorPopoverControls({
		shareToolbar: dom.shareToolbar,
		popover: dom.shareCollaboratorPopover,
		profileAvatar: dom.shareCollaboratorProfileAvatar,
		profileAvatarFallback: dom.shareCollaboratorProfileFallback,
		profileUsername: dom.shareCollaboratorUsername,
		accessSources: dom.shareCollaboratorSources,
		feedback: dom.shareCollaboratorFeedback,
		canRemoveAccess: () => canManageSharingForCurrentBoard(),
		onRemoveAccess: async (collaborator, grant) => {
			const scope = getCurrentShareCollaboratorsScope();
			if (!scope || !canManageSharingForCurrentBoard()) {
				const message = "You do not have permission to manage sharing for this board.";
				statusPillController.show({
					message,
					tone: "error",
					icon: "cross",
				});
				throw new Error(message);
			}

			if (!grant.canManage || !grant.grantId || !grant.grantingScope) {
				const message = "Could not remove access because grant metadata is missing.";
				statusPillController.show({
					message,
					tone: "error",
					icon: "cross",
				});
				throw new Error(message);
			}

			const { workspaceId, ownerUserId } = scope;
			sharingMutationFeedbackScope = scope;
			statusPillController.show({
				message: "Removing access...",
				tone: "neutral",
				icon: "none",
				hideAfterMs: 0,
			});

			try {
				await shareGrantsClient.revokeGrant({
					workspaceId,
					grantId: grant.grantId,
					ownerUserId,
				});
				const activeInvalidated = shareCollaboratorsDataController.invalidateAffected(scope, grant.grantingScope.boardId);
				if (!shareCollaboratorsDataController.isCurrentScope(scope)) {
					if (activeInvalidated) scheduleShareCollaboratorsRefresh({ force: true, suppressErrorStatus: true });
					return;
				}
				await refreshShareCollaboratorsForCurrentBoard({ force: true, suppressErrorStatus: true });
				if (!shareCollaboratorsDataController.isCurrentScope(scope)) return;
				if (sharingMutationFeedbackScope === scope) sharingMutationFeedbackScope = null;
				dom.canvas.dispatchEvent(
					new CustomEvent("canvas-share-collaborator-remove-access", {
						detail: {
							grantId: grant.grantId,
							login: collaborator.principalLogin,
							grantingBoardId: grant.grantingScope.boardId,
							workspaceId,
							ownerUserId,
						},
					}),
				);
				const latest = shareCollaboratorsDataController.getCollaborators(scope);
				const remaining = latest?.some((candidate) => candidate.principalUserId === collaborator.principalUserId);
				statusPillController.show({
					message: latest === undefined ? "Grant removed, but remaining access could not be checked. Reopen this board to retry."
						: remaining ? "Grant removed. Other access remains." : "Grant removed.",
					tone: latest === undefined ? "error" : "success",
					icon: latest === undefined ? "cross" : "check",
				});
			} catch (error) {
				if (sharingMutationFeedbackScope === scope) sharingMutationFeedbackScope = null;
				if (!shareCollaboratorsDataController.isCurrentScope(scope)) throw error;
				const message = getShareGrantErrorMessage(
					error,
					"Could not remove access. Try again.",
				);
				statusPillController.show({
					message,
					tone: "error",
					icon: "cross",
				});
				throw error;
			}
		},
	});

	function beginHistoryTransaction(): number {
		if (noteEditHistory?.hasActive()) {
			if (editingControls?.isComposing()) noteEditHistory.checkpoint();
			else textToolbarController.blurActiveEditor();
		}
		const token = canvasState.beginHistoryTransaction();
		activeHistoryTransactions.add(token);
		syncNoteChecklistAccess();
		chromeControls?.refresh();
		boardPickerControls?.sync();
		return token;
	}

	function commitHistoryTransaction(transactionToken: number | null): void {
		canvasState.commitHistoryTransaction(transactionToken);
		if (transactionToken !== null) activeHistoryTransactions.delete(transactionToken);
		syncNoteChecklistAccess();
		chromeControls?.refresh();
		boardPickerControls?.sync();
		scheduleDeferredRemoteFlushIfIdle();
	}

	function cancelHistoryTransaction(transactionToken: number | null): void {
		canvasState.cancelHistoryTransaction(transactionToken);
		if (transactionToken !== null) activeHistoryTransactions.delete(transactionToken);
		syncNoteChecklistAccess();
		chromeControls?.refresh();
		boardPickerControls?.sync();
		scheduleDeferredRemoteFlushIfIdle();
	}

	function undoHistory(): boolean {
		if (!canEditCurrentBoard()) {
			return false;
		}
		if (noteEditHistory?.hasActive()) textToolbarController.blurActiveEditor();
		itemRendering.captureLivePresentation();
		return canvasState.undoHistory();
	}

	function redoHistory(): boolean {
		if (!canEditCurrentBoard()) {
			return false;
		}
		if (noteEditHistory?.hasActive()) textToolbarController.blurActiveEditor();
		itemRendering.captureLivePresentation();
		return canvasState.redoHistory();
	}

	function reportCanvasSaveError(error: unknown): void {
		console.error("Failed to save canvas document snapshot.", error);
		if (permissionsController.canReadDocument()) {
			statusPillController.show({
				message: error instanceof CanvasCloudConflictError ? error.message
					: "Could not save your cloud notes. Pending edits remain in this page; reconnect or try again.",
				tone: "error",
				icon: "cross",
			});
		}
	}

	function notifyDocumentInput(): void {
		if (!canEditCurrentBoard()) {
			return;
		}
		const scopeKey = getTabSyncScopeKey();
		autosaveController?.enqueueChange({
			...canvasState.markDocumentMutation(),
			capture: () => {
				if (scopeKey !== getTabSyncScopeKey()) {
					throw new CanvasCloudAuthError("Canvas input scope changed before snapshot capture.");
				}
				const change = {
					reason: "document-mutation" as const,
					revision: canvasState.getRevision(),
					document: canvasState.createDocumentSnapshot(),
				};
				if (shareCollaboratorsDataController.observeHierarchy(change.document.rootBoard, change.revision)) {
					scheduleShareCollaboratorsRefresh();
				}
				if (permissionsController.canEditDocument()) tabSyncController?.publishChange(change);
				return change;
			},
		});
		autosaveController?.setOnline(navigator.onLine);
	}

	function flushDocumentInput(): void {
		if (!canEditCurrentBoard()) return;
		const phase = autosaveController?.getState().phase;
		if (phase === "failed" || phase === "disconnected") return;
		void autosaveController?.flush().catch(reportCanvasSaveError);
	}

	function syncCanvasSaveUiAccess(): void {
		chromeControls?.refresh();
		boardPickerControls?.sync();
		themePickerControls?.sync();
		saveStatusController.setAccess({
			visible: hasCompletedInitialPersistenceHydration && !isHydratingPersistenceDocument &&
				!returnToOwnHomeAfterHydration && permissionsController.canEditDocument() &&
				canReadBoardById(currentBoard().id),
			canAct: canEditCurrentBoard(),
			development: isLocalDevelopmentMode,
		});
	}

	function hasActiveInlineEditor(): boolean {
		if (textToolbarController.hasActiveEditor()) {
			return true;
		}

		const activeElement = document.activeElement;
		if (activeElement instanceof HTMLElement && dom.canvas.contains(activeElement) &&
			!activeElement.closest("#share-board-picker")) {
			if (activeElement.isContentEditable) return true;
			if ((activeElement instanceof HTMLInputElement || activeElement instanceof HTMLTextAreaElement) &&
				!activeElement.disabled) return true;
		}
		for (const input of dom.canvas.querySelectorAll(
			".group-item.is-editing input, .organizer-item.is-editing .organizer-header input",
		)) {
			if (input instanceof HTMLInputElement && !input.disabled) return true;
		}
		return false;
	}

	function activeEditorItem(): CanvasItem | undefined {
		const element = dom.itemsLayer.querySelector(".item.is-editing");
		return element instanceof HTMLElement
			? currentBoard().items.find(item => item.id === element.dataset.itemId) : undefined;
	}

	async function loadCommittedDocumentForCurrentScope(restoreAccess = false): Promise<CanvasDocument | null> {
		const scopeKey = getTabSyncScopeKey();
		const expectedUserId = authenticatedSessionUserId;
		const requestContext = {
			workspaceId: activePersistenceContext.workspaceId,
			ownerUserId: activePersistenceContext.ownerUserId,
			boardId: resolveCloudScopeRootBoardId(),
		};
		const cloudReader = createCanvasCloudDocumentPersistenceAdapter({ requestContextProvider: () => requestContext });
		// Only an applied, authorized snapshot may advance the writer's base version.
		const reader = createAuthAwareCanvasDocumentPersistenceAdapter({
			sessionClient: {
				getSession: async (signal) => {
					const session = await persistenceSessionClient.getSession(signal);
					if (scopeKey !== getTabSyncScopeKey() || !session.authenticated ||
						resolveSessionUserId(session) !== expectedUserId) {
						scheduleAuthContextRefresh();
						throw new CanvasCloudAuthError("Tab sync session changed before reload.");
					}
					if (restoreAccess) persistenceAdapter.setSession(session);
					return session;
				},
			},
			cloudAdapter: isLocalDevelopmentMode
				? createDevelopmentCanvasDocumentPersistenceAdapter()
				: cloudReader,
			onResolvedAccessState: (state) => {
				if (scopeKey === getTabSyncScopeKey() && (restoreAccess || !state.canRead || !state.canEdit)) {
					applyResolvedAccessState(state);
				}
			},
		});
		const document = await reader.loadDocument(persistenceAdapter.getScopeSignal());
		const version = cloudReader.getCommittedVersion();
		if (document && version !== null) {
			acceptCommittedDocumentVersion.set(document, () => {
				if (scopeKey === getTabSyncScopeKey()) {
					cloudDocumentPersistenceAdapter.adoptCommittedVersion(version, requestContext);
				}
			});
		}
		return document;
	}

	function flushDeferredRemoteDocumentIfIdle(): void {
		if (hasActiveInlineEditor()) {
			return;
		}

		if (tabSyncController?.hasDeferredRemoteDocument()) {
			tabSyncController.flushDeferredRemoteDocument();
		}

		if (cloudConflictApplyController.hasDeferredRemoteDocument()) {
			cloudConflictApplyController.flushDeferredRemoteDocumentIfIdle();
		}
	}

	function scheduleDeferredRemoteFlushIfIdle(): void {
		queueMicrotask(() => {
			flushDeferredRemoteDocumentIfIdle();
		});
	}

	function showLoadedDocumentSourceStatus(source: CanvasDocumentLoadSource): void {
		if (source === lastLoadedDocumentSource) {
			return;
		}
		lastLoadedDocumentSource = source;
		statusPillController.show({
			message: source === "cloud" ? "Loaded cloud notes" : "Loaded development notes",
			tone: "neutral",
			icon: "none",
		});
	}

	function applyCameraTransform(): void {
		cameraControls.applyTransform();
	}

	function getViewportPoint(clientX: number, clientY: number): Point {
		return cameraControls.getViewportPoint(clientX, clientY);
	}

	function viewportToWorldPoint(point: Point): Point {
		return cameraControls.viewportToWorldPoint(point);
	}

	function worldToViewportPoint(point: Point): Point {
		return cameraControls.worldToViewportPoint(point);
	}

	function getWorldPoint(clientX: number, clientY: number): Point {
		return cameraControls.getWorldPoint(clientX, clientY);
	}

	function getPreferredPasteWorldPoint(): Point {
		const canvasBounds = dom.canvas.getBoundingClientRect();
		if (
			lastPointerClientPoint &&
			lastPointerClientPoint.x >= canvasBounds.left &&
			lastPointerClientPoint.x <= canvasBounds.right &&
			lastPointerClientPoint.y >= canvasBounds.top &&
			lastPointerClientPoint.y <= canvasBounds.bottom
		) {
			return getWorldPoint(lastPointerClientPoint.x, lastPointerClientPoint.y);
		}

		return viewportToWorldPoint({
			x: canvasBounds.width / 2,
			y: canvasBounds.height / 2,
		});
	}

	function getDragEventClientPoint(event: DragPointerLikeEvent): Point | null {
		const clientX =
			typeof event.clientX === "number"
				? event.clientX
				: typeof event.client?.x === "number"
					? event.client.x
					: null;
		const clientY =
			typeof event.clientY === "number"
				? event.clientY
				: typeof event.client?.y === "number"
					? event.client.y
					: null;
		if (clientX === null || clientY === null) {
			return null;
		}
		return { x: clientX, y: clientY };
	}

	function getDragEventWorldPoint(event: DragPointerLikeEvent): Point | null {
		const clientPoint = getDragEventClientPoint(event);
		if (!clientPoint) {
			return null;
		}
		return getWorldPoint(clientPoint.x, clientPoint.y);
	}

	function stopWheelPanAnimation(): void {
		cameraControls.stopWheelPanAnimation();
	}

	function queueSmoothWheelPan(viewportDeltaX: number, viewportDeltaY: number): void {
		cameraControls.queueSmoothPan(viewportDeltaX, viewportDeltaY);
	}

	function getWheelPixelDeltas(event: WheelEvent): Point {
		return cameraControls.getWheelPixelDeltas(event);
	}

	function currentBoard(): Board {
		return canvasState.currentBoard();
	}

	function canReadBoardById(boardId: string): boolean {
		const rootBoard = canvasState.getBoardStack()[0];
		if (!rootBoard) {
			return false;
		}
		return permissionsController.canReadBoard(rootBoard, boardId);
	}

	function canEditBoardById(boardId: string): boolean {
		const rootBoard = canvasState.getBoardStack()[0];
		if (!rootBoard) {
			return false;
		}
		return permissionsController.canEditBoard(rootBoard, boardId);
	}

	function canEditCurrentBoard(): boolean {
		return !remoteContentController.isRemovingEditor() && !isNavigatingDocument &&
			!returnToOwnHomeAfterHydration &&
			canEditBoardById(currentBoard().id);
	}

	function getInteractionScope(): string | null {
		return hasCompletedInitialPersistenceHydration && !isHydratingPersistenceDocument &&
			!isNavigatingDocument && !returnToOwnHomeAfterHydration && canReadBoardById(currentBoard().id)
			? JSON.stringify([getTabSyncScopeKey(), canvasState.getBoardStack()[0].id, currentBoard().id, canEditCurrentBoard()])
			: null;
	}

	function resolveCloudScopeRootBoardId(): string | null {
		if (!hasExternalOwnerContext()) {
			return null;
		}

		const pendingBoardId = pendingBoardIdFromUrl?.trim();
		if (pendingBoardId && pendingBoardId.length > 0) {
			return pendingBoardId;
		}

		if (!hasCompletedInitialPersistenceHydration) {
			return null;
		}

		const rootBoard = canvasState.getBoardStack()[0];
		return rootBoard?.id ?? null;
	}

	function resolveShareWorkspaceId(): string {
		const workspaceId = permissionsController.getAccessState().workspaceId;
		if (typeof workspaceId !== "string") {
			return DEFAULT_SHARE_WORKSPACE_ID;
		}

		const normalizedWorkspaceId = workspaceId.trim();
		return normalizedWorkspaceId.length > 0
			? normalizedWorkspaceId
			: DEFAULT_SHARE_WORKSPACE_ID;
	}

	function canManageSharingForCurrentBoard(): boolean {
		if (isLocalDevelopmentMode) {
			return canEditCurrentBoard();
		}

		const accessState = permissionsController.getAccessState();
		if (!accessState.canEdit || !accessState.isWorkspaceOwner) {
			return false;
		}
		if (accessState.source !== "cloud") {
			return false;
		}

		return canEditCurrentBoard();
	}

	function canViewSharingForCurrentBoard(): boolean {
		if (isLocalDevelopmentMode) {
			return canReadBoardById(currentBoard().id);
		}

		const accessState = permissionsController.getAccessState();
		if (accessState.source !== "cloud" || !accessState.canRead) {
			return false;
		}

		return canReadBoardById(currentBoard().id);
	}

	function syncShareUiAccessState(): void {
		const canReadDocument = permissionsController.canReadDocument();
		dom.shareToolbar.hidden = !canReadDocument && verifiedDirectoryUserId === null;
		dom.shareLinkButton.hidden = !canReadDocument;
		dom.shareLinkButton.disabled = isNavigatingDocument || !canViewSharingForCurrentBoard();
		shareInviteControls.syncAccess();
		boardPickerControls?.sync();
		themePickerControls?.sync();
		if (!canReadDocument) {
			tooltipControls.hide();
			dom.shareInviteButton.hidden = true;
			dom.shareInviteButton.disabled = true;
			shareInviteControls.close();
			shareCollaboratorPopoverControls?.close();
			shareCollaboratorsDataController.reset();
			shareCollaboratorsController.clear();
			return;
		}

		const canManageSharing = canManageSharingForCurrentBoard();
		dom.shareInviteButton.hidden = !canViewSharingForCurrentBoard();
		dom.shareInviteButton.disabled = isNavigatingDocument || !canViewSharingForCurrentBoard();
		dom.shareInviteButton.setAttribute("aria-label", canManageSharing ? "Invite collaborators" : "Share board");
		if (!canManageSharing) {
			shareCollaboratorPopoverControls?.close();
		}
	}

	function syncCanvasAccessStateUi(isCurrentBoardReadable: boolean): void {
		const activeBoardTitle = (currentBoard().title || "Home").trim() || "Home";
		const noAccessBoardTitle = resolveNoAccessBoardTitle(activeBoardTitle);
		accessStateUiController.sync({
			accessState: permissionsController.getAccessState(),
			isCurrentBoardReadable,
			currentBoardTitle: noAccessBoardTitle,
		});
		dom.homeAction.disabled = isNavigatingDocument ||
			Boolean(permissionsController.getAccessState().unavailableReason);
	}

	function resolveNoAccessBoardTitle(fallbackTitle: string): string {
		const pendingBoardId = normalizeBoardId(pendingBoardIdFromUrl) ?? "";
		if (
			pendingBoardId.length > 0 &&
			pendingBoardId === resolvedBoardLinkContextBoardId
		) {
			const resolvedTitle = resolvedBoardLinkContextBoardTitle?.trim() ?? "";
			if (resolvedTitle.length > 0) {
				return resolvedTitle;
			}
		}
		return fallbackTitle;
	}

	async function navigateToOwnHome(): Promise<void> {
		await boardNavigation.navigate({ ownerUserId: null, workspaceId: DEFAULT_SHARE_WORKSPACE_ID, boardId: null });
	}

	async function switchBoardNavigationDocument(target: BoardNavigationTarget): Promise<void> {
		boardPickerControls?.close();
		boardLinkResolutionGeneration += 1;
		pendingBoardIdFromUrl = target.boardId;
		resolvedBoardLinkContextBoardId = target.boardId;
		resolvedBoardLinkContextBoardTitle = target.boardTitle ?? null;
		failedBoardLinkContextBoardId = null;
		if (target.boardId) {
			document.title = `Notes | ${target.boardTitle ?? "Board"}`;
			urlStateController.replaceBoardId(target.boardId);
			urlStateController.publishPageTitle(document.title);
		} else {
			urlStateController.clearBoardShareContext();
		}
		returnToOwnHomeAfterHydration = true;
		activePersistenceContext = {
			workspaceId: target.workspaceId,
			ownerUserId: target.ownerUserId === verifiedDirectoryUserId ? null : target.ownerUserId,
		};
		shareCollaboratorsDataController.reset();
		shareInviteControls.close();
		shareCollaboratorPopoverControls?.close();
		shareCollaboratorsController.clear();
		applyResolvedAccessState(createDeniedCanvasDocumentAccessState("loading"));
		renderBoard();
		const signal = persistenceAdapter.getScopeSignal();
		try {
			await hydrateCanvasFromPersistence(signal);
			signal.throwIfAborted();
			if (!permissionsController.canReadDocument()) throw new Error("Could not open this board. Check your access and try again.");
			if (target.boardId) {
				applyPendingBoardIdFromUrl();
				if (currentBoard().id !== target.boardId || !canReadBoardById(target.boardId)) {
					applyResolvedAccessState(createDeniedCanvasDocumentAccessState());
					throw new Error("This board is no longer available or you no longer have access.");
				}
			}
		} finally {
			if (returnToOwnHomeAfterHydration) {
				returnToOwnHomeAfterHydration = false;
				renderBoard();
			}
		}
	}

	function getCurrentShareCollaboratorsScope(): ShareCollaboratorsScope | null {
		if (!authenticatedSessionUserId || !hasCompletedInitialPersistenceHydration ||
			isHydratingPersistenceDocument || returnToOwnHomeAfterHydration || !canViewSharingForCurrentBoard()) {
			return null;
		}

		return {
			userId: authenticatedSessionUserId,
			workspaceId: resolveShareWorkspaceId(),
			ownerUserId: activePersistenceContext.ownerUserId,
			boardId: currentBoard().id,
		};
	}

	function getShareGrantErrorMessage(error: unknown, fallbackMessage: string): string {
		if (error instanceof NotesShareGrantsAuthError) {
			return "You must be signed in to manage sharing.";
		}
		if (error instanceof NotesShareGrantsRequestError) {
			return error.message;
		}
		return fallbackMessage;
	}

	function shouldSuppressShareCollaboratorStatusError(error: unknown): boolean {
		if (!(error instanceof NotesShareGrantsRequestError)) {
			return false;
		}
		return (
			error.code === "invalid_board_id" || error.code === "document_not_initialized"
		);
	}

	function scheduleShareCollaboratorsRefresh(options?: ShareCollaboratorsRefreshOptions): void {
		queueMicrotask(() => {
			void refreshShareCollaboratorsForCurrentBoard(options);
		});
	}

	function refreshShareCollaboratorsForCurrentBoard(
		options?: ShareCollaboratorsRefreshOptions,
	): Promise<void> {
		return shareCollaboratorsDataController.refresh(options);
	}

	function syncShareHierarchyAfterSave(): void {
		const state = autosaveController?.getState();
		if (!state) return;
		const changed = shareCollaboratorsDataController.observeHierarchy(
			canvasState.getBoardStack()[0], state.dirty ? canvasState.getRevision() : undefined,
		);
		const released = shareCollaboratorsDataController.acknowledgeHierarchy(state.acknowledgedRevision ?? -1);
		if (changed || released) scheduleShareCollaboratorsRefresh({ force: true, suppressErrorStatus: true });
	}

	function syncCurrentBoardIdToUrl(): void {
		if (!permissionsController.canReadDocument()) {
			return;
		}
		const requestedBoardId = pendingBoardIdFromUrl?.trim() ?? "";
		if (
			requestedBoardId.length > 0 &&
			currentBoard().id !== requestedBoardId
		) {
			return;
		}
		urlStateController.replaceBoardId(currentBoard().id);
	}

	function publishCurrentPageTitleToHost(): void {
		if (!permissionsController.canReadDocument()) {
			return;
		}
		const requestedBoardId = pendingBoardIdFromUrl?.trim() ?? "";
		if (
			requestedBoardId.length > 0 &&
			currentBoard().id !== requestedBoardId
		) {
			return;
		}
		urlStateController.publishPageTitle(document.title);
	}

	function scheduleBoardIdFromUrlApply(): void {
		if (isBoardIdFromUrlApplyScheduled) {
			return;
		}
		isBoardIdFromUrlApplyScheduled = true;
		queueMicrotask(() => {
			isBoardIdFromUrlApplyScheduled = false;
			applyPendingBoardIdFromUrl();
		});
	}

	function applyPendingBoardIdFromUrl(): void {
		if (isApplyingBoardIdFromUrl) {
			return;
		}
		const boardId = normalizeBoardId(pendingBoardIdFromUrl);
		if (!boardId) {
			pendingBoardIdFromUrl = null;
			return;
		}
		isApplyingBoardIdFromUrl = true;
		try {
			const didNavigate = navigateToBoardId(boardId);
			if (didNavigate || (currentBoard().id === boardId && canReadBoardById(boardId))) {
				pendingBoardIdFromUrl = null;
				syncCurrentBoardIdToUrl();
				if (didNavigate) {
					renderBoard();
				}
			} else {
				scheduleAuthContextRefresh();
			}
		} finally {
			isApplyingBoardIdFromUrl = false;
		}
	}

	async function resolveBoardLinkContextFromPendingBoardIdIfNeeded(): Promise<boolean> {
		if (isLocalDevelopmentMode || isNavigatingDocument) {
			return false;
		}

		const requestedBoardId = normalizeBoardId(pendingBoardIdFromUrl) ?? "";
		if (requestedBoardId.length === 0) {
			return false;
		}
		if (requestedBoardId !== resolvedBoardLinkContextBoardId) {
			resolvedBoardLinkContextBoardTitle = null;
		}
		if (
			requestedBoardId === resolvedBoardLinkContextBoardId ||
			requestedBoardId === failedBoardLinkContextBoardId
		) {
			return false;
		}
		if (canReadBoardById(requestedBoardId)) {
			return false;
		}

		const resolutionGeneration = boardLinkResolutionGeneration;
		try {
			const previousResolvedBoardLinkContextBoardId = resolvedBoardLinkContextBoardId;
			const resolvedBoardLink = await boardLinkResolverClient.resolveBoardLink({
				boardId: requestedBoardId,
			});
			const currentRequestedBoardId = normalizeBoardId(pendingBoardIdFromUrl) ?? "";
			if (currentRequestedBoardId !== requestedBoardId || resolutionGeneration !== boardLinkResolutionGeneration) {
				return false;
			}
			resolvedBoardLinkContextBoardId = requestedBoardId;
			resolvedBoardLinkContextBoardTitle = resolvedBoardLink.boardTitle;
			failedBoardLinkContextBoardId = null;

			const nextPersistenceContext = resolvePersistenceContext({
				workspaceId: resolvedBoardLink.workspaceId,
				ownerUserId: String(resolvedBoardLink.ownerUserId),
			});
			const didPersistenceContextChange =
				nextPersistenceContext.workspaceId !== activePersistenceContext.workspaceId ||
				nextPersistenceContext.ownerUserId !== activePersistenceContext.ownerUserId;
			const didResolvedBoardLinkChange =
				previousResolvedBoardLinkContextBoardId !== requestedBoardId;
			if (!didPersistenceContextChange && !didResolvedBoardLinkChange) {
				return false;
			}

			if (didPersistenceContextChange) {
				autosaveController?.reset();
				activePersistenceContext = nextPersistenceContext;
			}
			shareCollaboratorsDataController.reset();
			shareInviteControls.close();
			shareCollaboratorPopoverControls?.close();
			shareCollaboratorsController.clear();
			return true;
		} catch (error) {
			const currentRequestedBoardId = normalizeBoardId(pendingBoardIdFromUrl) ?? "";
			if (currentRequestedBoardId !== requestedBoardId || resolutionGeneration !== boardLinkResolutionGeneration || isNavigatingDocument) {
				return false;
			}
			resolvedBoardLinkContextBoardTitle = null;
			if (
				error instanceof NotesBoardLinkResolverRequestError &&
				(error.code === "board_not_found" ||
					error.code === "board_id_not_unique" ||
					error.code === "invalid_board_id")
			) {
				failedBoardLinkContextBoardId = requestedBoardId;
			}
			console.error(
				`Failed to resolve board-link context for board "${requestedBoardId}".`,
				error,
			);
			return false;
		}
	}

	function navigateToBoardId(boardId: string): boolean {
		if (currentBoard().id === boardId) {
			return false;
		}
		if (!canReadBoardById(boardId)) {
			return false;
		}

		const rootBoard = canvasState.getBoardStack()[0];
		if (!rootBoard) {
			return false;
		}
		const targetPath = resolveBoardPathById(rootBoard, boardId);
		if (!targetPath) {
			return false;
		}

		const currentPath = Array.from(canvasState.getBoardStack());
		let sharedDepth = 0;
		while (
			sharedDepth < currentPath.length &&
			sharedDepth < targetPath.length &&
			currentPath[sharedDepth].id === targetPath[sharedDepth].id
		) {
			sharedDepth += 1;
		}

		if (sharedDepth === currentPath.length && sharedDepth === targetPath.length) {
			return false;
		}

		if (currentPath.length > sharedDepth) {
			const collapseIndex = Math.max(0, sharedDepth - 1);
			canvasState.navigateToPathIndex(collapseIndex);
		}

		for (let index = Math.max(1, sharedDepth); index < targetPath.length; index += 1) {
			canvasState.openChildBoard(targetPath[index]);
		}

		return true;
	}

	function applyResolvedAccessState(state: CanvasDocumentAccessState): void {
		if (state.unavailableReason === "login-required") {
			verifiedDirectoryUserId = null;
			boardPickerControls?.sync();
		}
		const changed = permissionsController.setAccessState(state);
		syncNoteChecklistAccess();
		if (!changed) {
			syncShareUiAccessState();
			return;
		}
		themePickerControls?.close();
		touchControls?.reset();
		assetUploadControls?.sync();
		assetRendering?.reset();
		if (!state.canEdit) {
			activeHistoryTransactions.clear();
			textToolbarController.blurActiveEditor();
			const active = document.activeElement;
			if (active instanceof HTMLElement && dom.itemsLayer.contains(active)) active.blur();
		}
		if (!state.canRead) {
			if (state.unavailableReason === "login-required" || state.unavailableReason === "loading") {
				remoteContentController.reset();
				autosaveController?.reset();
				cloudConflictApplyController.reset();
				canvasState.clearHistory();
				const rootBoard = createBoard("Home");
				canvasState.applyDocumentSnapshot(createCanvasDocumentSnapshot({
					rootBoard,
					boardPathIds: [rootBoard.id],
				}));
			}
			if (state.unavailableReason === "login-required") {
				lastHydratedAuthContextKey = null;
			}
			textToolbarController.blurActiveEditor();
			if (document.activeElement instanceof HTMLElement && dom.itemsLayer.contains(document.activeElement)) {
				document.activeElement.blur();
			}
			cameraControls.stopAllPan();
			selectedItemIds.clear();
		}
		closeContextMenu();
		clearConnectionPreview();
		if (!returnToOwnHomeAfterHydration) {
			renderBoard();
		}
	}

	function sanitizeDocumentForPermissions(document: CanvasDocument): CanvasDocument | null {
		if (!permissionsController.canReadBoard(document.rootBoard, document.rootBoard.id)) {
			return null;
		}

		const sanitizedBoardPathIds: string[] = [];
		for (const boardId of document.boardPathIds) {
			if (!permissionsController.canReadBoard(document.rootBoard, boardId)) {
				break;
			}
			sanitizedBoardPathIds.push(boardId);
		}
		if (sanitizedBoardPathIds.length === 0) {
			sanitizedBoardPathIds.push(document.rootBoard.id);
		}

		const boardPathUnchanged =
			sanitizedBoardPathIds.length === document.boardPathIds.length &&
			sanitizedBoardPathIds.every(
				(boardId, index) => boardId === document.boardPathIds[index],
			);
		if (boardPathUnchanged) {
			return document;
		}

		return {
			...document,
			boardPathIds: sanitizedBoardPathIds,
		};
	}

	function isCanvasChromeElement(element: Element): boolean {
		return Boolean(
			element.closest("#context-menu") ||
				element.closest("#item-command-panel") ||
				element.closest(".canvas-mode-status") ||
				element.closest(".canvas-action-toolbar") ||
				element.closest("#share-roster-popover") ||
				element.closest("#share-board-picker") ||
				element.closest("#share-theme-picker") ||
				element.closest("#text-toolbar") ||
				element.closest("#text-color-picker") ||
				element.closest("#text-list-menu") ||
				element.closest(".toolbar") ||
				element.closest("#zoom-indicator") ||
				element.closest("#canvas-tab-sync-status") ||
				element.closest("#canvas-save-status") ||
				element.closest("#canvas-asset-upload") ||
				element.closest(".asset-read-feedback") ||
				element.closest("#zoom-menu") ||
				element.closest("#canvas-no-access-state") ||
				element.closest("#share-toolbar") ||
				element.closest("#share-invite-popover") ||
				element.closest("#share-collaborator-popover") ||
				element.closest(".canvas-vertical-scrollbar") ||
				element.closest(".canvas-horizontal-scrollbar"),
		);
	}

	function isCanvasChromeTarget(target: EventTarget | null): boolean {
		return target instanceof Element && isCanvasChromeElement(target);
	}

	function findConnectionAtClientPoint(clientX: number, clientY: number): string | null {
		for (const element of document.elementsFromPoint(clientX, clientY)) {
			if (!(element instanceof Element)) {
				continue;
			}
			if (element.closest(".item") || isCanvasChromeElement(element)) {
				return null;
			}
			const connectionTarget = element.closest("[data-connection-id]");
			if (!(connectionTarget instanceof SVGElement)) {
				continue;
			}
			const connectionId = connectionTarget.getAttribute("data-connection-id");
			if (!connectionId) {
				continue;
			}
			if (currentBoard().connections.some((connection) => connection.id === connectionId)) {
				return connectionId;
			}
		}
		return null;
	}

	const contextMenuController = createCanvasContextMenu({
		dom: {
			canvas: dom.canvas,
			contextMenu: dom.contextMenu,
			createNoteAction: dom.createNoteAction,
			createGroupAction: dom.createGroupAction,
			createOrganizerAction: dom.createOrganizerAction,
			createImageAction: dom.createImageAction,
			renameGroupAction: dom.renameGroupAction,
			renameOrganizerAction: dom.renameOrganizerAction,
			replaceGroupBgAction: dom.replaceGroupBgAction,
			deleteGroupAction: dom.deleteGroupAction,
			deleteOrganizerAction: dom.deleteOrganizerAction,
			connectNoteAction: dom.connectNoteAction,
			deleteImageAction: dom.deleteImageAction,
			deleteConnectionAction: dom.deleteConnectionAction,
			deleteNoteAction: dom.deleteNoteAction,
			duplicateSelectionAction: dom.duplicateSelectionAction,
			deleteSelectionAction: dom.deleteSelectionAction,
		},
		deps: {
			onOpen: state => {
				themePickerControls?.close();
				itemCommandControls?.refreshMenu(state);
			},
			getViewportPoint,
			viewportToWorldPoint,
			canOpenCanvasMenu,
			findConnectionAtClientPoint,
			findGroup: (groupId) => Boolean(findGroupInCurrentBoard(groupId)),
			findOrganizer: (organizerId) => Boolean(findOrganizerInCurrentBoard(organizerId)),
			findNote: (noteId) => Boolean(findNoteInCurrentBoard(noteId)),
			findImage: (imageId) => Boolean(findImageInCurrentBoard(imageId)),
			hasConnection: (connectionId) =>
				currentBoard().connections.some((connection) => connection.id === connectionId),
			isSelectionContextItem: (itemId) =>
				selectedItemIds.size > 1 && selectedItemIds.has(itemId),
		},
	});

	function closeContextMenu(): void {
		contextMenuController.close();
	}

	const chromeLayout = createCanvasChromeLayout(dom.canvas, size => {
		tooltipControls.refresh();
		editingControls?.observeViewportSize(size);
		textToolbarController.repositionActive();
		editingControls?.refreshViewport();
	});
	const themeControls = createCanvasThemeControls({
		canvas: dom.canvas, theme: DEFAULT_CANVAS_THEME, onDidChange: () => chromeLayout.refresh(),
	});
	themePickerControls = createCanvasThemePickerControls({
		canvas: dom.canvas, themes: CANVAS_THEMES, themeControls,
		canOpen: () => !isHydratingPersistenceDocument && !isNavigatingDocument && canViewSharingForCurrentBoard(),
		onOpen: () => {
			tooltipControls.hide();
			boardPickerControls?.close();
			shareInviteControls.close();
			shareCollaboratorsController.closeRoster();
			shareCollaboratorPopoverControls?.close();
			zoomIndicatorControls.closeMenu();
			itemCommandControls?.close();
			closeContextMenu();
		},
	});
	noteEditHistory = createNoteEditHistoryController({
		state: canvasState, getScope: () => canEditCurrentBoard() ? getTabSyncScopeKey() : null,
		onChange: () => chromeControls?.refresh(),
	});
	editingControls = createEditingControls({
		canvas: dom.canvas, toolbar: dom.textToolbar, boldAction: dom.boldAction,
		colorAction: dom.textColorAction, colorPicker: dom.textColorPicker,
		listControl: dom.textListControl, listAction: dom.textListAction,
		listMenuAction: dom.textListMenuAction, listMenu: dom.textListMenu,
		doneAction: dom.editingDoneAction, camera: cameraControls,
		finishEditing: finishInlineEditing,
		getScope: () => canEditCurrentBoard()
			? JSON.stringify([getTabSyncScopeKey(), canvasState.getBoardStack()[0].id, currentBoard().id])
			: null,
		onCompositionChange: () => { chromeControls?.refresh(); boardPickerControls?.sync(); syncNoteChecklistAccess(); },
	});
	selectionMode = createCanvasSelectionMode({
		canvas: dom.canvas, selection: selectionControls, itemElements,
		getScope: getInteractionScope, viewportToWorldPoint,
		onChange: () => { chromeControls?.refresh(); syncNoteChecklistAccess(); },
	});
	chromeControls = createCanvasChromeControls({
		canvas: dom.canvas,
		getState: () => ({
			readable: canReadBoardById(currentBoard().id) && !isHydratingPersistenceDocument && !isNavigatingDocument && !returnToOwnHomeAfterHydration,
			editable: canEditCurrentBoard() && activeHistoryTransactions.size === 0 && !editingControls?.isComposing(),
			canUndo: canvasState.canUndoHistory() || Boolean(noteEditHistory?.hasChanges()),
			canRedo: canvasState.canRedoHistory() && !noteEditHistory?.hasChanges(),
			hasSelection: selectedItemIds.size > 0,
			selecting: Boolean(selectionMode?.isActive()),
			canSelect: activeHistoryTransactions.size === 0 && !editingControls?.isComposing(),
		}),
		finishEditing: () => {
			textToolbarController.blurActiveEditor();
			if (document.activeElement instanceof HTMLElement && dom.itemsLayer.contains(document.activeElement)) document.activeElement.blur();
			shareInviteControls.close();
			shareCollaboratorPopoverControls?.close();
			shareCollaboratorsController.closeRoster();
			zoomIndicatorControls.closeMenu();
			closeContextMenu();
			itemCommandControls?.close();
		},
		add: () => {
			selectionMode?.exit();
			clearConnectionPreview();
			const rect = dom.canvas.getBoundingClientRect();
			contextMenuController.openCanvasAt(rect.left + rect.width / 2, rect.top + rect.height / 2);
		},
		actions: () => {
			const item = itemElements.get([...selectedItemIds][0]);
			if (!item) return;
			const rect = item.getBoundingClientRect();
			contextMenuController.openAt(item, rect.left + rect.width / 2, rect.top + rect.height / 2);
		},
		undo: undoHistory, redo: redoHistory,
		select: () => {
			touchControls?.reset();
			clearConnectionPreview();
			selectionMode?.toggle();
		},
	});
	for (const surface of dom.canvas.querySelectorAll<HTMLElement>(".canvas-mode-status")) {
		for (const name of ["pointerdown", "mousedown", "click", "dblclick", "contextmenu", "wheel"]) {
			surface.addEventListener(name, event => event.stopPropagation());
		}
	}
	dom.canvas.querySelector("[data-cancel-connection]")?.addEventListener("click", clearConnectionPreview);

	function refreshConnectionHoverCursor(clientX: number, clientY: number): void {
		const hoveredConnectionId = findConnectionAtClientPoint(clientX, clientY);
		dom.canvas.classList.toggle("is-connection-hovering", Boolean(hoveredConnectionId));
	}

	function findBreadcrumbLinkElement(boardId: string): HTMLButtonElement | null {
		for (const candidate of dom.boardBreadcrumbs.querySelectorAll(".breadcrumbs-link")) {
			if (!(candidate instanceof HTMLButtonElement)) {
				continue;
			}
			if (candidate.dataset.boardId !== boardId) {
				continue;
			}
			return candidate;
		}

		return null;
	}

	function resolveBreadcrumbDropBoardAtClientPoint(
		clientX: number,
		clientY: number,
	): Board | null {
		for (const candidate of document.elementsFromPoint(clientX, clientY)) {
			if (!(candidate instanceof HTMLElement)) {
				continue;
			}
			const link = candidate.closest(".breadcrumbs-link");
			if (!(link instanceof HTMLButtonElement)) {
				continue;
			}
			const boardId = link.dataset.boardId;
			if (!boardId) {
				continue;
			}
			const board = canvasState.findBoardInPath(boardId);
			if (!board) {
				continue;
			}
			return board;
		}
		return null;
	}

	function setActiveDropTargetBreadcrumbBoard(boardId: string | null): void {
		if (activeDropTargetBreadcrumbBoardId === boardId) {
			return;
		}

		if (activeDropTargetBreadcrumbBoardId) {
			const previous = findBreadcrumbLinkElement(activeDropTargetBreadcrumbBoardId);
			previous?.classList.remove("is-drop-target");
		}

		activeDropTargetBreadcrumbBoardId = boardId;
		if (!activeDropTargetBreadcrumbBoardId) {
			return;
		}

		const next = findBreadcrumbLinkElement(activeDropTargetBreadcrumbBoardId);
		next?.classList.add("is-drop-target");
	}

	function refreshBoardHeader(): void {
		const boardPath = canvasState.getBoardStack();
		const access = permissionsController.getAccessState();
		const scope = { ...activePersistenceContext };
		renderCanvasBreadcrumbs({
			element: dom.boardBreadcrumbs,
			boardPath,
			ancestors: access.canRead && access.scopeBoardId === boardPath[0]?.id ? access.readableAncestors ?? [] : [],
			onNavigateLive: index => {
				if (canReadBoardById(boardPath[index].id) && canvasState.navigateToPathIndex(index)) renderBoard();
			},
			onNavigateAncestor: board => {
				void boardNavigation.navigate({ ...scope, boardId: board.boardId, boardTitle: board.boardTitle }).catch((error: unknown) => {
					console.error("Could not open the ancestor board.", error);
					statusPillController.show({
						message: `Could not open ${board.boardTitle}. Please try again.`, tone: "error", icon: "cross",
					});
				});
			},
		});

		const activeBoardTitle = (currentBoard().title || "Home").trim() || "Home";
		document.title = `Notes | ${activeBoardTitle}`;
		publishCurrentPageTitleToHost();
	}

	function canOpenCanvasMenu(eventTarget: EventTarget | null): boolean {
		return !(
			eventTarget instanceof HTMLElement &&
			(eventTarget.closest(".item") || isCanvasChromeElement(eventTarget))
		);
	}

	function findGroupInCurrentBoard(groupId: string): GroupItem | undefined {
		const items = currentBoard().items;
		return items.find(
			(item): item is GroupItem => item.type === "group" && item.id === groupId,
		);
	}

	function findOrganizerInCurrentBoard(organizerId: string): OrganizerItem | undefined {
		const items = currentBoard().items;
		return items.find(
			(item): item is OrganizerItem => item.type === "organizer" && item.id === organizerId,
		);
	}

	function findNoteInCurrentBoard(noteId: string): NoteItem | undefined {
		const items = currentBoard().items;
		return items.find((item): item is NoteItem => item.type === "note" && item.id === noteId);
	}

	function growGroupWidthToFitTitle(
		groupItem: HTMLElement,
		input: HTMLInputElement,
		group: GroupItem,
	): void {
		const measuredText = (input.value || "Untitled group").trim() || "Untitled group";
		const canvas = document.createElement("canvas");
		const context = canvas.getContext("2d");
		if (!context) {
			return;
		}

		const inputStyles = window.getComputedStyle(input);
		context.font = `${inputStyles.fontStyle} ${inputStyles.fontVariant} ${inputStyles.fontWeight} ${inputStyles.fontSize} ${inputStyles.fontFamily}`;
		let textWidth = context.measureText(measuredText).width;
		const letterSpacing = parseFloat(inputStyles.letterSpacing);
		if (!Number.isNaN(letterSpacing)) {
			textWidth += Math.max(0, measuredText.length - 1) * letterSpacing;
		}

		const styles = window.getComputedStyle(groupItem);
		const horizontalPadding =
			parseFloat(styles.paddingLeft) +
			parseFloat(styles.paddingRight) +
			parseFloat(styles.borderLeftWidth) +
			parseFloat(styles.borderRightWidth);
		const minimumWidth = groupItem.classList.contains("is-editing")
			? GROUP_WIDTH
			: (group.width ?? GROUP_WIDTH);
		const requiredWidth = Math.max(minimumWidth, Math.ceil(textWidth + horizontalPadding + 2));
		if (!group.width || requiredWidth !== group.width) {
			group.width = requiredWidth;
			groupItem.style.width = `${group.width}px`;
		}
	}

	function reflowContainingOrganizer(item: ContainableItem): void {
		if (!item.parentOrganizerId) {
			return;
		}

		layoutOrganizerItems(item.parentOrganizerId);
		renderConnections();
		refreshConnectionPreview();
	}

	function findImageInCurrentBoard(imageId: string): ImageItem | undefined {
		const items = currentBoard().items;
		return items.find((item): item is ImageItem => item.type === "image" && item.id === imageId);
	}

	function resolveOrganizerForDroppedItem(
		item: ContainableItem,
		itemElement: HTMLElement,
	): OrganizerItem | null {
		const center = getElementCenter(itemElement);
		return resolveOrganizerForPoint(center, item.id);
	}

	function resolveOrganizerForPoint(
		point: Point,
		ignoreItemId?: string,
	): OrganizerItem | null {
		return resolveOrganizerForPointImpl(
			point,
			currentBoard(),
			ORGANIZER_HEADER_HEIGHT,
			ignoreItemId,
		);
	}

	function resolveGroupForPoint(
		point: Point,
		ignoreItemIds?: Set<string>,
	): GroupItem | null {
		return resolveGroupForPointImpl({
			point,
			board: currentBoard(),
			getElement: (id) => itemElements.get(id),
			ignoreItemIds,
		});
	}

	function clampInsideOrganizer(
		item: ContainableItem,
		itemElement: HTMLElement,
		organizer: OrganizerItem,
	): void {
		const bounds = getOrganizerBodyBoundsImpl(organizer, ORGANIZER_HEADER_HEIGHT);
		const itemWidth = itemElement.offsetWidth || NOTE_WIDTH;
		const itemHeight = itemElement.offsetHeight || NOTE_HEIGHT;
		const maxX = Math.max(bounds.left, bounds.right - itemWidth);
		const maxY = Math.max(bounds.top, bounds.bottom - itemHeight);
		item.x = Math.min(Math.max(item.x, bounds.left), maxX);
		item.y = Math.min(Math.max(item.y, bounds.top), maxY);
		itemElement.style.left = `${item.x}px`;
		itemElement.style.top = `${item.y}px`;
	}

	function layoutOrganizerItems(organizerId: string): void {
		layoutOrganizerItemsImpl({
			board: currentBoard(),
			organizerId,
			getElement: (id) => itemElements.get(id),
			getItemFallbackSize,
			headerHeight: ORGANIZER_HEADER_HEIGHT,
		});
	}

	function canConnectItem(item: CanvasItem): boolean {
		return item.type === "note" || item.type === "image";
	}

	function beginConnectionFromItem(itemId: string): void {
		const scope = getInteractionScope();
		const item = currentBoard().items.find(candidate => candidate.id === itemId);
		if (!scope || !canEditCurrentBoard() || !item || !canConnectItem(item)) {
			return;
		}
		selectionMode?.exit();
		connectionDraft = { fixedItemId: itemId, scope };
		syncNoteChecklistAccess();
		const status = dom.canvas.querySelector<HTMLElement>("[data-connection-status]");
		if (status) status.hidden = false;
		const sourceElement = itemElements.get(itemId);
		connectionPreviewMousePoint = sourceElement ? getElementCenter(sourceElement) : null;
		closeContextMenu();
		refreshConnectionPreview();
	}

	function hideTextToolbar(): void {
		textToolbarController.hide();
	}

	function positionTextToolbar(editor: HTMLElement): void {
		textToolbarController.positionToolbar(editor);
	}

	function refreshBoldButtonState(): void {
		textToolbarController.refreshBoldButtonState();
	}

	function syncEditorTypingBold(desiredBold: boolean): void {
		textToolbarController.syncEditorTypingBold(desiredBold);
	}

	function showTextToolbarFor(editor: HTMLElement, note: NoteItem): void {
		textToolbarController.showFor(editor, note);
	}

	function placeCaretNearPoint(editor: HTMLElement, clientX: number, clientY: number): void {
		textToolbarController.placeCaretNearPoint(editor, clientX, clientY);
	}

	function normalizeRichEditorContent(editor: HTMLElement): void {
		textToolbarController.normalizeRichEditorContent(editor);
	}

	function getSnapTargetCenters(item: CanvasItem, excludedItemIds: Set<string>): Point[] {
		const centers: Point[] = [];
		const draggingOutsideOrganizer =
			item.type === "organizer" || (isContainableItem(item) && !item.parentOrganizerId);
		for (const [otherItemId, element] of itemElements.entries()) {
			if (otherItemId === item.id || excludedItemIds.has(otherItemId)) {
				continue;
			}

			const otherItem = currentBoard().items.find((candidate) => candidate.id === otherItemId);
			if (!otherItem) {
				continue;
			}
			if (
				draggingOutsideOrganizer &&
				isContainableItem(otherItem) &&
				Boolean(otherItem.parentOrganizerId)
			) {
				continue;
			}
			centers.push(getElementCenter(element));
		}

		return centers;
	}

	function getSnappedDragDelta(
		item: CanvasItem,
		element: HTMLElement,
		proposedDx: number,
		proposedDy: number,
		excludedItemIds: Set<string>,
		previousSnap: { x: number | null; y: number | null },
	): { dx: number; dy: number; snapX: number | null; snapY: number | null } {
		const snapTargets = getSnapTargetCenters(item, excludedItemIds);
		if (snapTargets.length === 0) {
			return { dx: proposedDx, dy: proposedDy, snapX: null, snapY: null };
		}

		const currentCenter = getElementCenter(element);
		const proposedCenter = {
			x: currentCenter.x + proposedDx,
			y: currentCenter.y + proposedDy,
		};

		const resolveAxisSnap = (
			proposedValue: number,
			targetValues: number[],
			previousAxisSnap: number | null,
		): { snap: number | null; delta: number } => {
			const findClosestTarget = (value: number): number | null => {
				let closest: number | null = null;
				let closestDistance = Number.POSITIVE_INFINITY;
				for (const targetValue of targetValues) {
					const distance = Math.abs(targetValue - value);
					if (distance < closestDistance) {
						closest = targetValue;
						closestDistance = distance;
					}
				}
				return closest;
			};

			if (previousAxisSnap !== null) {
				const matchingTarget = findClosestTarget(previousAxisSnap);
				if (matchingTarget !== null) {
					const releaseDelta = matchingTarget - proposedValue;
					if (Math.abs(releaseDelta) <= DRAG_SNAP_RELEASE_DISTANCE) {
						return { snap: matchingTarget, delta: releaseDelta };
					}
				}
			}

			const nearestTarget = findClosestTarget(proposedValue);
			if (nearestTarget === null) {
				return { snap: null, delta: 0 };
			}

			const snapDelta = nearestTarget - proposedValue;
			if (Math.abs(snapDelta) > DRAG_SNAP_DISTANCE) {
				return { snap: null, delta: 0 };
			}

			return { snap: nearestTarget, delta: snapDelta };
		};

		const xSnap = resolveAxisSnap(
			proposedCenter.x,
			snapTargets.map((target) => target.x),
			previousSnap.x,
		);
		const ySnap = resolveAxisSnap(
			proposedCenter.y,
			snapTargets.map((target) => target.y),
			previousSnap.y,
		);

		return {
			dx: proposedDx + xSnap.delta,
			dy: proposedDy + ySnap.delta,
			snapX: xSnap.snap,
			snapY: ySnap.snap,
		};
	}

	function clearConnectionPreview(): void {
		connectionDraft = null;
		syncNoteChecklistAccess();
		connectionPreviewMousePoint = null;
		dom.connectionPreview.style.display = "none";
		dom.connectionPreview.setAttribute("visibility", "hidden");
		const status = dom.canvas.querySelector<HTMLElement>("[data-connection-status]");
		if (status) status.hidden = true;
	}

	function refreshSelectedItemUI(): void {
		selectionControls.refreshSelectedItemUI(itemElements);
	}

	function setSingleSelectedItem(id: string | null): void {
		selectionControls.setSingleSelectedItem(itemElements, id);
	}

	function stopMarqueeSelection(): void {
		selectionControls.stopMarqueeSelection();
	}

	function hideSnapGuides(): void {
		selectionControls.hideSnapGuides();
	}

	function showSnapGuides(x: number | null, y: number | null): void {
		selectionControls.showSnapGuides(x, y, worldToViewportPoint);
	}

	function refreshOrganizerInsertGuide(): void {
		if (!activeOrganizerInsertPreview) {
			organizerInsertGuide.hidden = true;
			return;
		}

		const leftViewportPoint = worldToViewportPoint({
			x: activeOrganizerInsertPreview.leftWorld,
			y: activeOrganizerInsertPreview.lineWorldY,
		});
		const rightViewportPoint = worldToViewportPoint({
			x: activeOrganizerInsertPreview.rightWorld,
			y: activeOrganizerInsertPreview.lineWorldY,
		});
		const left = Math.min(leftViewportPoint.x, rightViewportPoint.x);
		const width = Math.max(1, Math.abs(rightViewportPoint.x - leftViewportPoint.x));
		organizerInsertGuide.style.left = `${left}px`;
		organizerInsertGuide.style.width = `${width}px`;
		organizerInsertGuide.style.top = `${leftViewportPoint.y}px`;
		organizerInsertGuide.hidden = false;
	}

	function setActiveDropTargetOrganizer(organizerId: string | null): void {
		if (activeDropTargetOrganizerId === organizerId) {
			return;
		}

		if (activeDropTargetOrganizerId) {
			const previous = itemElements.get(activeDropTargetOrganizerId);
			previous?.classList.remove("is-drop-target");
		}

		activeDropTargetOrganizerId = organizerId;
		if (activeDropTargetOrganizerId) {
			const next = itemElements.get(activeDropTargetOrganizerId);
			next?.classList.add("is-drop-target");
		}
	}

	function setActiveDropTargetGroup(groupId: string | null): void {
		if (activeDropTargetGroupId === groupId) {
			return;
		}

		if (activeDropTargetGroupId) {
			const previous = itemElements.get(activeDropTargetGroupId);
			previous?.classList.remove("is-drop-target");
		}

		activeDropTargetGroupId = groupId;
		if (activeDropTargetGroupId) {
			const next = itemElements.get(activeDropTargetGroupId);
			next?.classList.add("is-drop-target");
		}
	}

	function triggerGroupFeedPunch(groupId: string): void {
		const groupElement = itemElements.get(groupId);
		if (!groupElement) {
			return;
		}

		groupElement.classList.remove("is-fed-punch");
		void groupElement.offsetWidth;
		groupElement.classList.add("is-fed-punch");
		window.setTimeout(() => {
			groupElement.classList.remove("is-fed-punch");
		}, GROUP_FEED_PUNCH_MS);
	}

	function animateItemsIntoDropTarget(
		movedItemIds: Set<string>,
		targetElement: HTMLElement | null,
	): Promise<void> {
		if (!targetElement) {
			return Promise.resolve();
		}

		const targetCenter = getElementCenter(targetElement);
		const animatedElements: HTMLElement[] = [];
		for (const movedItemId of movedItemIds) {
			const movedElement = itemElements.get(movedItemId);
			if (!movedElement || movedElement === targetElement) {
				continue;
			}
			const elementCenter = getElementCenter(movedElement);
			movedElement.style.setProperty(
				"--group-feed-dx",
				`${targetCenter.x - elementCenter.x}px`,
			);
			movedElement.style.setProperty(
				"--group-feed-dy",
				`${targetCenter.y - elementCenter.y}px`,
			);
			animatedElements.push(movedElement);
		}

		if (animatedElements.length === 0) {
			return Promise.resolve();
		}

		return new Promise((resolve) => {
			window.requestAnimationFrame(() => {
				for (const animatedElement of animatedElements) {
					animatedElement.classList.add("is-group-feeding");
				}
				window.setTimeout(() => {
					for (const animatedElement of animatedElements) {
						animatedElement.classList.remove("is-group-feeding");
						animatedElement.style.removeProperty("--group-feed-dx");
						animatedElement.style.removeProperty("--group-feed-dy");
					}
					resolve();
				}, GROUP_FEED_ANIMATION_MS);
			});
		});
	}

	function clearOrganizerInsertPreview(): void {
		if (!activeOrganizerInsertPreview) {
			return;
		}

		const organizerElement = itemElements.get(activeOrganizerInsertPreview.organizerId);
		if (organizerElement) {
			organizerElement.classList.remove("is-insert-preview");
		}

		activeOrganizerInsertPreview = null;
		organizerInsertGuide.hidden = true;
	}

	function setOrganizerInsertPreview(
		organizerId: string,
		insertIndex: number,
		lineOffsetY: number,
	): void {
		if (
			activeOrganizerInsertPreview &&
			activeOrganizerInsertPreview.organizerId !== organizerId
		) {
			const previous = itemElements.get(activeOrganizerInsertPreview.organizerId);
			if (previous) {
				previous.classList.remove("is-insert-preview");
			}
		}

		const organizerElement = itemElements.get(organizerId);
		const organizer = findOrganizerInCurrentBoard(organizerId);
		if (!organizerElement || !organizer) {
			activeOrganizerInsertPreview = null;
			organizerInsertGuide.hidden = true;
			return;
		}
		const organizerBodyBounds = getOrganizerBodyBoundsImpl(organizer, ORGANIZER_HEADER_HEIGHT);
		const lineWorldY = organizer.y + lineOffsetY;

		organizerElement.classList.add("is-insert-preview");
		activeOrganizerInsertPreview = {
			organizerId,
			insertIndex,
			leftWorld: organizerBodyBounds.left,
			rightWorld: organizerBodyBounds.right,
			lineWorldY,
		};
		refreshOrganizerInsertGuide();
	}

	function getOrganizerContainedItemBounds(
		organizerId: string,
	): OrganizerContainedItemBounds[] {
		return currentBoard().items
			.filter(
				(candidate): candidate is ContainableItem =>
					isContainableItem(candidate) && candidate.parentOrganizerId === organizerId,
			)
			.map((item) => {
				const element = itemElements.get(item.id);
				const fallbackSize = getItemFallbackSize(item);
				return {
					itemId: item.id,
					top: element?.offsetTop ?? item.y,
					height: element?.offsetHeight ?? fallbackSize.height,
				};
			});
	}

	function resolveOrganizerInsertPreview(
		organizer: OrganizerItem,
		movedItemId: string,
		pointerY: number,
	): { insertIndex: number; lineOffsetY: number } {
		const itemBounds = getOrganizerContainedItemBounds(organizer.id);
		const insertIndex = getOrganizerVerticalInsertIndex({
			pointerY,
			itemBounds,
			excludeItemId: movedItemId,
		});
		const sortedBounds = itemBounds
			.filter((candidate) => candidate.itemId !== movedItemId)
			.sort((left, right) => left.top - right.top);
		const organizerBodyBounds = getOrganizerBodyBoundsImpl(organizer, ORGANIZER_HEADER_HEIGHT);
		let lineWorldY = organizerBodyBounds.top;
		if (insertIndex <= 0 || sortedBounds.length === 0) {
			lineWorldY = organizerBodyBounds.top;
		} else if (insertIndex >= sortedBounds.length) {
			const last = sortedBounds[sortedBounds.length - 1];
			lineWorldY = last.top + last.height + ORGANIZER_GRID_SIZE;
		} else {
			const previous = sortedBounds[insertIndex - 1];
			const next = sortedBounds[insertIndex];
			const previousBottom = previous.top + previous.height;
			lineWorldY = previousBottom + (next.top - previousBottom) / 2;
		}

		const minimumLineOffsetY = organizerBodyBounds.top - organizer.y;
		const maximumLineOffsetY = organizer.height - ORGANIZER_BODY_INSET;
		const lineOffsetY = Math.min(
			Math.max(lineWorldY - organizer.y, minimumLineOffsetY),
			maximumLineOffsetY,
		);
		return { insertIndex, lineOffsetY };
	}

	const itemActions = createItemActions({
		getBoard: currentBoard,
		selectedItemIds,
		clearConnectionDraftForItem: (itemId) => {
			if (connectionDraft?.fixedItemId === itemId) {
				clearConnectionPreview();
			}
		},
		layoutOrganizerItems,
	});
	let clipboardSource: { scope: string; boardId: string } | null = null;
	function syncItemClipboard(): boolean {
		if (clipboardSource && (clipboardSource.scope !== JSON.stringify([getTabSyncScopeKey(), canvasState.getBoardStack()[0].id]) ||
			!canReadBoardById(clipboardSource.boardId))) {
			itemActions.clearClipboard();
			clipboardSource = null;
		}
		return itemActions.hasCopiedItems();
	}
	function pasteCopiedItemsAt(point: Point): void {
		if (!canEditCurrentBoard() || !syncItemClipboard()) return;
		const token = beginHistoryTransaction();
		if (!itemActions.pasteCopiedItemsAt(point.x, point.y)) { cancelHistoryTransaction(token); return; }
		renderBoard();
		commitHistoryTransaction(token);
	}
	itemCommandControls = createItemCommandControls({
		canvas: dom.canvas, getBoard: currentBoard, getBoardStack: () => canvasState.getBoardStack(),
		canReadBoard: canReadBoardById, canEditBoard: canEditBoardById,
		layoutOrganizer: layoutOrganizerItems,
		setSelection: ids => selectionControls.setSelectedItems(itemElements, ids),
		getScope: () => canEditCurrentBoard() && !editingControls?.isComposing() ? getInteractionScope() : null,
		getTargets: () => contextMenuController.getActionTargetIds(selectedItemIds), closeMenu: closeContextMenu,
		copy: copyItemsByIds, canPaste: syncItemClipboard, paste: pasteCopiedItemsAt,
		mutate: action => {
			const token = beginHistoryTransaction();
			action();
			renderBoard();
			commitHistoryTransaction(token);
		},
		edit: item => {
			selectionMode?.exit();
			if (item.type === "group") groupItemRenderDeps.openBoard(item);
			else {
				const element = itemElements.get(item.id);
				if (element) {
					const rect = element.getBoundingClientRect();
					editNoteItemElement(element, rect.left + rect.width / 2, rect.top + rect.height / 2);
				}
			}
		},
	});

	function removeNoteById(noteId: string): boolean {
		if (!canEditCurrentBoard()) {
			return false;
		}
		const historyToken = beginHistoryTransaction();
		const removed = itemActions.removeNoteById(noteId);
		if (!removed) {
			cancelHistoryTransaction(historyToken);
			return false;
		}
		commitHistoryTransaction(historyToken);
		return true;
	}

	function removeGroupById(groupId: string): boolean {
		if (!canEditCurrentBoard()) {
			return false;
		}
		const historyToken = beginHistoryTransaction();
		const removed = itemActions.removeGroupById(groupId);
		if (!removed) {
			cancelHistoryTransaction(historyToken);
			return false;
		}
		commitHistoryTransaction(historyToken);
		return true;
	}

	function removeImageById(imageId: string): boolean {
		if (!canEditCurrentBoard()) {
			return false;
		}
		const historyToken = beginHistoryTransaction();
		const removed = itemActions.removeImageById(imageId);
		if (!removed) {
			cancelHistoryTransaction(historyToken);
			return false;
		}
		commitHistoryTransaction(historyToken);
		return true;
	}

	function removeOrganizerById(organizerId: string): boolean {
		if (!canEditCurrentBoard()) {
			return false;
		}
		const historyToken = beginHistoryTransaction();
		const removed = itemActions.removeOrganizerById(organizerId);
		if (!removed) {
			cancelHistoryTransaction(historyToken);
			return false;
		}
		commitHistoryTransaction(historyToken);
		return true;
	}

	function deleteSelectedItems(): boolean {
		if (!canEditCurrentBoard()) {
			return false;
		}
		const historyToken = beginHistoryTransaction();
		const removedAny = itemActions.deleteSelectedItems();
		if (!removedAny) {
			cancelHistoryTransaction(historyToken);
			return false;
		}
		commitHistoryTransaction(historyToken);
		return true;
	}

	function deleteItemsByIds(itemIds: Set<string>): boolean {
		if (!canEditCurrentBoard()) {
			return false;
		}
		const historyToken = beginHistoryTransaction();
		const removedAny = itemActions.deleteItemsByIds(itemIds);
		if (!removedAny) {
			cancelHistoryTransaction(historyToken);
			return false;
		}
		commitHistoryTransaction(historyToken);
		return true;
	}

	function duplicateItemsByIds(itemIds: Set<string>): boolean {
		if (!canEditCurrentBoard()) {
			return false;
		}
		const historyToken = beginHistoryTransaction();
		const duplicated = itemActions.duplicateItemsByIds(itemIds);
		if (!duplicated) {
			cancelHistoryTransaction(historyToken);
			return false;
		}
		commitHistoryTransaction(historyToken);
		return true;
	}

	function copyItemsByIds(itemIds: Set<string>): boolean {
		if (!getInteractionScope()) return false;
		const copied = itemActions.copyItemsByIds(itemIds);
		if (copied) clipboardSource = { scope: JSON.stringify([getTabSyncScopeKey(), canvasState.getBoardStack()[0].id]), boardId: currentBoard().id };
		return copied;
	}

	function pasteCopiedItemsNearPointer(): boolean {
		if (!canEditCurrentBoard() || !syncItemClipboard()) {
			return false;
		}
		const worldPoint = getPreferredPasteWorldPoint();
		const historyToken = beginHistoryTransaction();
		const pasted = itemActions.pasteCopiedItemsAt(worldPoint.x, worldPoint.y);
		if (!pasted) {
			cancelHistoryTransaction(historyToken);
			return false;
		}
		commitHistoryTransaction(historyToken);
		return true;
	}

	function renderConnections(): void {
		const board = currentBoard();
		board.connections = renderConnectionsLayer({
			connections: board.connections,
			itemElements,
			connectionsPermanent: dom.connectionsPermanent,
			svgNs: SVG_NS,
			markerEnd: "url(#connection-arrowhead)",
		});
		scrollbarsControls.scheduleRefresh();
	}

	function refreshConnectionPreview(): void {
		if (!connectionDraft || !connectionPreviewMousePoint) {
			dom.connectionPreview.style.display = "none";
			dom.connectionPreview.setAttribute("visibility", "hidden");
			return;
		}

		const fixedElement = itemElements.get(connectionDraft.fixedItemId);
		if (!fixedElement) {
			clearConnectionPreview();
			return;
		}

		const fixedAnchor = getClosestEdgeAnchor(fixedElement, connectionPreviewMousePoint);
		dom.connectionPreview.setAttribute("x1", String(fixedAnchor.x));
		dom.connectionPreview.setAttribute("y1", String(fixedAnchor.y));
		dom.connectionPreview.setAttribute("x2", String(connectionPreviewMousePoint.x));
		dom.connectionPreview.setAttribute("y2", String(connectionPreviewMousePoint.y));
		dom.connectionPreview.setAttribute("marker-end", "url(#connection-arrowhead)");
		dom.connectionPreview.style.display = "inline";
		dom.connectionPreview.setAttribute("visibility", "visible");
	}

	function clearBrowserSelection(): void {
		const selection = window.getSelection();
		if (selection) {
			selection.removeAllRanges();
		}
	}

	function exitInlineEditMode(
		container: HTMLElement,
		input: HTMLInputElement | HTMLTextAreaElement,
	): void {
		input.selectionStart = 0;
		input.selectionEnd = 0;
		input.disabled = true;
		container.classList.remove("is-editing");
		clearBrowserSelection();
	}

	function startGroupEditingById(groupId: string): void {
		selectionMode?.exit();
		if (!canEditCurrentBoard()) {
			return;
		}
		for (const candidate of dom.canvas.querySelectorAll(".group-item")) {
			if (!(candidate instanceof HTMLElement)) {
				continue;
			}
			if (candidate.dataset.itemId !== groupId) {
				continue;
			}

			const input = candidate.querySelector("input");
			if (!(input instanceof HTMLInputElement)) {
				return;
			}

			candidate.classList.add("is-editing");
			input.disabled = false;
			input.focus();
			input.select();
			return;
		}
	}

	function startOrganizerEditingById(organizerId: string): void {
		selectionMode?.exit();
		if (!canEditCurrentBoard()) {
			return;
		}
		for (const candidate of dom.canvas.querySelectorAll(".organizer-item")) {
			if (!(candidate instanceof HTMLElement)) {
				continue;
			}
			if (candidate.dataset.itemId !== organizerId) {
				continue;
			}

			const input = candidate.querySelector(".organizer-header input");
			if (!(input instanceof HTMLInputElement)) {
				return;
			}

			candidate.classList.add("is-editing");
			input.disabled = false;
			input.focus();
			input.select();
			return;
		}
	}

	function makeDraggable(element: HTMLElement, item: CanvasItem): void {
		let dragAllowed = false;
		let draggedIds: string[] = [item.id];
		let draggedOrganizerIds = new Set<string>();
		let snapExcludedIds = new Set<string>();
		let lastDragPointerWorld: Point | null = null;
		let dragStartPointerWorld: Point | null = null;
		const dragStartPositions = new Map<string, Point>();
		let activeSnapX: number | null = null;
		let activeSnapY: number | null = null;
		let dragHistoryToken: number | null = null;

		const commitDragHistory = (): void => {
			commitHistoryTransaction(dragHistoryToken);
			dragHistoryToken = null;
		};

		interact(element).styleCursor(false).draggable({
			ignoreFrom:
				"input, textarea, [contenteditable='true'], .item-resize-handle",
			listeners: {
				start(event) {
					dragAllowed = canEditCurrentBoard() && !selectionMode?.isActive() && !connectionDraft;
					if (!dragAllowed) {
						event.interaction.stop();
						return;
					}
					dragHistoryToken = beginHistoryTransaction();
					structuralGestures.begin(dragHistoryToken, event.interaction);
					closeContextMenu();
					hideSnapGuides();
					setActiveDropTargetOrganizer(null);
					setActiveDropTargetGroup(null);
					setActiveDropTargetBreadcrumbBoard(null);
					clearOrganizerInsertPreview();
					const pointerWorld = getDragEventWorldPoint(event as DragPointerLikeEvent);
					lastDragPointerWorld = pointerWorld;
					dragStartPointerWorld = pointerWorld;
					dragStartPositions.clear();
					activeSnapX = null;
					activeSnapY = null;
					draggedIds =
						selectedItemIds.size > 1 && selectedItemIds.has(item.id)
							? Array.from(selectedItemIds)
							: [item.id];
					draggedOrganizerIds = new Set(
						draggedIds.filter((id) =>
							currentBoard().items.some(
								(candidate) => candidate.type === "organizer" && candidate.id === id,
							),
						),
					);
					snapExcludedIds = new Set(draggedIds);
					for (const draggedId of draggedIds) {
						const draggedItem = currentBoard().items.find(
							(candidate) => candidate.id === draggedId,
						);
						if (!draggedItem) {
							continue;
						}
						dragStartPositions.set(draggedId, {
							x: draggedItem.x,
							y: draggedItem.y,
						});
					}
					for (const organizerId of draggedOrganizerIds) {
						for (const candidate of currentBoard().items) {
							if (
								isContainableItem(candidate) &&
								candidate.parentOrganizerId === organizerId
							) {
								snapExcludedIds.add(candidate.id);
							}
						}
					}
				},
				move(event) {
					if (!dragAllowed) {
						return;
					}
					if (!(event.target instanceof HTMLElement)) {
						return;
					}

					const worldDelta = {
						x:
							viewportToWorldPoint({ x: event.dx, y: event.dy }).x -
							viewportToWorldPoint({ x: 0, y: 0 }).x,
						y:
							viewportToWorldPoint({ x: event.dx, y: event.dy }).y -
							viewportToWorldPoint({ x: 0, y: 0 }).y,
					};
					let appliedDx = worldDelta.x;
					let appliedDy = worldDelta.y;
					const pointerClient = getDragEventClientPoint(event as DragPointerLikeEvent);
					const pointerWorld = getDragEventWorldPoint(event as DragPointerLikeEvent);
					if (pointerWorld) {
						lastDragPointerWorld = pointerWorld;
					}
					if (!dragStartPointerWorld && pointerWorld) {
						dragStartPointerWorld = pointerWorld;
					}

					const draggedItems: Array<{ data: CanvasItem; element: HTMLElement }> = [];
					for (const id of draggedIds) {
						const data = currentBoard().items.find((candidate) => candidate.id === id);
						const selectedElement = itemElements.get(id);
						if (!data || !selectedElement) {
							continue;
						}

						draggedItems.push({ data, element: selectedElement });
					}

					if (draggedItems.length === 0) {
						hideSnapGuides();
						setActiveDropTargetOrganizer(null);
						setActiveDropTargetGroup(null);
						setActiveDropTargetBreadcrumbBoard(null);
						clearOrganizerInsertPreview();
						activeSnapX = null;
						activeSnapY = null;
						return;
					}

					const primaryDragged = draggedItems.length === 1 ? draggedItems[0] : null;
					const primaryStart = primaryDragged
						? dragStartPositions.get(primaryDragged.data.id)
						: null;
					if (primaryDragged && primaryStart && dragStartPointerWorld && pointerWorld) {
						const pointerDisplacement = {
							x: pointerWorld.x - dragStartPointerWorld.x,
							y: pointerWorld.y - dragStartPointerWorld.y,
						};
						const intendedPosition = {
							x: primaryStart.x + pointerDisplacement.x,
							y: primaryStart.y + pointerDisplacement.y,
						};
						appliedDx = intendedPosition.x - primaryDragged.data.x;
						appliedDy = intendedPosition.y - primaryDragged.data.y;
					}
					const ignoredDropTargetIds = new Set(draggedIds);
					const hoveredBreadcrumbBoardCandidate =
						pointerClient
							? resolveBreadcrumbDropBoardAtClientPoint(
									pointerClient.x,
									pointerClient.y,
								)
							: null;
					const hoveredBreadcrumbBoard =
						hoveredBreadcrumbBoardCandidate &&
						canEditBoardById(hoveredBreadcrumbBoardCandidate.id)
							? hoveredBreadcrumbBoardCandidate
							: null;
					const hoveredDropGroupCandidate = hoveredBreadcrumbBoard
						? null
						: pointerWorld
							? resolveGroupForPoint(pointerWorld, ignoredDropTargetIds)
							: primaryDragged
								? resolveGroupForPoint(
										{
											x:
												primaryDragged.element.offsetLeft +
												primaryDragged.element.offsetWidth / 2 +
												appliedDx,
											y:
												primaryDragged.element.offsetTop +
												primaryDragged.element.offsetHeight / 2 +
												appliedDy,
										},
										ignoredDropTargetIds,
									)
								: null;
					const hoveredDropGroup =
						hoveredDropGroupCandidate &&
						canEditBoardById(hoveredDropGroupCandidate.board.id)
							? hoveredDropGroupCandidate
							: null;
					const hoveredDropOrganizer =
						!hoveredBreadcrumbBoard &&
						!hoveredDropGroup &&
						primaryDragged &&
						isContainableItem(primaryDragged.data)
							? pointerWorld && primaryDragged.data.id === item.id
								? resolveOrganizerForPoint(pointerWorld, primaryDragged.data.id)
								: resolveOrganizerForPoint(
										{
											x:
												primaryDragged.element.offsetLeft +
												primaryDragged.element.offsetWidth / 2 +
												appliedDx,
											y:
												primaryDragged.element.offsetTop +
												primaryDragged.element.offsetHeight / 2 +
												appliedDy,
										},
										primaryDragged.data.id,
									)
							: null;
					setActiveDropTargetBreadcrumbBoard(hoveredBreadcrumbBoard?.id ?? null);
					setActiveDropTargetGroup(hoveredDropGroup?.id ?? null);
					setActiveDropTargetOrganizer(hoveredDropOrganizer?.id ?? null);
					if (
						primaryDragged &&
						isContainableItem(primaryDragged.data) &&
						hoveredDropOrganizer &&
						!hoveredDropGroup
					) {
						const previewPointerY =
							pointerWorld?.y ??
							(primaryDragged.element.offsetTop +
								primaryDragged.element.offsetHeight / 2 +
								appliedDy);
						const preview = resolveOrganizerInsertPreview(
							hoveredDropOrganizer,
							primaryDragged.data.id,
							previewPointerY,
						);
						setOrganizerInsertPreview(
							hoveredDropOrganizer.id,
							preview.insertIndex,
							preview.lineOffsetY,
						);
					} else {
						clearOrganizerInsertPreview();
					}
					const singleDraggedItem = draggedItems.length === 1 ? draggedItems[0].data : null;
					const isOrganizerManagedItem =
						singleDraggedItem &&
						isContainableItem(singleDraggedItem) &&
						Boolean(singleDraggedItem.parentOrganizerId);
					if (
						draggedItems.length === 1 &&
						!isOrganizerManagedItem &&
						!hoveredDropOrganizer &&
						!hoveredDropGroup &&
						!hoveredBreadcrumbBoard
					) {
						const snapped = getSnappedDragDelta(
							draggedItems[0].data,
							draggedItems[0].element,
							appliedDx,
							appliedDy,
							snapExcludedIds,
							{ x: activeSnapX, y: activeSnapY },
						);
						appliedDx = snapped.dx;
						appliedDy = snapped.dy;
						activeSnapX = snapped.snapX;
						activeSnapY = snapped.snapY;
						showSnapGuides(snapped.snapX, snapped.snapY);
					} else {
						activeSnapX = null;
						activeSnapY = null;
						hideSnapGuides();
					}

					for (const dragged of draggedItems) {
						dragged.data.x += appliedDx;
						dragged.data.y += appliedDy;
						dragged.element.style.left = `${dragged.data.x}px`;
						dragged.element.style.top = `${dragged.data.y}px`;
					}
					if (draggedOrganizerIds.size > 0) {
						for (const candidate of currentBoard().items) {
							if (!isContainableItem(candidate) || !candidate.parentOrganizerId) {
								continue;
							}
							if (!draggedOrganizerIds.has(candidate.parentOrganizerId)) {
								continue;
							}
							if (draggedIds.includes(candidate.id)) {
								continue;
							}
							const childElement = itemElements.get(candidate.id);
							if (!childElement) {
								continue;
							}
							candidate.x += appliedDx;
							candidate.y += appliedDy;
							childElement.style.left = `${candidate.x}px`;
							childElement.style.top = `${candidate.y}px`;
						}
					}
					for (const dragged of draggedItems) {
						if (!isContainableItem(dragged.data) || !dragged.data.parentOrganizerId) {
							continue;
						}
						const hoveredOrganizer =
							pointerWorld && dragged.data.id === item.id
								? resolveOrganizerForPoint(pointerWorld, dragged.data.id)
								: resolveOrganizerForDroppedItem(dragged.data, dragged.element);
						if (
							!hoveredOrganizer ||
							hoveredOrganizer.id !== dragged.data.parentOrganizerId
						) {
							continue;
						}
						clampInsideOrganizer(dragged.data, dragged.element, hoveredOrganizer);
					}
					renderConnections();
					refreshConnectionPreview();
				},
				end(event) {
					if (!dragAllowed) {
						return;
					}
					dragAllowed = false;
					if (!structuralGestures.finish(dragHistoryToken)) return;
					suppressNextCanvasClick = true;
					activeSnapX = null;
					activeSnapY = null;
					dragStartPointerWorld = null;
					dragStartPositions.clear();
					const pointerClient = getDragEventClientPoint(event as DragPointerLikeEvent);
					const pointerWorld =
						getDragEventWorldPoint(event as DragPointerLikeEvent) ?? lastDragPointerWorld;
					const board = currentBoard();
					const dropTargetBreadcrumbBoardCandidate =
						pointerClient
							? resolveBreadcrumbDropBoardAtClientPoint(
									pointerClient.x,
									pointerClient.y,
								)
							: null;
					const dropTargetBreadcrumbBoard =
						dropTargetBreadcrumbBoardCandidate &&
						canEditBoardById(dropTargetBreadcrumbBoardCandidate.id)
							? dropTargetBreadcrumbBoardCandidate
							: null;
					if (dropTargetBreadcrumbBoard) {
						const transferPreview = previewBoardTransfer({
							sourceBoard: board,
							targetBoard: dropTargetBreadcrumbBoard,
							requestedItemIds: draggedIds,
						});
						if (transferPreview) {
							hideSnapGuides();
							setActiveDropTargetOrganizer(null);
							setActiveDropTargetGroup(null);
							clearOrganizerInsertPreview();
							const dropTargetLink = findBreadcrumbLinkElement(
								dropTargetBreadcrumbBoard.id,
							);
							void animateItemsIntoDropTarget(
								transferPreview.movedItemIds,
								dropTargetLink,
							).then(() => {
								const transfer = moveItemsToBoard({
									sourceBoard: board,
									targetBoard: dropTargetBreadcrumbBoard,
									requestedItemIds: draggedIds,
									preview: transferPreview,
								});
								if (transfer.movedItemIds.size === 0) {
									setActiveDropTargetBreadcrumbBoard(null);
									commitDragHistory();
									return;
								}
								for (const organizerId of transfer.affectedSourceOrganizerIds) {
									layoutOrganizerItems(organizerId);
								}
								for (const movedItemId of transfer.movedItemIds) {
									selectedItemIds.delete(movedItemId);
								}
								setActiveDropTargetBreadcrumbBoard(null);
								renderBoard();
								commitDragHistory();
							});
							return;
						}
					}
					const ignoredDropTargetIds = new Set(draggedIds);
					const dropTargetGroupCandidate = dropTargetBreadcrumbBoard
						? null
						: pointerWorld
							? resolveGroupForPoint(pointerWorld, ignoredDropTargetIds)
							: (() => {
									const draggedElement = itemElements.get(item.id);
									if (!draggedElement) {
										return null;
									}
									return resolveGroupForPoint(
										getElementCenter(draggedElement),
										ignoredDropTargetIds,
									);
								})();
					const dropTargetGroup =
						dropTargetGroupCandidate &&
						canEditBoardById(dropTargetGroupCandidate.board.id)
							? dropTargetGroupCandidate
							: null;
					if (dropTargetGroup) {
						const transferPreview = previewGroupBoardTransfer({
							sourceBoard: board,
							targetGroup: dropTargetGroup,
							requestedItemIds: draggedIds,
						});
						if (transferPreview) {
							hideSnapGuides();
							setActiveDropTargetOrganizer(null);
							setActiveDropTargetBreadcrumbBoard(null);
							clearOrganizerInsertPreview();
							triggerGroupFeedPunch(dropTargetGroup.id);
							void animateItemsIntoDropTarget(
								transferPreview.movedItemIds,
								itemElements.get(dropTargetGroup.id) ?? null,
							).then(() => {
								const transfer = moveItemsToGroupBoard({
									sourceBoard: board,
									targetGroup: dropTargetGroup,
									requestedItemIds: draggedIds,
									preview: transferPreview,
								});
								if (transfer.movedItemIds.size === 0) {
									setActiveDropTargetGroup(null);
									setActiveDropTargetBreadcrumbBoard(null);
									commitDragHistory();
									return;
								}
								for (const organizerId of transfer.affectedSourceOrganizerIds) {
									layoutOrganizerItems(organizerId);
								}
								for (const movedItemId of transfer.movedItemIds) {
									selectedItemIds.delete(movedItemId);
								}
								setActiveDropTargetGroup(null);
								setActiveDropTargetBreadcrumbBoard(null);
								renderBoard();
								commitDragHistory();
							});
							return;
						}
					}
					const affectedOrganizerIds = new Set<string>();
					const isSingleContainableDrag = draggedIds.length === 1 && isContainableItem(item);
					const pendingMultiInsertions = new Map<
						string,
						Array<{ itemId: string; sortY: number }>
					>();
					for (const movedId of draggedIds) {
						const movedItem = board.items.find((candidate) => candidate.id === movedId);
						const movedElement = itemElements.get(movedId);
						if (!movedItem || !movedElement || !isContainableItem(movedItem)) {
							continue;
						}

						const previousOrganizerId = movedItem.parentOrganizerId;
						if (previousOrganizerId) {
							affectedOrganizerIds.add(previousOrganizerId);
						}
						const organizer =
							pointerWorld && movedItem.id === item.id
								? resolveOrganizerForPoint(pointerWorld, movedItem.id)
								: resolveOrganizerForDroppedItem(movedItem, movedElement);
						if (organizer) {
							movedItem.parentOrganizerId = organizer.id;
							if (isSingleContainableDrag && movedItem.id === item.id) {
								const preview =
									activeOrganizerInsertPreview?.organizerId === organizer.id
										? activeOrganizerInsertPreview
										: resolveOrganizerInsertPreview(
												organizer,
												movedItem.id,
												pointerWorld?.y ??
													movedElement.offsetTop + movedElement.offsetHeight / 2,
											);
								moveContainedItemToOrganizerIndex({
									board,
									organizerId: organizer.id,
									itemId: movedItem.id,
									insertIndex: preview.insertIndex,
								});
							} else if (previousOrganizerId !== organizer.id) {
								if (isSingleContainableDrag) {
									moveContainedItemToOrganizerIndex({
										board,
										organizerId: organizer.id,
										itemId: movedItem.id,
										insertIndex: Number.MAX_SAFE_INTEGER,
									});
								} else {
									const existing = pendingMultiInsertions.get(organizer.id) ?? [];
									existing.push({
										itemId: movedItem.id,
										sortY: movedElement.offsetTop + movedElement.offsetHeight / 2,
									});
									pendingMultiInsertions.set(organizer.id, existing);
								}
							}
							affectedOrganizerIds.add(organizer.id);
						} else if (previousOrganizerId) {
							delete movedItem.parentOrganizerId;
						}
					}
					if (!isSingleContainableDrag) {
						for (const [organizerId, entries] of pendingMultiInsertions) {
							entries.sort((left, right) => left.sortY - right.sortY);
							for (const entry of entries) {
								moveContainedItemToOrganizerIndex({
									board,
									organizerId,
									itemId: entry.itemId,
									insertIndex: Number.MAX_SAFE_INTEGER,
								});
							}
						}
					}
					for (const organizerId of affectedOrganizerIds) {
						layoutOrganizerItems(organizerId);
					}
					renderConnections();
					refreshConnectionPreview();
					hideSnapGuides();
					setActiveDropTargetOrganizer(null);
					setActiveDropTargetGroup(null);
					setActiveDropTargetBreadcrumbBoard(null);
					clearOrganizerInsertPreview();
					commitDragHistory();
				},
			},
		});
	}

	function makeResizableNote(element: HTMLElement, item: NoteItem): void {
		let resizeHistoryToken: number | null = null;

		interact(element).styleCursor(false).resizable({
			edges: { right: ".item-resize-handle", bottom: ".item-resize-handle" },
			listeners: {
				start(event) {
					if (!canEditCurrentBoard() || selectionMode?.isActive() || connectionDraft) { event.interaction.stop(); return; }
					resizeHistoryToken = beginHistoryTransaction();
					structuralGestures.begin(resizeHistoryToken, event.interaction);
					closeContextMenu();
				},
				move(event) {
					if (resizeHistoryToken === null) return;
					const zoom = cameraControls.getState().zoom;
					resizeCanvasItem(element, item, event.rect.width / zoom, event.rect.height / zoom);
					reflowContainingOrganizer(item);
					renderConnections();
					refreshConnectionPreview();
				},
				end() {
					if (!structuralGestures.finish(resizeHistoryToken)) return;
					commitHistoryTransaction(resizeHistoryToken);
					resizeHistoryToken = null;
				},
			},
		});
	}

	function makeResizableImage(element: HTMLElement, item: ImageItem): void {
		let resizeHistoryToken: number | null = null;

		interact(element).styleCursor(false).resizable({
			edges: { right: ".item-resize-handle", bottom: ".item-resize-handle" },
			listeners: {
				start(event) {
					if (!canEditCurrentBoard() || selectionMode?.isActive() || connectionDraft) { event.interaction.stop(); return; }
					resizeHistoryToken = beginHistoryTransaction();
					structuralGestures.begin(resizeHistoryToken, event.interaction);
					closeContextMenu();
				},
				move(event) {
					if (resizeHistoryToken === null) return;
					const zoom = cameraControls.getState().zoom;
					resizeCanvasItem(element, item, event.rect.width / zoom, event.rect.height / zoom);
					reflowContainingOrganizer(item);
					renderConnections();
					refreshConnectionPreview();
				},
				end() {
					if (!structuralGestures.finish(resizeHistoryToken)) return;
					commitHistoryTransaction(resizeHistoryToken);
					resizeHistoryToken = null;
				},
			},
		});
	}

	const noteGrowth = createNoteGrowthReflow({
		getBoard: currentBoard,
		getScope: () => canEditCurrentBoard() ? getInteractionScope() : null,
		getSize: item => {
			const element = itemElements.get(item.id);
			return element ? { width: element.offsetWidth, height: element.offsetHeight } : getItemFallbackSize(item);
		},
		moveItem: (item, y) => {
			noteEditHistory?.trackItemMove(item);
			item.y = y;
			const element = itemElements.get(item.id);
			if (element) element.style.top = `${y}px`;
			scrollbarsControls.scheduleRefresh();
		},
	});

	const noteItemRenderDeps: NoteItemRenderDeps = {
		canEditCurrentBoard,
		canToggleChecklist: () => canEditCurrentBoard() && !editingControls?.isComposing() &&
			!selectionMode?.isActive() && !connectionDraft && activeHistoryTransactions.size === 0,
		normalizeRichEditorContent,
		reflowNote: item => {
			reflowContainingOrganizer(item);
			noteGrowth.reflow(item);
		},
		renderConnections,
		refreshConnectionPreview,
		positionTextToolbar,
		refreshBoldButtonState,
		showTextToolbarFor,
		placeCaretNearPoint,
		syncEditorTypingBold,
		clearBrowserSelection,
		hideTextToolbar,
		notifyDocumentInput,
		flushDocumentInput,
		beginDocumentEdit: item => {
			noteEditHistory?.begin(item);
			noteGrowth.begin(item);
		},
		updateDocumentEdit: item => noteEditHistory?.update(item),
		finishDocumentEdit: item => {
			noteEditHistory?.finish(item);
			noteGrowth.finish(item);
		},
		hasDocumentEditTextChanges: () => Boolean(noteEditHistory?.hasTextChanges()),
		undoHistory,
		redoHistory,
		isFormattingTarget: target => textToolbarController.isTargetInsideFormattingControls(target),
		onListError: error => {
			console.error("Failed to edit a note list.", error);
			statusPillController.show({ message: error.message, tone: "error", icon: "cross" });
		},
	};

	const groupItemRenderDeps: GroupItemRenderDeps = {
		canEditCurrentBoard,
		growGroupWidthToFitTitle,
		reflowContainingOrganizer,
		refreshBoardHeader,
		exitInlineEditMode,
		notifyDocumentInput,
		flushDocumentInput,
		openBoard: (group) => {
			if (!canReadBoardById(group.board.id)) {
				return;
			}
			canvasState.openChildBoard(group.board);
			renderBoard();
		},
	};

	const organizerItemRenderDeps: OrganizerItemRenderDeps = {
		canEditCurrentBoard,
		exitInlineEditMode,
		headerHeight: ORGANIZER_HEADER_HEIGHT,
		notifyDocumentInput,
		flushDocumentInput,
	};

	const itemRendering = createCanvasItemRendering({
		create: item => renderItem(item),
		update: item => {
			const element = itemElements.get(item.id);
			if (element) updateCanvasItemPresentation(element, item);
		},
		remove: id => {
			const element = itemElements.get(id);
			if (!element) return;
			cursorControls.releaseElement(element);
			interact(element).unset();
			disposeNoteItemElement(element);
			element.remove();
			itemElements.delete(id);
			noteElements.delete(id);
		},
	});
	const structuralGestures = createTouchStructuralGestures({
		getBoard: currentBoard,
		getElement: id => itemElements.get(id),
		cancelHistory: cancelHistoryTransaction,
		onRestore: () => {
			hideSnapGuides();
			clearOrganizerInsertPreview();
			setActiveDropTargetOrganizer(null);
			setActiveDropTargetGroup(null);
			setActiveDropTargetBreadcrumbBoard(null);
			renderConnections();
			refreshConnectionPreview();
		},
	});
	let renderedScopeKey: string | null = null;

	function renderItem(item: CanvasItem, focusInput = false): void {
		let element: HTMLElement;

		if (item.type === "note") {
			element = createNoteItemElement(item, focusInput, noteItemRenderDeps);
		} else if (item.type === "group") {
			element = createGroupItemElement(item, focusInput, groupItemRenderDeps);
		} else if (item.type === "organizer") {
			element = createOrganizerItemElement(item, focusInput, organizerItemRenderDeps);
		} else {
			element = createImageItemElement(item);
		}

		element.dataset.itemId = item.id;
		element.dataset.itemType = item.type;
		attachCanvasTouchChrome(element, item.type, event => handleCanvasItemClick(element, event.ctrlKey || event.metaKey));
		element.style.left = `${item.x}px`;
		element.style.top = `${item.y}px`;
		if (focusInput) {
			element.classList.add("is-spawning");
			window.setTimeout(() => {
				element.classList.remove("is-spawning");
			}, 260);
		}
		dom.itemsLayer.appendChild(element);
		itemElements.set(item.id, element);
		itemRendering.remember(item);
		bindItemAsset(item, element);
		if (item.type === "note") {
			noteElements.set(item.id, element);
		}
		if (canEditBoardById(currentBoard().id)) {
			makeDraggable(element, item);
			if (item.type === "note") {
				makeResizableNote(element, item);
			}
			if (item.type === "image") {
				makeResizableImage(element, item);
			}
			attachTouchStructuralActions(element, id => touchControls?.getStructuralSurface(id) ?? null);
		}
		scrollbarsControls.scheduleRefresh();
	}

	function bindItemAsset(item: CanvasItem, element: HTMLElement): void {
		if (item.type === "image" && item.assetId) assetRendering?.bind(item.assetId, element);
		else if (item.type === "group" && item.backgroundAssetId) assetRendering?.bind(item.backgroundAssetId, element);
		else {
			element.querySelector(".asset-read-feedback")?.remove();
			delete element.dataset.assetState;
		}
	}

	function ensureCurrentBoardReadable(): boolean {
		const boardPath = canvasState.getBoardStack();
		for (let index = boardPath.length - 1; index >= 0; index -= 1) {
			if (!canReadBoardById(boardPath[index].id)) {
				continue;
			}
			if (index === boardPath.length - 1) {
				return true;
			}
			canvasState.navigateToPathIndex(index);
			return true;
		}
		return false;
	}

	function getReadableAssetScope(allowDevelopment = false): NotesAssetScope | null {
		if ((!allowDevelopment && isLocalDevelopmentMode) || !authenticatedSessionUserId ||
			returnToOwnHomeAfterHydration || !canReadBoardById(currentBoard().id)) return null;
		return {
			userId: authenticatedSessionUserId, ownerUserId: activePersistenceContext.ownerUserId,
			workspaceId: activePersistenceContext.workspaceId, boardId: currentBoard().id,
		};
	}

	function renderBoard(): void {
		selectionMode?.sync();
		itemCommandControls?.sync();
		syncItemClipboard();
		if (connectionDraft && (connectionDraft.scope !== getInteractionScope() ||
			!currentBoard().items.some(item => item.id === connectionDraft?.fixedItemId && canConnectItem(item)))) clearConnectionPreview();
		noteEditHistory?.sync();
		noteGrowth.sync();
		touchControls?.syncScope();
		editingControls?.sync();
		const canReadCurrentBoard = ensureCurrentBoardReadable();
		assetUploadControls?.sync();
		assetRendering?.beginRender(canReadCurrentBoard ? getReadableAssetScope() : null);
		tabSyncStatusController.setReadable(canReadCurrentBoard && !returnToOwnHomeAfterHydration);
		syncCanvasSaveUiAccess();
		shareCollaboratorsController.closeRoster();
		if (!canReadCurrentBoard) {
			cursorControls.reset();
			scrollbarsControls.releasePointer();
			renderedScopeKey = null;
			closeContextMenu();
			hideTextToolbar();
			clearOrganizerInsertPreview();
			setActiveDropTargetOrganizer(null);
			setActiveDropTargetGroup(null);
			setActiveDropTargetBreadcrumbBoard(null);
			itemRendering.reset();
			dom.connectionsPermanent.replaceChildren();
			refreshConnectionPreview();
			refreshSelectedItemUI();
			dom.boardBreadcrumbs.replaceChildren();
			document.title = "Notes";
			publishCurrentPageTitleToHost();
			shareInviteControls.close();
			shareCollaboratorPopoverControls?.close();
			syncShareUiAccessState();
			syncCanvasAccessStateUi(false);
			if (hasCompletedInitialPersistenceHydration) {
				scheduleShareCollaboratorsRefresh({ force: true, suppressErrorStatus: true });
			} else {
				shareCollaboratorsController.clear();
			}
			applyCameraTransform();
			assetRendering?.endRender();
			return;
		}
		if (isNavigatingDocument) {
			// Create destination interactions after the handoff releases its edit lock.
			assetRendering?.endRender();
			return;
		}
		const scopeKey = JSON.stringify([getTabSyncScopeKey(), currentBoard().id, canEditCurrentBoard()]);
		if (renderedScopeKey !== null && scopeKey !== renderedScopeKey) {
			cursorControls.reset();
			scrollbarsControls.releasePointer();
			itemRendering.reset();
		}
		renderedScopeKey = scopeKey;
		closeContextMenu();
		if (!hasActiveInlineEditor()) hideTextToolbar();
		shareInviteControls.close();
		shareCollaboratorPopoverControls?.close();
		syncShareUiAccessState();
		clearOrganizerInsertPreview();
		setActiveDropTargetOrganizer(null);
		setActiveDropTargetGroup(null);
		setActiveDropTargetBreadcrumbBoard(null);
		const changes = itemRendering.sync(currentBoard());
		for (const item of currentBoard().items) {
			const element = itemElements.get(item.id);
			if (element) bindItemAsset(item, element);
		}
		for (const organizer of currentBoard().items.filter(
			(candidate): candidate is OrganizerItem => candidate.type === "organizer",
		)) {
			layoutOrganizerItems(organizer.id);
		}
		if (changes.connectionsChanged) renderConnections();
		refreshConnectionPreview();
		refreshSelectedItemUI();
		refreshBoardHeader();
		syncCanvasAccessStateUi(true);
		if (hasCompletedInitialPersistenceHydration) {
			scheduleShareCollaboratorsRefresh();
		} else {
			shareCollaboratorsController.clear();
		}
		applyCameraTransform();
		assetRendering?.endRender();
		editingControls?.sync();
	}

	function createNoteAt(positionX: number, positionY: number): void {
		if (!canEditCurrentBoard()) {
			return;
		}
		const historyToken = beginHistoryTransaction();
		selectionMode?.exit();
		const note = itemActions.createNoteAt(positionX, positionY);
		renderItem(note, true);
		commitHistoryTransaction(historyToken);
	}

	function createGroupAt(positionX: number, positionY: number): void {
		if (!canEditCurrentBoard()) {
			return;
		}
		const historyToken = beginHistoryTransaction();
		selectionMode?.exit();
		const group = itemActions.createGroupAt(positionX, positionY);
		renderItem(group, true);
		commitHistoryTransaction(historyToken);
	}

	function createOrganizerAt(positionX: number, positionY: number): void {
		if (!canEditCurrentBoard()) {
			return;
		}
		const historyToken = beginHistoryTransaction();
		selectionMode?.exit();
		const organizer = itemActions.createOrganizerAt(positionX, positionY);
		renderItem(organizer, true);
		commitHistoryTransaction(historyToken);
	}

	function createImageAt(positionX: number, positionY: number): void {
		assetUploadControls?.start({
			label: "image",
			isCurrent: () => canEditCurrentBoard(),
			commit: (source) => {
				const size = initialImageSize(source.width, source.height);
				const imageItem: ImageItem = {
					id: createId(), type: "image", x: positionX - size.width / 2, y: positionY - size.height / 2,
					src: source.src, assetId: source.asset?.assetId, ...size,
				};
				const historyToken = beginHistoryTransaction();
				currentBoard().items.push(imageItem);
				commitHistoryTransaction(historyToken);
				if (source.asset) assetRendering?.preview(source.asset.assetId, source.file, canvasState.getRevision());
				renderItem(imageItem, true);
			},
		});
	}

	function openTouchContextMenu(surface: CanvasTouchSurface, point: Point): void {
		if (!canEditCurrentBoard()) return;
		zoomIndicatorControls.closeMenu();
		shareInviteControls.close();
		shareCollaboratorPopoverControls?.close();
		const bounds = dom.canvas.getBoundingClientRect();
		contextMenuController.openAt(surface.element, point.x + bounds.left, point.y + bounds.top);
	}

	touchControls = createCanvasTouchControls({
		canvas: dom.canvas,
		camera: cameraControls,
		getScope: getInteractionScope,
		isSelecting: () => Boolean(selectionMode?.isActive()),
		isConnecting: () => Boolean(connectionDraft),
		onMarqueeStart: point => selectionMode?.startMarquee(point),
		onMarqueeMove: point => selectionMode?.updateMarquee(point),
		onMarqueeEnd: () => selectionMode?.finishMarquee(),
		canEdit: canEditCurrentBoard,
		onBeforeCanvasGesture: () => editingControls?.suspendReveal(),
		isChrome: isCanvasChromeElement,
		onTap: (surface, point) => {
			if (surface.kind === "connection" && !connectionDraft) openTouchContextMenu(surface, point);
			else handleCanvasItemClick(surface.element);
		},
		onDoubleTap: (surface, point) => {
			if (selectionMode?.isActive() || connectionDraft) return;
			closeContextMenu();
			if (surface.kind === "background") {
				const world = viewportToWorldPoint(point);
				createNoteAt(world.x, world.y);
				return;
			}
			const item = currentBoard().items.find(candidate => candidate.id === surface.itemId);
			if (!item) return;
			if (item.type === "group") groupItemRenderDeps.openBoard(item);
			else if (canEditCurrentBoard() && item.type === "organizer" && surface.region === "header") {
				startOrganizerEditingById(item.id);
			} else if (item.type === "note" && surface.element instanceof HTMLElement) {
				const bounds = dom.canvas.getBoundingClientRect();
				editNoteItemElement(surface.element, point.x + bounds.left, point.y + bounds.top);
			}
		},
		onLongPress: openTouchContextMenu,
		cancelStructural: () => {
			structuralGestures.cancel();
			selectionMode?.finishMarquee(true);
			stopMarqueeSelection();
		},
	});
	dom.canvas.addEventListener("dblclick", event => {
		if ((selectionMode?.isActive() || connectionDraft) && !isCanvasChromeTarget(event.target) && !isActiveEditableTarget(event.target)) {
			event.preventDefault();
			event.stopImmediatePropagation();
		}
	}, true);

	dom.canvas.addEventListener("dblclick", (event) => {
		if (isCanvasChromeTarget(event.target)) {
			return;
		}

		if (!canOpenCanvasMenu(event.target)) {
			return;
		}

		const worldPoint = getWorldPoint(event.clientX, event.clientY);
		if (!canEditCurrentBoard()) {
			return;
		}
		closeContextMenu();
		createNoteAt(worldPoint.x, worldPoint.y);
	});

	dom.canvas.addEventListener("contextmenu", (event) => {
		zoomIndicatorControls.closeMenu();
		shareInviteControls.close();
		shareCollaboratorPopoverControls?.close();
		contextMenuController.handleContextMenuEvent(event);
	});

	document.addEventListener("pointermove", (event) => {
		if (!connectionDraft) {
			return;
		}

		connectionPreviewMousePoint = getWorldPoint(event.clientX, event.clientY);
		refreshConnectionPreview();
	});

	dom.canvas.addEventListener("mousedown", (event) => {
		if (event.button === 1) {
			event.preventDefault();
		}
	});

	dom.canvas.addEventListener("auxclick", (event) => {
		if (event.button === 1) {
			event.preventDefault();
		}
	});

	const stopCanvasEventPropagation = (event: Event): void => {
		event.stopPropagation();
	};

	const stopCanvasEventPropagationAndDefault = (event: Event): void => {
		event.preventDefault();
		event.stopPropagation();
	};

	const breadcrumbsToolbar = dom.boardBreadcrumbs.closest(".toolbar");
	if (breadcrumbsToolbar instanceof HTMLElement) {
		for (const eventName of [
			"mousedown",
			"auxclick",
			"pointerdown",
			"click",
			"dblclick",
			"contextmenu",
			"wheel",
		]) {
			breadcrumbsToolbar.addEventListener(eventName, stopCanvasEventPropagation);
		}
	}

	for (const shareSurface of [
		dom.shareToolbar,
		dom.shareInvitePopover,
		dom.shareCollaboratorPopover,
		shareRoster,
	]) {
		for (const eventName of [
			"mousedown",
			"auxclick",
			"pointerdown",
			"click",
			"dblclick",
			"contextmenu",
			"wheel",
		]) {
			shareSurface.addEventListener(eventName, stopCanvasEventPropagation);
		}
	}

	for (const scrollbar of [dom.verticalScrollbar, dom.horizontalScrollbar]) {
		scrollbar.addEventListener("mousedown", stopCanvasEventPropagation);
		scrollbar.addEventListener("auxclick", stopCanvasEventPropagation);
		scrollbar.addEventListener("pointerdown", stopCanvasEventPropagation);
		scrollbar.addEventListener("click", stopCanvasEventPropagation);
		scrollbar.addEventListener("dblclick", stopCanvasEventPropagationAndDefault);
		scrollbar.addEventListener("contextmenu", stopCanvasEventPropagationAndDefault);
		scrollbar.addEventListener("lostpointercapture", (event) => {
			scrollbarsControls.releasePointer(event.pointerId);
		});
	}

	dom.zoomIndicator.addEventListener("click", (event) => {
		zoomIndicatorControls.handleIndicatorClick(event);
	});

	dom.zoomMenu.addEventListener("pointerdown", (event) => {
		zoomIndicatorControls.handleMenuPointerDown(event);
	});

	dom.zoomResetAction.addEventListener("click", (event) => {
		zoomIndicatorControls.handleResetClick(event);
	});

	dom.zoomCenterAction.addEventListener("click", (event) => {
		zoomIndicatorControls.handleCenterClick(event);
	});

	dom.verticalScrollbar.addEventListener("pointerdown", (event) => {
		scrollbarsControls.handleVerticalPointerDown(event);
	});

	dom.horizontalScrollbar.addEventListener("pointerdown", (event) => {
		scrollbarsControls.handleHorizontalPointerDown(event);
	});

	dom.canvas.addEventListener("pointerdown", (event) => {
		if (event.button !== 1) {
			return;
		}

		event.preventDefault();
		stopWheelPanAnimation();
		editingControls?.suspendReveal();
		cameraControls.beginMiddlePan(event.pointerId, event.clientX, event.clientY);
		closeContextMenu();
		hideSnapGuides();
		setActiveDropTargetOrganizer(null);
		setActiveDropTargetGroup(null);
		setActiveDropTargetBreadcrumbBoard(null);
		stopMarqueeSelection();
		dom.canvas.setPointerCapture(event.pointerId);
	});

	document.addEventListener("pointermove", (event) => {
		lastPointerClientPoint = { x: event.clientX, y: event.clientY };
		if (scrollbarsControls.handlePointerMove(event)) {
			dom.canvas.classList.remove("is-connection-hovering");
			return;
		}
		cameraControls.updateMiddlePan(event.pointerId, event.clientX, event.clientY);
		if (cameraControls.isMiddlePanning()) {
			dom.canvas.classList.remove("is-connection-hovering");
			return;
		}
		if (touchControls?.isCameraActive()) {
			event.preventDefault();
			return;
		}
		refreshConnectionHoverCursor(event.clientX, event.clientY);
	});

	document.addEventListener("pointerup", (event) => {
		cameraControls.endMiddlePan(event.pointerId);
		scrollbarsControls.releasePointer(event.pointerId);
	});

	document.addEventListener("pointercancel", (event) => {
		cameraControls.endMiddlePan(event.pointerId);
		scrollbarsControls.releasePointer(event.pointerId);
	});

	window.addEventListener("blur", () => {
		cameraControls.stopAllPan();
		scrollbarsControls.releasePointer();
		zoomIndicatorControls.closeMenu();
		dom.canvas.classList.remove("is-connection-hovering");
	});

	window.addEventListener("resize", () => {
		scrollbarsControls.scheduleRefresh();
		zoomIndicatorControls.refresh();
	});

	dom.canvas.addEventListener(
		"wheel",
		(event) => {
			const target = event.target;
			if (isCanvasChromeTarget(target)) {
				return;
			}
			if (textToolbarController.isTargetInsideActiveEditor(target)) {
				return;
			}
			if (isActiveEditableTarget(target)) {
				return;
			}
			if (cameraControls.isMiddlePanning()) {
				return;
			}
			if (touchControls?.isCameraActive()) {
				event.preventDefault();
				return;
			}

			const wheelDeltas = getWheelPixelDeltas(event);
			editingControls?.suspendReveal();
			const { y: deltaY } = wheelDeltas;
			if (event.ctrlKey || event.metaKey) {
				if (deltaY === 0) {
					return;
				}

				event.preventDefault();
				stopWheelPanAnimation();
				cameraControls.zoomAtViewportPoint(
					getViewportPoint(event.clientX, event.clientY),
					deltaY,
				);
				return;
			}

			let deltaX = wheelDeltas.x;
			let adjustedDeltaY = deltaY;
			if (event.shiftKey && deltaX === 0) {
				deltaX = adjustedDeltaY;
				adjustedDeltaY = 0;
			}

			const panDeltaX = -deltaX;
			const panDeltaY = -adjustedDeltaY;
			if (panDeltaX === 0 && panDeltaY === 0) {
				return;
			}

			event.preventDefault();
			queueSmoothWheelPan(panDeltaX, panDeltaY);
		},
		{ passive: false },
	);

	function handleCanvasItemClick(eventTarget: EventTarget | null, additiveSelection = false): void {
		if (suppressNextCanvasClick) {
			suppressNextCanvasClick = false;
			return;
		}
		if (isCanvasChromeTarget(eventTarget)) return;
		if (isActiveEditableTarget(eventTarget)) return;
		if (selectionMode?.isActive()) { selectionMode.tap(eventTarget); return; }

		if (!connectionDraft) {
			const selectItem = (id: string): void => {
				if (additiveSelection) selectionControls.toggleSelectedItem(itemElements, id);
				else setSingleSelectedItem(id);
			};
			const target = eventTarget instanceof HTMLElement ? eventTarget : null;
			if (isCanvasChromeTarget(target)) {
				return;
			}

			const noteTarget = target?.closest(".note");
			const groupTarget = target?.closest(".group-item");
			const organizerTarget = target?.closest(".organizer-item");
			const imageTarget = target?.closest(".image-item");
			if (noteTarget instanceof HTMLElement && !noteTarget.classList.contains("is-editing")) {
				const noteId = noteTarget.dataset.itemId;
				if (noteId && findNoteInCurrentBoard(noteId)) {
					selectItem(noteId);
					return;
				}
			}
			if (groupTarget instanceof HTMLElement && !groupTarget.classList.contains("is-editing")) {
				const groupId = groupTarget.dataset.itemId;
				if (groupId && findGroupInCurrentBoard(groupId)) {
					selectItem(groupId);
					return;
				}
			}
			if (
				organizerTarget instanceof HTMLElement &&
				!organizerTarget.classList.contains("is-editing")
			) {
				const organizerId = organizerTarget.dataset.itemId;
				if (organizerId && findOrganizerInCurrentBoard(organizerId)) {
					selectItem(organizerId);
					return;
				}
			}
			if (imageTarget instanceof HTMLElement) {
				const imageId = imageTarget.dataset.itemId;
				if (imageId && currentBoard().items.some((item) => item.type === "image" && item.id === imageId)) {
					selectItem(imageId);
					return;
				}
			}

			setSingleSelectedItem(null);
			return;
		}

		const target = eventTarget instanceof HTMLElement ? eventTarget : null;
		if (target && target.closest("#context-menu")) {
			return;
		}
		const noteTarget = target?.closest(".note");
		const imageTarget = target?.closest(".image-item");
		const clickedNoteId =
			noteTarget instanceof HTMLElement && !noteTarget.classList.contains("is-editing")
				? noteTarget.dataset.itemId ?? null
				: null;
		const clickedImageId =
			imageTarget instanceof HTMLElement ? imageTarget.dataset.itemId ?? null : null;

		const clickedItemId = clickedNoteId ?? clickedImageId;
		if (!clickedItemId || clickedItemId === connectionDraft.fixedItemId) {
			clearConnectionPreview();
			return;
		}
		if (!canEditCurrentBoard()) {
			clearConnectionPreview();
			return;
		}

		const fromItemId = connectionDraft.fixedItemId;
		const clickedItem = currentBoard().items.find((item) => item.id === clickedItemId);
		const fixedItem = currentBoard().items.find((item) => item.id === fromItemId);
		if (!clickedItem || !fixedItem) {
			clearConnectionPreview();
			return;
		}

		const toItemId = clickedItemId;

		if (!canConnectItem(fixedItem) || !canConnectItem(clickedItem)) {
			clearConnectionPreview();
			return;
		}

		const hasDuplicate = currentBoard().connections.some(
			(connection) =>
				connection.fromItemId === fromItemId &&
				connection.toItemId === toItemId,
		);

		let historyToken: number | null = null;
		if (!hasDuplicate) {
			historyToken = beginHistoryTransaction();
			currentBoard().connections.push({
				id: createId(),
				fromItemId,
				toItemId,
			});
		}

		clearConnectionPreview();
		renderConnections();
		commitHistoryTransaction(historyToken);
	}
	dom.canvas.addEventListener("pointerdown", () => {
		suppressNextCanvasClick = false;
	}, true);
	dom.canvas.addEventListener("click", event => handleCanvasItemClick(event.target, event.ctrlKey || event.metaKey));
	dom.canvas.querySelector<HTMLElement>(".canvas-gesture-surface")?.addEventListener("click", event => {
		event.stopPropagation();
		handleCanvasItemClick(event.target, event.ctrlKey || event.metaKey);
	});

	dom.canvas.addEventListener("pointerdown", (event) => {
		if (event.pointerType === "touch" || event.button !== 0) {
			return;
		}
		if (connectionDraft) {
			return;
		}

		const target = event.target instanceof Element ? event.target : null;
		if (
			!target ||
			cameraControls.isMiddlePanning() ||
			target.closest(".item") ||
			isCanvasChromeElement(target) ||
			target.closest("[data-connection-id]")
		) {
			return;
		}

		selectionControls.startMarqueeSelection(
			getViewportPoint(event.clientX, event.clientY),
			itemElements,
		);
	});

	document.addEventListener("pointermove", (event) => {
		if (event.pointerType === "touch") return;
		if (!selectionControls.hasActiveMarqueeSelection()) {
			return;
		}

		selectionControls.updateMarqueeSelection(
			getViewportPoint(event.clientX, event.clientY),
			itemElements,
			viewportToWorldPoint,
		);
	});

	document.addEventListener("pointerup", event => {
		if (event.pointerType === "touch") return;
		const hadMarqueeSelection = selectionControls.stopMarqueeSelection();
		if (hadMarqueeSelection) {
			suppressNextCanvasClick = true;
		}
	});

	dom.createNoteAction.addEventListener("click", () => {
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "canvas") {
			return;
		}
		createNoteAt(contextMenuState.point.x, contextMenuState.point.y);
		closeContextMenu();
	});

	dom.createGroupAction.addEventListener("click", () => {
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "canvas") {
			return;
		}
		createGroupAt(contextMenuState.point.x, contextMenuState.point.y);
		closeContextMenu();
	});

	dom.createOrganizerAction.addEventListener("click", () => {
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "canvas") {
			return;
		}
		createOrganizerAt(contextMenuState.point.x, contextMenuState.point.y);
		closeContextMenu();
	});

	dom.createImageAction.addEventListener("click", () => {
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "canvas") {
			return;
		}
		const point = contextMenuState.point;
		closeContextMenu();
		void createImageAt(point.x, point.y);
	});

	dom.renameGroupAction.addEventListener("click", () => {
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "group") {
			return;
		}
		startGroupEditingById(contextMenuState.groupId);
		closeContextMenu();
	});

	dom.renameOrganizerAction.addEventListener("click", () => {
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "organizer") {
			return;
		}
		startOrganizerEditingById(contextMenuState.organizerId);
		closeContextMenu();
	});

	dom.replaceGroupBgAction.addEventListener("click", () => {
		if (!canEditCurrentBoard()) {
			closeContextMenu();
			return;
		}
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "group") {
			return;
		}

		const group = findGroupInCurrentBoard(contextMenuState.groupId);
		if (!group) {
			closeContextMenu();
			return;
		}

		closeContextMenu();
		assetUploadControls?.start({
			label: "group background",
			isCurrent: () => Boolean(findGroupInCurrentBoard(group.id)),
			commit: (source) => {
				const current = findGroupInCurrentBoard(group.id);
				if (!current) throw new Error("The group no longer exists.");
				const historyToken = beginHistoryTransaction();
				current.backgroundAssetId = source.asset?.assetId;
				current.backgroundImageUrl = source.src;
				commitHistoryTransaction(historyToken);
				if (source.asset) assetRendering?.preview(source.asset.assetId, source.file, canvasState.getRevision());
				renderBoard();
			},
		});
	});

	dom.connectNoteAction.addEventListener("click", (event) => {
		event.preventDefault();
		event.stopPropagation();
		const contextMenuState = contextMenuController.getState();

		if (
			!contextMenuState ||
			(contextMenuState.type !== "note" && contextMenuState.type !== "image")
		) {
			return;
		}
		beginConnectionFromItem(
			contextMenuState.type === "note" ? contextMenuState.noteId : contextMenuState.imageId,
		);
	});

	dom.deleteGroupAction.addEventListener("click", () => {
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "group") {
			return;
		}

		if (!removeGroupById(contextMenuState.groupId)) {
			closeContextMenu();
			return;
		}
		renderBoard();
		closeContextMenu();
	});

	dom.deleteOrganizerAction.addEventListener("click", () => {
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "organizer") {
			return;
		}

		if (!removeOrganizerById(contextMenuState.organizerId)) {
			closeContextMenu();
			return;
		}
		renderBoard();
		closeContextMenu();
	});

	dom.deleteNoteAction.addEventListener("click", () => {
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "note") {
			return;
		}

		if (!removeNoteById(contextMenuState.noteId)) {
			closeContextMenu();
			return;
		}
		renderBoard();
		closeContextMenu();
	});

	dom.deleteImageAction.addEventListener("click", () => {
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "image") {
			return;
		}

		if (!removeImageById(contextMenuState.imageId)) {
			closeContextMenu();
			return;
		}
		renderBoard();
		closeContextMenu();
	});

	dom.deleteConnectionAction.addEventListener("click", () => {
		if (!canEditCurrentBoard()) {
			closeContextMenu();
			return;
		}
		const contextMenuState = contextMenuController.getState();
		if (!contextMenuState || contextMenuState.type !== "connection") {
			return;
		}

		const index = currentBoard().connections.findIndex(
			(connection) => connection.id === contextMenuState.connectionId,
		);
		if (index === -1) {
			closeContextMenu();
			return;
		}

		const historyToken = beginHistoryTransaction();
		currentBoard().connections.splice(index, 1);
		renderConnections();
		commitHistoryTransaction(historyToken);
		closeContextMenu();
	});

	dom.duplicateSelectionAction.addEventListener("click", () => {
		const targetIds = contextMenuController.getActionTargetIds(selectedItemIds);
		if (!duplicateItemsByIds(targetIds)) {
			closeContextMenu();
			return;
		}
		renderBoard();
		closeContextMenu();
	});

	dom.deleteSelectionAction.addEventListener("click", () => {
		const targetIds = contextMenuController.getActionTargetIds(selectedItemIds);
		if (!deleteItemsByIds(targetIds)) {
			closeContextMenu();
			return;
		}
		renderBoard();
		closeContextMenu();
	});

	dom.boldAction.addEventListener("mousedown", (event) => {
		if (!canEditCurrentBoard()) {
			return;
		}
		textToolbarController.handleBoldMouseDown(event);
	});
	dom.boldAction.addEventListener("pointerdown", event => {
		if (canEditCurrentBoard()) textToolbarController.handleBoldMouseDown(event);
	});

	dom.boldAction.addEventListener("click", (event) => {
		if (!canEditCurrentBoard() || editingControls?.isComposing()) {
			return;
		}
		textToolbarController.handleBoldClick(event);
	});

	document.addEventListener("selectionchange", () => {
		textToolbarController.handleSelectionChange();
	});

	document.addEventListener("pointerdown", (event) => {
		lastPointerClientPoint = { x: event.clientX, y: event.clientY };
		const target = event.target;
		textToolbarController.handleDocumentPointerDown(target);
		zoomIndicatorControls.handleDocumentPointerDown(target);
		shareInviteControls.handleDocumentPointerDown(target);
		shareCollaboratorPopoverControls?.handleDocumentPointerDown(target);
		shareCollaboratorsController.handleDocumentPointerDown(target);

		if (
			connectionDraft &&
			!(event.pointerType === "touch" && target instanceof Element && dom.canvas.contains(target) && !isCanvasChromeTarget(target)) &&
			!(
				target instanceof HTMLElement &&
				(target.closest(".note") || target.closest(".image-item"))
			)
		) {
			clearConnectionPreview();
		}
		if (target instanceof HTMLElement && target.closest("#context-menu")) {
			return;
		}
		closeContextMenu();
	});
	for (const homeAction of [dom.homeAction, dom.noAccessHomeAction]) {
		homeAction.addEventListener("click", () => {
			void navigateToOwnHome().catch((error: unknown) => {
				console.error("Failed to open your Home.", error);
				statusPillController.show({
					message: "Could not open your Home. Please try again.",
					tone: "error",
					icon: "cross",
				});
			});
		});
	}

	function isActiveEditableTarget(target: EventTarget | null): boolean {
		return (
			target instanceof HTMLElement &&
			((target.tagName === "INPUT" && !(target as HTMLInputElement).disabled) ||
				(target.tagName === "TEXTAREA" && !(target as HTMLTextAreaElement).disabled) ||
				target.isContentEditable)
		);
	}

	setupKeyboardShortcuts({
		hasActiveEditor: () => textToolbarController.hasActiveEditor(),
		blurActiveEditor: () => textToolbarController.blurActiveEditor(),
		isActiveEditableTarget,
		clearTransientUI: () => {
			themePickerControls?.close();
			selectionMode?.exit();
			itemCommandControls?.close();
			closeContextMenu();
			zoomIndicatorControls.closeMenu();
			shareInviteControls.close();
			shareCollaboratorPopoverControls?.close();
			shareCollaboratorsController.closeRoster();
			clearConnectionPreview();
			setSingleSelectedItem(null);
			stopMarqueeSelection();
		},
		getEditableRenameTarget: (): EditableRenameTarget | null => {
			if (selectedItemIds.size !== 1) {
				return null;
			}

			const selectedId = Array.from(selectedItemIds)[0];
			const selectedItem = currentBoard().items.find((candidate) => candidate.id === selectedId);
			if (!selectedItem) {
				return null;
			}
			if (selectedItem.type === "group") {
				return { type: "group", id: selectedItem.id };
			}
			if (selectedItem.type === "organizer") {
				return { type: "organizer", id: selectedItem.id };
			}
			return null;
		},
		hasSelection: () => selectedItemIds.size > 0,
		duplicateSelection: () => duplicateItemsByIds(new Set(selectedItemIds)),
		deleteSelection: () => deleteSelectedItems(),
		copySelection: () => copyItemsByIds(new Set(selectedItemIds)),
		pasteSelection: () => pasteCopiedItemsNearPointer(),
		undo: undoHistory,
		redo: redoHistory,
		renderBoard,
		startGroupEditingById,
		startOrganizerEditingById,
	});
	dom.canvas.addEventListener("focusout", () => {
		scheduleDeferredRemoteFlushIfIdle();
	});
	dom.canvas.addEventListener("pointerup", () => {
		scheduleDeferredRemoteFlushIfIdle();
	});
	window.addEventListener("focus", () => {
		scheduleAuthContextRefresh();
	});
	window.addEventListener("pageshow", () => {
		scheduleAuthContextRefresh();
	});
	window.addEventListener("online", () => {
		autosaveController?.setOnline(true);
		scheduleAuthContextRefresh();
		void autosaveController?.retryPending().catch((error: unknown) => {
			console.error("Failed to resume pending cloud saves after reconnect.", error);
		});
	});
	window.addEventListener("offline", () => { autosaveController?.setOnline(false); });
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState !== "visible") {
			scrollbarsControls.releasePointer();
			return;
		}
		scheduleAuthContextRefresh();
	});
	authStateRefreshIntervalHandle = setInterval(() => {
		if (document.visibilityState !== "visible") {
			return;
		}
		scheduleAuthContextRefresh();
	}, AUTH_STATE_REFRESH_INTERVAL_MS);
	window.addEventListener("pagehide", (event) => {
		cameraSession.flush();
		scrollbarsControls.releasePointer();
		if (event.persisted) return;
		cursorControls.dispose();
		themeControls.dispose();
		themePickerControls?.dispose();
		touchControls?.dispose();
		if (authStateRefreshIntervalHandle !== null) {
			clearInterval(authStateRefreshIntervalHandle);
			authStateRefreshIntervalHandle = null;
		}
		urlStateController.dispose();
		shareLinkControls.dispose();
		tooltipControls.dispose();
		boardPickerControls?.dispose();
		statusPillController.dispose();
		saveStatusController.dispose();
		assetUploadControls?.dispose();
		chromeControls?.dispose();
		selectionMode?.dispose();
		itemCommandControls?.dispose();
		chromeLayout.dispose();
		editingControls?.dispose();
		textToolbarController.dispose();
		noteEditHistory?.reset();
		noteGrowth.reset();
		shareCollaboratorsController.dispose();
		assetRendering?.reset();
		shareCollaboratorsDataController.reset();
	});

	renderBoard();
	syncCurrentBoardIdToUrl();
	scheduleBoardIdFromUrlApply();
	void refreshAuthContextAndHydrate({ forceHydrate: true }).catch((error: unknown) => {
		console.error("Failed to hydrate canvas document from persistence.", error);
	});

	function scheduleAuthContextRefresh(forceHydrate = false): void {
		queueMicrotask(() => {
			void refreshAuthContextAndHydrate({ forceHydrate });
		});
	}

	function schedulePersistenceHydration(): void {
		queueMicrotask(() => {
			void hydrateCanvasFromPersistence().catch((error: unknown) => {
				console.error("Failed to refresh canvas document from persistence.", error);
			});
		});
	}

	async function refreshAuthContextAndHydrate({
		forceHydrate,
	}: {
		forceHydrate: boolean;
	}): Promise<void> {
		if (isRefreshingAuthContext) {
			queuedAuthContextRefresh = true;
			queuedAuthContextForceHydrate ||= forceHydrate;
			return;
		}

		isRefreshingAuthContext = true;
		try {
			const session = await persistenceSessionClient.getSession();
			persistenceAdapter.setSession(session);
			authenticatedSessionUserId = session.authenticated
				? resolveSessionUserId(session)
				: null;
			verifiedDirectoryUserId = authenticatedSessionUserId;
			const nextAuthContextKey = getAuthContextKey(session);
			const authContextChanged = nextAuthContextKey !== lastHydratedAuthContextKey;
			if (!session.authenticated) {
				lastHydratedAuthContextKey = nextAuthContextKey;
				applyResolvedAccessState(createDeniedCanvasDocumentAccessState("login-required"));
				return;
			}
			if (authContextChanged) {
				applyResolvedAccessState(createDeniedCanvasDocumentAccessState("loading"));
			}
			syncShareUiAccessState();
			if (isNavigatingDocument && !authContextChanged) {
				lastHydratedAuthContextKey = nextAuthContextKey;
				return;
			}
			const resolvedBoardContext = await resolveBoardLinkContextFromPendingBoardIdIfNeeded();
			if (session.authenticated && !hasExternalOwnerContext() && activePersistenceContext.ownerUserId) {
				activePersistenceContext = {
					workspaceId: activePersistenceContext.workspaceId,
					ownerUserId: null,
				};
			}
			const shouldHydrate =
				forceHydrate ||
				resolvedBoardContext ||
				authContextChanged ||
				(permissionsController.getAccessState().unavailableReason === "load-failed" &&
					!autosaveController?.hasPendingChanges());

			lastHydratedAuthContextKey = nextAuthContextKey;
			if (shouldHydrate) {
				await hydrateCanvasFromPersistence();
			} else if (permissionsController.getAccessState().unavailableReason === "load-failed") {
				await loadCommittedDocumentForCurrentScope(true);
				if (permissionsController.canEditDocument()) {
					void autosaveController?.retryPending().catch((error: unknown) => {
						console.error("Failed to resume cloud saves after authentication recovered.", error);
					});
				}
			}
		} catch (error) {
			verifiedDirectoryUserId = null;
			boardPickerControls?.sync();
			lastHydratedAuthContextKey ??= SESSION_UNAVAILABLE_CONTEXT_KEY;
			applyResolvedAccessState(createDeniedCanvasDocumentAccessState("load-failed"));
			console.error("Failed to refresh notes auth context.", error);
		} finally {
			isRefreshingAuthContext = false;
			if (queuedAuthContextRefresh) {
				const forceQueuedHydration = queuedAuthContextForceHydrate;
				queuedAuthContextRefresh = false;
				queuedAuthContextForceHydrate = false;
				scheduleAuthContextRefresh(forceQueuedHydration);
			}
		}
	}

	async function hydrateCanvasFromPersistence(signal?: AbortSignal): Promise<void> {
		if (isHydratingPersistenceDocument) {
			queuedPersistenceHydration = true;
			return;
		}

		if (hasActiveInlineEditor()) {
			return;
		}

		isHydratingPersistenceDocument = true;
		try {
			let persistedDocument = await persistenceAdapter.loadDocument(signal);
			signal?.throwIfAborted();
			if (!permissionsController.canReadDocument()) {
				returnToOwnHomeAfterHydration = false;
				renderBoard();
				return;
			}
			if (!persistedDocument) {
				const rootBoard = createBoard("Home");
				persistedDocument = createCanvasDocumentSnapshot({
					rootBoard,
					boardPathIds: [rootBoard.id],
				});
			}
			if (returnToOwnHomeAfterHydration) {
				const rootBoard = persistedDocument?.rootBoard ?? createBoard("Home");
				persistedDocument = createCanvasDocumentSnapshot({
					rootBoard,
					boardPathIds: [rootBoard.id],
					metadata: persistedDocument?.metadata,
					camera: persistedDocument?.camera,
				});
			}
			const sanitizedPersistedDocument =
				sanitizeDocumentForPermissions(persistedDocument);
			if (!sanitizedPersistedDocument) {
				scheduleBoardIdFromUrlApply();
				return;
			}
			if (
				!hasCompletedInitialPersistenceHydration ||
				JSON.stringify(sanitizedPersistedDocument) !== JSON.stringify(canvasState.createDocumentSnapshot())
			) {
				applyRemoteDocument(sanitizedPersistedDocument, {
					preserveView: hasCompletedInitialPersistenceHydration && !returnToOwnHomeAfterHydration,
				});
			} else if (returnToOwnHomeAfterHydration) {
				renderBoard();
			}
			if (returnToOwnHomeAfterHydration) {
				returnToOwnHomeAfterHydration = false;
				syncCurrentBoardIdToUrl();
				syncShareUiAccessState();
			}
			scheduleBoardIdFromUrlApply();
		} finally {
			hasCompletedInitialPersistenceHydration = true;
			isHydratingPersistenceDocument = false;
			syncShareUiAccessState();
			syncCanvasSaveUiAccess();
			scheduleDeferredRemoteFlushIfIdle();
			scheduleShareCollaboratorsRefresh({ force: true, suppressErrorStatus: true });
			if (queuedPersistenceHydration) {
				queuedPersistenceHydration = false;
				schedulePersistenceHydration();
			}
		}
	}

	function getAuthContextKey(session: CanvasCloudSession): string {
		if (!session.authenticated) {
			return "signed-out";
		}

		const userId = session.userId;
		if (typeof userId === "number" && Number.isFinite(userId)) {
			return `user:${String(userId)}`;
		}
		if (typeof userId === "string") {
			const normalizedUserId = userId.trim();
			if (normalizedUserId.length > 0) {
				return `user:${normalizedUserId}`;
			}
		}

		return "authenticated";
	}
}
