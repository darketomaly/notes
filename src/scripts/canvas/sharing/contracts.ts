export const NOTES_SHARING_ROLES = ["viewer", "editor"] as const;
export type NotesSharingRole = (typeof NOTES_SHARING_ROLES)[number];

export const NOTES_INVITATION_STATUSES = [
	"pending",
	"accepted",
	"revoked",
	"expired",
] as const;
export type NotesInvitationStatus = (typeof NOTES_INVITATION_STATUSES)[number];

export interface NotesShareScope {
	workspaceId: string;
	scopeRootBoardId: string;
	includesDescendants: true;
}

export interface NotesEffectiveAccess {
	workspaceId: string;
	isWorkspaceOwner: boolean;
	effectiveRole: NotesSharingRole | null;
	canRead: boolean;
	canEdit: boolean;
	effectiveScopes: NotesShareScope[];
}

export interface CreateNotesInvitationRequest {
	workspaceId: string;
	scopeRootBoardId: string;
	role: NotesSharingRole;
	inviteeUserId: number | null;
	inviteeEmail: string | null;
}

export interface NotesInvitation {
	invitationId: string;
	workspaceId: string;
	scopeRootBoardId: string;
	role: NotesSharingRole;
	status: NotesInvitationStatus;
	inviterUserId: number;
	inviteeUserId: number | null;
	inviteeEmail: string | null;
	createdAt: string;
	respondedAt: string | null;
	expiresAt: string | null;
}

export interface NotesDocumentVersionConflictCurrent {
	workspaceId: string;
	version: number;
	updatedAt: string | null;
	document: unknown | null;
}

export interface NotesDocumentVersionConflictResponse {
	error: "version_conflict";
	current: NotesDocumentVersionConflictCurrent;
}

export function isNotesSharingRole(value: string): value is NotesSharingRole {
	return value === "viewer" || value === "editor";
}

export function isNotesInvitationStatus(value: string): value is NotesInvitationStatus {
	return (
		value === "pending" ||
		value === "accepted" ||
		value === "revoked" ||
		value === "expired"
	);
}

export function parseNotesShareScope(value: unknown): NotesShareScope | null {
	if (!isRecord(value)) {
		return null;
	}

	const workspaceId = parseNonEmptyString(value.workspaceId);
	const scopeRootBoardId = parseNonEmptyString(value.scopeRootBoardId);
	if (!workspaceId || !scopeRootBoardId) {
		return null;
	}
	if (value.includesDescendants !== undefined && value.includesDescendants !== true) {
		return null;
	}

	return {
		workspaceId,
		scopeRootBoardId,
		includesDescendants: true,
	};
}

export function parseNotesEffectiveAccess(value: unknown): NotesEffectiveAccess | null {
	if (!isRecord(value)) {
		return null;
	}

	const workspaceId = parseNonEmptyString(value.workspaceId);
	if (!workspaceId) {
		return null;
	}
	if (typeof value.isWorkspaceOwner !== "boolean") {
		return null;
	}
	if (typeof value.canRead !== "boolean" || typeof value.canEdit !== "boolean") {
		return null;
	}

	const effectiveRole = parseOptionalNotesSharingRole(value.effectiveRole);
	if (effectiveRole === undefined) {
		return null;
	}

	const rawScopes = Array.isArray(value.effectiveScopes) ? value.effectiveScopes : [];
	const effectiveScopes: NotesShareScope[] = [];
	for (const candidate of rawScopes) {
		const parsedScope = parseNotesShareScope(candidate);
		if (!parsedScope) {
			continue;
		}
		effectiveScopes.push(parsedScope);
	}

	return {
		workspaceId,
		isWorkspaceOwner: value.isWorkspaceOwner,
		effectiveRole,
		canRead: value.canRead || value.canEdit,
		canEdit: value.canEdit,
		effectiveScopes,
	};
}

