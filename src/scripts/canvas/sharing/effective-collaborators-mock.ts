import type { NotesShareGrant } from "./contracts";
import type {
	NotesCollaboratorGrantingScope, NotesEffectiveCollaborator,
} from "./effective-collaborators-contracts";

export function buildMockEffectiveCollaborators(
	grants: NotesShareGrant[],
	workspaceId: string,
	path: readonly NotesCollaboratorGrantingScope[],
): NotesEffectiveCollaborator[] {
	const boardId = path[path.length - 1]?.boardId;
	const scopes = new Map(path.map((scope) => [scope.boardId, scope]));
	const grouped = new Map<number, NotesShareGrant[]>();
	for (const grant of grants) {
		if (grant.workspaceId !== workspaceId || grant.revokedAt !== null || !scopes.has(grant.scopeRootBoardId)) continue;
		const matches = grouped.get(grant.principalUserId) ?? [];
		matches.push(grant);
		grouped.set(grant.principalUserId, matches);
	}
	return Array.from(grouped.values(), (sources): NotesEffectiveCollaborator => {
		const profile = sources.reduce((latest, candidate) =>
			candidate.updatedAt > latest.updatedAt ||
			(candidate.updatedAt === latest.updatedAt && BigInt(candidate.grantId) > BigInt(latest.grantId))
				? candidate : latest);
		return {
			principalUserId: profile.principalUserId,
			principalLogin: profile.principalLogin,
			principalAvatarUrl: profile.principalAvatarUrl,
			effectiveRole: sources.some((grant) => grant.role === "editor") ? "editor" : "viewer",
			grants: sources.sort((left, right) =>
				Number(left.scopeRootBoardId !== boardId) - Number(right.scopeRootBoardId !== boardId) ||
				left.scopeRootBoardId.localeCompare(right.scopeRootBoardId),
			).map((grant) => {
				const grantingScope = scopes.get(grant.scopeRootBoardId);
				if (!grantingScope) throw new Error("Development grant is missing its granting board.");
				return {
					grantId: grant.grantId, role: grant.role, isInherited: grant.scopeRootBoardId !== boardId,
					grantingScope, canManage: true,
				};
			}),
		};
	}).sort((left, right) =>
		(left.principalLogin ?? "").localeCompare(right.principalLogin ?? "", undefined, { sensitivity: "base" }) ||
		left.principalUserId - right.principalUserId);
}
