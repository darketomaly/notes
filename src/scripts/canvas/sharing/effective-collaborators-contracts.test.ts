import { describe, expect, it } from "vitest";
import fixtures from "../../../../tests/fixtures/notes-effective-collaborators.v1.json";
import { parseListNotesEffectiveCollaboratorsResponse as parse } from "./effective-collaborators-contracts";
import { createNotesShareGrantsClient } from "./share-grants-client";

// Copied from the backend's API-verified fixture of the same name.
const owner = fixtures.owner;
const collaborator = owner.collaborators[1];
const source = collaborator.grants[0];
const withCollaborator = (value: unknown) => ({ ...owner, collaborators: [value] });
const withSource = (value: unknown) => withCollaborator({ ...collaborator, grants: [value], effectiveRole: "viewer" });

describe("effective collaborator wire contract", () => {
	it.each(["owner", "reader", "empty"] as const)("accepts the API-verified %s envelope", (key) => {
		expect(parse(fixtures[key])).toEqual(fixtures[key]);
	});

	it("retains a legacy principal without inventing profile information", () => {
		const payload = withCollaborator({ ...collaborator, principalLogin: null, principalAvatarUrl: null });
		expect(parse(payload)).toEqual(payload);
	});

	it.each([
		["unversioned direct list", { ...owner, contractVersion: undefined }],
		["unknown version", { ...owner, contractVersion: "notes-effective-collaborators.v2" }],
		["duplicate principal", { ...owner, collaborators: [collaborator, collaborator] }],
		["invalid principal", withCollaborator({ ...collaborator, principalUserId: Number.MAX_SAFE_INTEGER + 1 })],
		["missing login", withCollaborator({ ...collaborator, principalLogin: undefined })],
		["invalid login", withCollaborator({ ...collaborator, principalLogin: "bad.user" })],
		["missing avatar", withCollaborator({ ...collaborator, principalAvatarUrl: undefined })],
		["missing sources", withCollaborator({ ...collaborator, grants: [] })],
		["incorrect effective role", withCollaborator({ ...collaborator, effectiveRole: "viewer" })],
		["unknown role", withSource({ ...source, role: "owner" })],
		["wrong inheritance", withSource({ ...source, isInherited: true })],
		["hidden direct scope", withSource({ ...source, grantingScope: null })],
		["managed hidden scope", withSource({ ...source, isInherited: true, grantingScope: null })],
		["missing managed ID", withSource({ ...source, grantId: null })],
		["unmanaged actionable ID", withSource({ ...source, canManage: false })],
		["reader with managed grants", { ...owner, canManageSharing: false }],
		["duplicate actionable ID", withCollaborator({ ...collaborator, grants: [source, source], effectiveRole: "viewer" })],
	])("rejects the entire malformed envelope: %s", (_name, payload) => {
		expect(parse(payload)).toBeNull();
	});

	it.each(["workspaceId", "boardId", "ownerUserId"] as const)("rejects a response for another %s", async (field) => {
		const payload = { ...owner, [field]: field === "ownerUserId" ? 9 : "another-scope" };
		const client = createNotesShareGrantsClient({
			fetchImpl: async () => Response.json(payload), isLocalhostOverride: false,
		});
		await expect(client.listCollaborators({
			workspaceId: owner.workspaceId, boardId: owner.boardId, userId: String(owner.ownerUserId),
		})).rejects.toMatchObject({ name: "NotesShareGrantsRequestError" });
	});

	it.each(fixtures.errors)("surfaces API errors without a success-shaped empty roster: $statusCode", async (fixture) => {
		const client = createNotesShareGrantsClient({
			fetchImpl: async () => Response.json(fixture.response, { status: fixture.statusCode }),
			isLocalhostOverride: false,
		});
		await expect(client.listCollaborators({ workspaceId: owner.workspaceId, boardId: owner.boardId }))
			.rejects.toMatchObject(fixture.statusCode === 401
				? { name: "NotesShareGrantsAuthError" }
				: { status: fixture.statusCode, code: fixture.response.error, message: fixture.response.message });
	});
});