export function parseNotesInvitation(value: unknown): NotesInvitation | null {
	if (!isRecord(value)) {
		return null;
	}

	const invitationId = parseNonEmptyString(value.invitationId);
	const workspaceId = parseNonEmptyString(value.workspaceId);
	const scopeRootBoardId = parseNonEmptyString(value.scopeRootBoardId);
	const role = parseNotesSharingRole(value.role);
	const status = parseNotesInvitationStatus(value.status);
	const inviterUserId = parsePositiveInteger(value.inviterUserId);
	const inviteeUserId = parseNullablePositiveInteger(value.inviteeUserId);
	const inviteeEmail = parseNullableTrimmedString(value.inviteeEmail);
	const createdAt = parseIsoTimestamp(value.createdAt);
	const respondedAt = parseNullableIsoTimestamp(value.respondedAt);
	const expiresAt = parseNullableIsoTimestamp(value.expiresAt);
	if (
		!invitationId ||
		!workspaceId ||
		!scopeRootBoardId ||
		!role ||
		!status ||
		inviterUserId === null ||
		inviteeUserId === undefined ||
		inviteeEmail === undefined ||
		!createdAt ||
		respondedAt === undefined ||
		expiresAt === undefined
	) {
		return null;
	}

	return {
		invitationId,
		workspaceId,
		scopeRootBoardId,
		role,
		status,
		inviterUserId,
		inviteeUserId,
		inviteeEmail,
		createdAt,
		respondedAt,
		expiresAt,
	};
}

export function parseNotesDocumentVersionConflictResponse(
	value: unknown,
): NotesDocumentVersionConflictResponse | null {
	if (!isRecord(value) || value.error !== "version_conflict" || !isRecord(value.current)) {
		return null;
	}

	const workspaceId = parseNonEmptyString(value.current.workspaceId);
	const version = parseNonNegativeInteger(value.current.version);
	const updatedAt = parseNullableIsoTimestamp(value.current.updatedAt);
	const document = value.current.document ?? null;
	if (!workspaceId || version === null || updatedAt === undefined) {
		return null;
	}

	return {
		error: "version_conflict",
		current: {
			workspaceId,
			version,
			updatedAt,
			document,
		},
	};
}

function parseNotesSharingRole(value: unknown): NotesSharingRole | null {
	if (typeof value !== "string") {
		return null;
	}
	const normalized = value.trim().toLowerCase();
	return isNotesSharingRole(normalized) ? normalized : null;
}

function parseOptionalNotesSharingRole(value: unknown): NotesSharingRole | null | undefined {
	if (value === null || value === undefined) {
		return null;
	}
	const parsedRole = parseNotesSharingRole(value);
	return parsedRole ?? undefined;
}

function parseNotesInvitationStatus(value: unknown): NotesInvitationStatus | null {
	if (typeof value !== "string") {
		return null;
	}
	const normalized = value.trim().toLowerCase();
	return isNotesInvitationStatus(normalized) ? normalized : null;
}

function parseNonEmptyString(value: unknown): string | null {
	if (typeof value !== "string") {
		return null;
	}
	const normalized = value.trim();
	return normalized.length > 0 ? normalized : null;
}

function parseNullableTrimmedString(value: unknown): string | null | undefined {
	if (value === null || value === undefined) {
		return null;
	}
	const normalized = parseNonEmptyString(value);
	return normalized ?? undefined;
}

function parseNonNegativeInteger(value: unknown): number | null {
	if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
		return null;
	}
	return value;
}

function parsePositiveInteger(value: unknown): number | null {
	if (typeof value !== "number" || !Number.isInteger(value) || value <= 0) {
		return null;
	}
	return value;
}

function parseNullablePositiveInteger(value: unknown): number | null | undefined {
	if (value === null || value === undefined) {
		return null;
	}
	const parsedValue = parsePositiveInteger(value);
	return parsedValue === null ? undefined : parsedValue;
}

function parseIsoTimestamp(value: unknown): string | null {
	if (typeof value !== "string") {
		return null;
	}
	const timestamp = Date.parse(value);
	if (!Number.isFinite(timestamp)) {
		return null;
	}
	return new Date(timestamp).toISOString();
}

function parseNullableIsoTimestamp(value: unknown): string | null | undefined {
	if (value === null || value === undefined) {
		return null;
	}
	const parsedTimestamp = parseIsoTimestamp(value);
	return parsedTimestamp === null ? undefined : parsedTimestamp;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}
