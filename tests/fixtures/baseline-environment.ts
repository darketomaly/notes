import { expect, type BrowserContext } from "@playwright/test";
import { parseCanvasDocumentValue, type CanvasDocumentV1 } from "../../src/scripts/canvas/document";
import { parseNotesShareGrant, type NotesShareGrant } from "../../src/scripts/canvas/sharing/contracts";
import { buildMockEffectiveCollaborators } from "../../src/scripts/canvas/sharing/effective-collaborators-mock";
import { EFFECTIVE_COLLABORATORS_VERSION } from "../../src/scripts/canvas/sharing/effective-collaborators-contracts";
import { resolveBoardPathById } from "../../src/scripts/canvas/history";
import { BASELINE_ASSET_ORIGIN } from "./baseline-document";
import { mockNotesEnvironment, OWN_HOME_ID } from "./notes-environment";

interface SaveAttempt {
	bytes: number;
	baseVersion: number;
	saveId: string;
	outcome: "pending" | "committed" | "503" | "response-lost" | "conflict" | "replayed";
}

function createGate() {
	let requested = () => {};
	let release = () => {};
	const started = new Promise<void>((resolve) => { requested = resolve; });
	const wait = new Promise<void>((resolve) => { release = resolve; });
	return { started, requested, wait, release };
}

const image = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="#7090c0"/></svg>';

