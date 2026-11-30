import { describe, expect, it } from "vitest";
import {
	NOTES_REALTIME_PROTOCOL_VERSION,
	parseNotesRealtimeEventEnvelope,
	parseNotesRealtimeSessionResponse,
} from "./contracts";

describe("realtime contracts", () => {
	it("parses realtime session response with scope and capabilities", () => {
		const parsed = parseNotesRealtimeSessionResponse({
			workspaceId: "default",
			ownerUserId: 9001,
			version: 4,
			updatedAt: "2026-01-02T03:04:05.000Z",
			scope: {
				boardId: "company",
				ancestryBoardIds: ["home", "company"],
			},
			access: {
				workspaceId: "default",
				isWorkspaceOwner: false,
				effectiveRole: "viewer",
				canRead: true,
				canEdit: false,
				effectiveScopes: [
					{
						workspaceId: "default",
						scopeRootBoardId: "company",
						includesDescendants: true,
					},
				],
			},
			realtime: {
				protocolVersion: NOTES_REALTIME_PROTOCOL_VERSION,
				sessionId: "f4f4e640de1946ddb3dcde2b97243245",
				actorUserId: 9002,
				issuedAt: "2026-01-02T03:04:05.000Z",
				expiresAt: "2026-01-02T03:34:05.000Z",
				heartbeatIntervalMs: 15000,
				idleTimeoutMs: 60000,
				capabilities: {
					cursorPresence: true,
					textCaretPresence: true,
					textRangePresence: true,
					realtimeDocumentOps: false,
				},
			},
		});

		expect(parsed).toEqual({
			workspaceId: "default",
			ownerUserId: 9001,
			version: 4,
			updatedAt: "2026-01-02T03:04:05.000Z",
			scope: {
				boardId: "company",
				ancestryBoardIds: ["home", "company"],
			},
			access: {
				workspaceId: "default",
				isWorkspaceOwner: false,
				effectiveRole: "viewer",
				canRead: true,
				canEdit: false,
				effectiveScopes: [
					{
						workspaceId: "default",
						scopeRootBoardId: "company",
						includesDescendants: true,
					},
				],
			},
			realtime: {
				protocolVersion: NOTES_REALTIME_PROTOCOL_VERSION,
				sessionId: "f4f4e640de1946ddb3dcde2b97243245",
				actorUserId: 9002,
				issuedAt: "2026-01-02T03:04:05.000Z",
				expiresAt: "2026-01-02T03:34:05.000Z",
				heartbeatIntervalMs: 15000,
				idleTimeoutMs: 60000,
				capabilities: {
					cursorPresence: true,
					textCaretPresence: true,
					textRangePresence: true,
					realtimeDocumentOps: false,
				},
			},
		});
	});

	it("rejects session payloads with unsupported protocol version", () => {
		expect(
			parseNotesRealtimeSessionResponse({
				workspaceId: "default",
				ownerUserId: 9001,
				version: 4,
				updatedAt: null,
				scope: {
					boardId: "company",
					ancestryBoardIds: ["home", "company"],
				},
				access: {
					workspaceId: "default",
					isWorkspaceOwner: false,
					effectiveRole: "viewer",
					canRead: true,
					canEdit: false,
					effectiveScopes: [],
				},
				realtime: {
					protocolVersion: "notes-realtime.v0",
					sessionId: "f4f4e640de1946ddb3dcde2b97243245",
					actorUserId: 9002,
					issuedAt: "2026-01-02T03:04:05.000Z",
					expiresAt: "2026-01-02T03:34:05.000Z",
					heartbeatIntervalMs: 15000,
					idleTimeoutMs: 60000,
					capabilities: {
						cursorPresence: true,
						textCaretPresence: true,
						textRangePresence: true,
						realtimeDocumentOps: false,
					},
				},
			}),
		).toBeNull();
	});

	it("parses cursor presence envelope payload", () => {
		const parsed = parseNotesRealtimeEventEnvelope({
			protocolVersion: NOTES_REALTIME_PROTOCOL_VERSION,
			eventId: "evt-1",
			workspaceId: "default",
			ownerUserId: 9001,
			sentAt: "2026-01-02T03:04:05.000Z",
			participant: {
				userId: 9002,
				displayName: "Alex",
			},
			payload: {
				type: "presence.cursor",
				boardId: "company",
				pointer: { x: 120.5, y: 210.25 },
				camera: { x: -40, y: 80, zoom: 1.2 },
			},
		});

		expect(parsed).toEqual({
			protocolVersion: NOTES_REALTIME_PROTOCOL_VERSION,
			eventId: "evt-1",
			workspaceId: "default",
			ownerUserId: 9001,
			sentAt: "2026-01-02T03:04:05.000Z",
			participant: {
				userId: 9002,
				displayName: "Alex",
			},
			payload: {
				type: "presence.cursor",
				boardId: "company",
				pointer: { x: 120.5, y: 210.25 },
				camera: { x: -40, y: 80, zoom: 1.2 },
			},
		});
	});

	it("rejects caret presence payloads with invalid ranges", () => {
		expect(
			parseNotesRealtimeEventEnvelope({
				protocolVersion: NOTES_REALTIME_PROTOCOL_VERSION,
				eventId: "evt-1",
				workspaceId: "default",
				ownerUserId: 9001,
				sentAt: "2026-01-02T03:04:05.000Z",
				participant: {
					userId: 9002,
					displayName: "Alex",
				},
				payload: {
					type: "presence.caret",
					noteId: "note-1",
					start: -1,
					end: 5,
					direction: "forward",
				},
			}),
		).toBeNull();
	});
});
