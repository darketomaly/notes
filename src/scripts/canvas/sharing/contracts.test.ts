import { describe, expect, it } from "vitest";
import {
	parseNotesDocumentVersionConflictResponse,
	parseNotesEffectiveAccess,
	parseNotesInvitation,
	parseNotesShareScope,
} from "./contracts";

describe("sharing contracts", () => {
	it("parses share scope and enforces descendant inheritance flag", () => {
		const parsed = parseNotesShareScope({
			workspaceId: "workspace-1",
			scopeRootBoardId: "board-company",
			includesDescendants: true,
		});

		expect(parsed).toEqual({
			workspaceId: "workspace-1",
			scopeRootBoardId: "board-company",
			includesDescendants: true,
		});
		expect(
			parseNotesShareScope({
				workspaceId: "workspace-1",
				scopeRootBoardId: "board-company",
				includesDescendants: false,
			}),
		).toBeNull();
	});

	it("parses effective access and normalizes read-from-edit consistency", () => {
		const parsed = parseNotesEffectiveAccess({
			workspaceId: "workspace-1",
			isWorkspaceOwner: false,
			effectiveRole: "EDITOR",
			canRead: false,
			canEdit: true,
			effectiveScopes: [
				{
					workspaceId: "workspace-1",
					scopeRootBoardId: "board-company",
					includesDescendants: true,
				},
			],
		});

		expect(parsed).toEqual({
			workspaceId: "workspace-1",
			isWorkspaceOwner: false,
			effectiveRole: "editor",
			canRead: true,
			canEdit: true,
			effectiveScopes: [
				{
					workspaceId: "workspace-1",
					scopeRootBoardId: "board-company",
					includesDescendants: true,
				},
			],
		});
		expect(
			parseNotesEffectiveAccess({
				workspaceId: "workspace-1",
				isWorkspaceOwner: false,
				effectiveRole: "admin",
				canRead: true,
				canEdit: false,
				effectiveScopes: [],
			}),
		).toBeNull();
	});

	it("parses invitation payloads with role/status and optional participant fields", () => {
		const parsed = parseNotesInvitation({
			invitationId: "invite-1",
			workspaceId: "workspace-1",
			scopeRootBoardId: "board-company",
			role: "viewer",
			status: "pending",
			inviterUserId: 10,
			inviteeUserId: null,
			inviteeEmail: "friend@example.com",
			createdAt: "2026-01-02T03:04:05.000Z",
			respondedAt: null,
			expiresAt: "2026-01-09T03:04:05.000Z",
		});

		expect(parsed).toEqual({
			invitationId: "invite-1",
			workspaceId: "workspace-1",
			scopeRootBoardId: "board-company",
			role: "viewer",
			status: "pending",
			inviterUserId: 10,
			inviteeUserId: null,
			inviteeEmail: "friend@example.com",
			createdAt: "2026-01-02T03:04:05.000Z",
			respondedAt: null,
			expiresAt: "2026-01-09T03:04:05.000Z",
		});
		expect(
			parseNotesInvitation({
				invitationId: "invite-1",
				workspaceId: "workspace-1",
				scopeRootBoardId: "board-company",
				role: "viewer",
				status: "pending",
				inviterUserId: 10,
				inviteeUserId: 0,
				inviteeEmail: "friend@example.com",
				createdAt: "2026-01-02T03:04:05.000Z",
				respondedAt: null,
				expiresAt: "2026-01-09T03:04:05.000Z",
			}),
		).toBeNull();
	});

	it("parses version_conflict envelopes for optimistic concurrency handling", () => {
		const parsed = parseNotesDocumentVersionConflictResponse({
			error: "version_conflict",
			current: {
				workspaceId: "workspace-1",
				version: 4,
				updatedAt: "2026-01-02T03:04:06.000Z",
				document: { version: 1, rootBoard: { id: "root" } },
			},
		});

		expect(parsed).toEqual({
			error: "version_conflict",
			current: {
				workspaceId: "workspace-1",
				version: 4,
				updatedAt: "2026-01-02T03:04:06.000Z",
				document: { version: 1, rootBoard: { id: "root" } },
			},
		});
		expect(parseNotesDocumentVersionConflictResponse({ error: "other" })).toBeNull();
	});
});