export async function mockBaselineEnvironment(
	context: BrowserContext,
	document: CanvasDocumentV1,
	latency = { documentMs: 0, grantsMs: 0, imageMs: 0 },
) {
	const notesEnvironment = await mockNotesEnvironment(context, { ownDocument: document });
	const parsedDocument = parseCanvasDocumentValue(document);
	if (!parsedDocument) throw new Error("Invalid initial baseline document.");
	let storedDocument = parsedDocument;
	let version = 1;
	let sessionUserId = 7;
	let lastSaveId: string | null = null;
	let savesUnavailable = false;
	let sessionUnavailable = false;
	let nextSaveGate: ReturnType<typeof createGate> | null = null;
	let nextLoadGate: ReturnType<typeof createGate> | null = null;
	let nextFailure: "503" | "response-lost" | null = null;
	const attempts: SaveAttempt[] = [];
	const grantRequests: string[] = [];
	const imageRequests: string[] = [];
	const grantGates = new Map<string, ReturnType<typeof createGate>>();
	const grantFailures = new Map<string, number>();
	const grantOverrides = new Map<string, NotesShareGrant[]>();
	const getGrants = (boardId: string): NotesShareGrant[] => {
		const override = grantOverrides.get(boardId);
		if (override) return override;
		const count = boardId === OWN_HOME_ID || boardId === "baseline-board-1" ? 5 : 0;
		return Array.from({ length: count }, (_, index) => ({
			grantId: String(1 + index + (boardId === OWN_HOME_ID ? 0 : 5)),
			workspaceId: "default",
			scopeRootBoardId: boardId,
			role: "editor",
			principalUserId: 100 + index + (boardId === OWN_HOME_ID ? 0 : 5),
			principalLogin: `baseline-${boardId === OWN_HOME_ID ? "root" : "child"}-${index}`,
			principalAvatarUrl: `${BASELINE_ASSET_ORIGIN}/${boardId}-avatar-${index}.svg`,
			createdAt: "2026-01-01T00:00:00.000Z",
			updatedAt: "2026-01-01T00:00:00.000Z",
			revokedAt: null,
		}));
	};
	const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
	await context.route("https://api.darketomaly.com/v1/auth/session", async (route) => {
		if (!sessionUnavailable) return route.fallback();
		await route.fulfill({ status: 503, json: { error: "unavailable" } });
	});
	await context.route("https://api.darketomaly.com/v1/notes/document**", async (route) => {
		expect(new URL(route.request().url()).searchParams.has("ownerUserId")).toBe(false);
		if (route.request().method() === "GET") {
			const gate = nextLoadGate;
			nextLoadGate = null;
			if (gate) {
				gate.requested();
				await gate.wait;
			}
			await wait(latency.documentMs);
			await route.fulfill({ json: { workspaceId: "default", version, document: storedDocument } });
			return;
		}
		expect(route.request().method()).toBe("PUT");
		const payload: unknown = route.request().postDataJSON();
		if (!payload || typeof payload !== "object") throw new Error("Missing baseline PUT payload.");
		const incoming = parseCanvasDocumentValue(Reflect.get(payload, "document"));
		if (!incoming) throw new Error("Invalid baseline PUT document.");
		expect(Reflect.get(payload, "ownerUserId")).toBeUndefined();
		const baseVersion: unknown = Reflect.get(payload, "baseVersion");
		if (typeof baseVersion !== "number") throw new Error("Missing baseline baseVersion.");
		const saveId: unknown = Reflect.get(payload, "saveId");
		if (typeof saveId !== "string") throw new Error("Missing baseline saveId.");
		const body = route.request().postDataBuffer();
		if (!body) throw new Error("Missing baseline PUT body.");
		const attempt: SaveAttempt = {
			bytes: body.byteLength,
			baseVersion,
			saveId,
			outcome: "pending",
		};
		attempts.push(attempt);
		const gate = nextSaveGate;
		const failure = nextFailure;
		nextSaveGate = null;
		nextFailure = null;
		if (gate) {
			gate.requested();
			await gate.wait;
		}
		await wait(latency.documentMs);
		if (savesUnavailable || failure === "503") {
			attempt.outcome = "503";
			await route.fulfill({ status: 503, json: { error: "unavailable", message: "Synthetic fault." } });
			return;
		}
		if (saveId === lastSaveId && baseVersion + 1 === version) {
			attempt.outcome = "replayed";
			await route.fulfill({ json: { workspaceId: "default", version, saveId, document: storedDocument } });
			return;
		}
		if (baseVersion !== version) {
			attempt.outcome = "conflict";
			await route.fulfill({
				status: 409,
				json: { error: "version_conflict", current: { workspaceId: "default", version, document: storedDocument } },
			});
			return;
		}
		storedDocument = incoming;
		version += 1;
		lastSaveId = saveId;
		attempt.outcome = failure === "response-lost" ? "response-lost" : "committed";
		if (failure === "response-lost") {
			await route.abort("failed");
			return;
		}
		await route.fulfill({ json: { workspaceId: "default", version, saveId, document: storedDocument } });
	});
	await context.route("https://api.darketomaly.com/v1/notes/share/grants**", async (route) => {
		expect(route.request().method()).toBe("GET");
		const query = new URL(route.request().url()).searchParams;
		expect(query.get("view")).toBe("effective-v1");
		const boardId = query.get("boardId");
		if (!boardId) throw new Error("Missing baseline grants board.");
		grantRequests.push(boardId);
		const gate = grantGates.get(boardId);
		grantGates.delete(boardId);
		const failure = grantFailures.get(boardId);
		grantFailures.delete(boardId);
		if (gate) {
			gate.requested();
			await gate.wait;
		}
		await wait(latency.grantsMs);
		if (failure) {
			await route.fulfill({ status: failure, json: { error: "unavailable", message: "Synthetic collaborator failure." } });
			return;
		}
		const path = resolveBoardPathById(storedDocument.rootBoard, boardId);
		if (!path) {
			await route.fulfill({ status: 400, json: { error: "invalid_board_id", message: "Board does not exist." } });
			return;
		}
		const grants = path.flatMap((board) => getGrants(board.id));
		if (grants.some((grant) => !parseNotesShareGrant(grant))) throw new Error("Invalid baseline grant fixture.");
		await route.fulfill({ json: {
			contractVersion: EFFECTIVE_COLLABORATORS_VERSION,
			workspaceId: "default", ownerUserId: sessionUserId, boardId, canManageSharing: true,
			collaborators: buildMockEffectiveCollaborators(grants, "default",
				path.map((board) => ({ boardId: board.id, boardTitle: board.title }))),
		} });
	});
	await context.route(`${BASELINE_ASSET_ORIGIN}/**`, async (route) => {
		imageRequests.push(new URL(route.request().url()).pathname);
		await wait(latency.imageMs);
		await route.fulfill({
			contentType: "image/svg+xml",
			headers: { "Timing-Allow-Origin": "*" },
			body: image,
		});
	});
	return {
		attempts,
		grantRequests,
		imageRequests,
		setGrants: (boardId: string, grants: NotesShareGrant[]) => { grantOverrides.set(boardId, grants); },
		failNextGrants: (boardId: string, status = 503) => { grantFailures.set(boardId, status); },
		getDocument: () => storedDocument,
		getVersion: () => version,
		remoteWrite: (document: CanvasDocumentV1) => {
			storedDocument = document;
			version += 1;
			lastSaveId = null;
		},
		setSession: (authenticated: boolean, userId = sessionUserId) => {
			sessionUserId = userId;
			notesEnvironment.setSession(authenticated, userId);
		},
		setSavesUnavailable: (value: boolean) => { savesUnavailable = value; },
		setSessionUnavailable: (value: boolean) => { sessionUnavailable = value; },
		blockNextSave: () => {
			const gate = createGate();
			nextSaveGate = gate;
			return { requested: gate.started, release: gate.release };
		},
		blockNextLoad: () => {
			const gate = createGate();
			nextLoadGate = gate;
			return { requested: gate.started, release: gate.release };
		},
		failNextSave: () => { nextFailure = "503"; },
		loseNextSaveResponse: () => { nextFailure = "response-lost"; },
		blockNextGrants: (boardId: string) => {
			const gate = createGate();
			grantGates.set(boardId, gate);
			return { requested: gate.started, release: gate.release };
		},
	};
}
