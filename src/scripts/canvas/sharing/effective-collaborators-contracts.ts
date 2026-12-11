import {
	isNotesSharingRole, isRecord, parseGitHubLogin, parseNonEmptyString,
	parsePositiveInteger, parsePositiveIntegerString, type NotesSharingRole,
} from "./contracts";

export const EFFECTIVE_COLLABORATORS_VIEW = "effective-v1";
export const EFFECTIVE_COLLABORATORS_VERSION = "notes-effective-collaborators.v1";

export interface NotesCollaboratorGrantingScope {
	boardId: string;
	boardTitle: string;
}

export interface NotesEffectiveCollaboratorGrant {
	grantId: string | null;
	role: NotesSharingRole;
	isInherited: boolean;
	grantingScope: NotesCollaboratorGrantingScope | null;
	canManage: boolean;
}

export interface NotesEffectiveCollaborator {
	principalUserId: number;
	principalLogin: string | null;
	principalAvatarUrl: string | null;
	effectiveRole: NotesSharingRole;
	grants: NotesEffectiveCollaboratorGrant[];
}

export interface ListNotesEffectiveCollaboratorsResponse {
	contractVersion: typeof EFFECTIVE_COLLABORATORS_VERSION;
	workspaceId: string;
	ownerUserId: number;
	boardId: string;
	canManageSharing: boolean;
	collaborators: NotesEffectiveCollaborator[];
}

export function parseListNotesEffectiveCollaboratorsResponse(
	value: unknown,
): ListNotesEffectiveCollaboratorsResponse | null {
	if (!isRecord(value) || value.contractVersion !== EFFECTIVE_COLLABORATORS_VERSION) return null;
	const workspaceId = parseNonEmptyString(value.workspaceId);
	const boardId = parseNonEmptyString(value.boardId);
	const ownerUserId = parsePositiveInteger(value.ownerUserId);
	if (!workspaceId || !boardId || ownerUserId === null || !Number.isSafeInteger(ownerUserId) ||
		typeof value.canManageSharing !== "boolean" || !Array.isArray(value.collaborators)) return null;

	const collaborators: NotesEffectiveCollaborator[] = [];
	const principals = new Set<number>();
	const grantIds = new Set<string>();
	for (const entry of value.collaborators) {
		if (!isRecord(entry)) return null;
		const principalUserId = parsePositiveInteger(entry.principalUserId);
		const principalLogin = parseGitHubLogin(entry.principalLogin);
		const principalAvatarUrl = parseNonEmptyString(entry.principalAvatarUrl);
		if (principalUserId === null || !Number.isSafeInteger(principalUserId) || principals.has(principalUserId) ||
			(entry.principalLogin !== null && !principalLogin) ||
			(entry.principalAvatarUrl !== null && !principalAvatarUrl) ||
			typeof entry.effectiveRole !== "string" || !isNotesSharingRole(entry.effectiveRole) ||
			!Array.isArray(entry.grants) || entry.grants.length === 0) return null;

		const grants: NotesEffectiveCollaboratorGrant[] = [];
		for (const source of entry.grants) {
			if (!isRecord(source) || typeof source.role !== "string" || !isNotesSharingRole(source.role) ||
				typeof source.isInherited !== "boolean" || typeof source.canManage !== "boolean") return null;
			const grantId = parsePositiveIntegerString(source.grantId);
			if (source.grantId !== null && !grantId) return null;
			let grantingScope: NotesCollaboratorGrantingScope | null = null;
			if (source.grantingScope !== null) {
				if (!isRecord(source.grantingScope)) return null;
				const sourceBoardId = parseNonEmptyString(source.grantingScope.boardId);
				const boardTitle = parseNonEmptyString(source.grantingScope.boardTitle);
				if (!sourceBoardId || !boardTitle || source.isInherited !== (sourceBoardId !== boardId)) return null;
				grantingScope = { boardId: sourceBoardId, boardTitle };
			} else if (!source.isInherited) return null;
			if (source.canManage) {
				if (!value.canManageSharing || !grantId || !grantingScope) return null;
			} else if (grantId !== null) return null;
			if (grantId !== null) {
				if (grantIds.has(grantId)) return null;
				grantIds.add(grantId);
			}
			grants.push({
				grantId, role: source.role, isInherited: source.isInherited,
				grantingScope, canManage: source.canManage,
			});
		}
		const strongestRole = grants.some((grant) => grant.role === "editor") ? "editor" : "viewer";
		if (entry.effectiveRole !== strongestRole) return null;
		principals.add(principalUserId);
		collaborators.push({
			principalUserId, principalLogin, principalAvatarUrl, effectiveRole: strongestRole, grants,
		});
	}
	return {
		contractVersion: EFFECTIVE_COLLABORATORS_VERSION,
		workspaceId, ownerUserId, boardId, canManageSharing: value.canManageSharing, collaborators,
	};
}
