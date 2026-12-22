import { expect, type BrowserContext } from "@playwright/test";
import {
	createCanvasDocumentSnapshot,
	parseCanvasDocumentValue,
	type CanvasDocument,
} from "../../src/scripts/canvas/document";

export const NOTES_ORIGIN = "https://notes.e2e.test";
export const HOST_ORIGIN = "https://host.e2e.test";
export const SHARED_BOARD_ID = "shared-company";
export const SYNC_NAMESPACE = "notes-canvas-url-sync.v1";
export const OWN_HOME_ID = "own-home";
export const SHARED_QUERY = new URLSearchParams({
	board: SHARED_BOARD_ID,
	title: "Company",
}).toString();

export function createOwnDocument(): CanvasDocument {
	return createCanvasDocumentSnapshot({
		rootBoard: {
			id: OWN_HOME_ID,
			title: "Home",
			items: [
				{
					id: "private-note",
					type: "note",
					x: 200,
					y: 200,
					htmlContent: "My private note",
					typingBold: false,
				},
				{
					id: "private-group",
					type: "group",
					x: 500,
					y: 200,
					title: "Child",
					board: { id: "own-child", title: "Child", items: [], connections: [] },
				},
			],
			connections: [],
		},
		boardPathIds: [OWN_HOME_ID, "own-child"],
	});
}

function createSharedDocument(): CanvasDocument {
	return createCanvasDocumentSnapshot({
		rootBoard: {
			id: SHARED_BOARD_ID,
			title: "Company",
			items: [{
				id: "shared-note",
				type: "note",
				x: 200,
				y: 200,
				htmlContent: "Shared company note",
				typingBold: false,
			}],
			connections: [],
		},
		boardPathIds: [SHARED_BOARD_ID],
	});
}

interface RequestGate {
	started: () => void;
	wait: Promise<void>;
}

function createRequestGate() {
	let started = () => {};
	let release = () => {};
	const requested = new Promise<void>((resolve) => { started = resolve; });
	const wait = new Promise<void>((resolve) => { release = resolve; });
	return { gate: { started, wait }, requested, release };
}

export async function mockNotesEnvironment(
	context: BrowserContext,
	{
		authenticated = true,
		ownDocument = null,
		sharedRole = null,
		sharedDocument: initialSharedDocument,
	}: {
		authenticated?: boolean;
		ownDocument?: CanvasDocument | null;
		sharedRole?: "viewer" | "editor" | null;
		sharedDocument?: CanvasDocument;
	} = {},
) {
	const siteOrigin = process.env.NOTES_TEST_HOST_ORIGIN;
	if (siteOrigin && (new URL(siteOrigin).hostname !== "127.0.0.1" || new URL(siteOrigin).protocol !== "http:")) {
		throw new Error("The framework-site test server must use an owned HTTP loopback origin.");
	}
	let isAuthenticated = authenticated;
	let sessionUserId = 7;
	let nextSessionGate: RequestGate | null = null;
	let nextSaveGate: RequestGate | null = null;
	let ownLoadGate: RequestGate | null = null;
	let sharedResolveCount = 0;
	let sharedDocument = initialSharedDocument ?? createSharedDocument();
	const documentVersions = { own: 1, shared: 1 };
	const cloudWrites: Array<{ ownerUserId: unknown; document: CanvasDocument }> = [];
	const sharedAccess = {
		workspaceId: "default",
		isWorkspaceOwner: false,
		effectiveRole: sharedRole,
		canRead: sharedRole !== null,
		canEdit: sharedRole === "editor",
		effectiveScopes: [{
			workspaceId: "default",
			scopeRootBoardId: SHARED_BOARD_ID,
			includesDescendants: true,
		}],
	};
	await context.route("**/*", async (route) => {
		const url = new URL(route.request().url());
		if (url.origin === NOTES_ORIGIN) {
			const response = await route.fetch({
				url: `http://127.0.0.1:4387${url.pathname}${url.search}`,
			});
			await route.fulfill({ response });
			return;
		}
		if (url.origin === HOST_ORIGIN) {
			if (siteOrigin) {
				if (url.pathname === "/api/auth/me") {
					await route.fulfill({ json: { authenticated: false } });
					return;
				}
				const response = await route.fetch({ url: `${siteOrigin}${url.pathname}${url.search}` });
				const html = response.headers()["content-type"]?.includes("text/html");
				await route.fulfill({
					response,
					body: html ? (await response.text()).replaceAll("https://notes.darketomaly.com", NOTES_ORIGIN) : undefined,
				});
				return;
			}
			await route.fulfill({
				contentType: "text/html",
				body: `<!doctype html>
					<title>Notes | Company</title>
					<iframe src="${NOTES_ORIGIN}/?${url.searchParams}" allow="clipboard-write 'src'"
						style="width: 100%; height: 90vh"></iframe>
					<script>
						const frame = document.querySelector("iframe");
						window.addEventListener("message", (event) => {
							if (event.source !== frame.contentWindow ||
								event.data.namespace !== "${SYNC_NAMESPACE}") return;
							const payload = event.data;
							const url = new URL(location.href);
							if (payload.pageTitle) {
								url.searchParams.set("title", payload.pageTitle);
								document.title = payload.pageTitle;
							}
							if (payload.kind === "ready") {
								history.replaceState(null, "", url);
								frame.contentWindow.postMessage({
									namespace: "${SYNC_NAMESPACE}",
									kind: "set-board",
									boardId: url.searchParams.get("board"),
								}, "${NOTES_ORIGIN}");
							}
							if (payload.kind === "board-changed") {
								url.searchParams.set("board", payload.boardId);
								history.replaceState(null, "", url);
							}
							if (payload.kind === "title-changed") {
								history.replaceState(null, "", url);
							}
						});
					</script>`,
			});
			return;
		}
		if (url.hostname === "api.darketomaly.com") {
			if (url.pathname === "/v1/auth/session") {
				const gate = nextSessionGate;
				nextSessionGate = null;
				if (gate) {
					gate.started();
					await gate.wait;
				}
				await route.fulfill({
					json: {
						authenticated: isAuthenticated,
						user: isAuthenticated ? { id: sessionUserId } : null,
					},
				});
				return;
			}
			if (url.pathname === "/v1/notes/share/resolve-board-link") {
				if (url.searchParams.get("boardId") !== SHARED_BOARD_ID) {
					await route.fulfill({
						status: 404,
						json: { error: "board_not_found", message: "Board not found." },
					});
					return;
				}
				sharedResolveCount += 1;
				await route.fulfill({
					json: {
						workspaceId: "default",
						ownerUserId: 42,
						boardId: SHARED_BOARD_ID,
						boardTitle: "Company",
					},
				});
				return;
			}
			if (url.pathname === "/v1/notes/document") {
				if (!isAuthenticated) {
					await route.fulfill({ status: 401, json: { error: "unauthorized" } });
					return;
				}
				if (route.request().method() === "PUT") {
					const payload: unknown = route.request().postDataJSON();
					if (!payload || typeof payload !== "object") {
						throw new Error("Missing cloud write payload.");
					}
					const document = parseCanvasDocumentValue(Reflect.get(payload, "document"));
					if (!document) {
						throw new Error("Invalid cloud write document.");
					}
					const ownerUserId: unknown = Reflect.get(payload, "ownerUserId");
					if (document.rootBoard.id === SHARED_BOARD_ID) {
						expect(ownerUserId).toBe(42);
						expect(sharedRole).toBe("editor");
						expect(Reflect.get(payload, "scopeRootBoardId")).toBe(SHARED_BOARD_ID);
						sharedDocument = document;
					} else {
						expect(ownerUserId).toBeUndefined();
						ownDocument = document;
					}
					cloudWrites.push({ ownerUserId, document });
					const version = ++documentVersions[ownerUserId === 42 ? "shared" : "own"];
					const gate = nextSaveGate;
					nextSaveGate = null;
					if (gate) {
						gate.started();
						await gate.wait;
					}
					await route.fulfill({
						json: { workspaceId: "default", version, saveId: Reflect.get(payload, "saveId"), document },
					});
					return;
				}
				expect(route.request().method()).toBe("GET");
				if (url.searchParams.get("ownerUserId") === "42") {
					await route.fulfill(sharedRole ? {
						json: {
							workspaceId: "default",
							version: documentVersions.shared,
							scopeRootBoardId: SHARED_BOARD_ID,
							access: sharedAccess,
							document: sharedDocument,
						},
					} : {
						status: 403,
						json: { error: "forbidden", message: "No access." },
					});
					return;
				}
				expect(url.searchParams.has("ownerUserId")).toBe(false);
				expect(url.searchParams.has("boardId")).toBe(false);
				const gate = ownLoadGate;
				if (gate) {
					gate.started();
					await gate.wait;
				}
				await route.fulfill({
					json: { workspaceId: "default", version: documentVersions.own, document: ownDocument },
				});
				return;
			}
			if (url.pathname === "/v1/notes/share/grants") {
				await route.fulfill({
					json: {
						contractVersion: "notes-effective-collaborators.v1",
						workspaceId: "default",
						ownerUserId: url.searchParams.has("ownerUserId") ? 42 : sessionUserId,
						boardId: url.searchParams.get("boardId"),
						canManageSharing: !url.searchParams.has("ownerUserId"),
						collaborators: [],
					},
				});
				return;
			}
			throw new Error(`Unexpected API request: ${url}`);
		}
		await route.abort();
	});

	return {
		setSession: (authenticated: boolean, userId = 7) => {
			isAuthenticated = authenticated;
			sessionUserId = userId;
		},
		setOwnDocument: (document: CanvasDocument | null) => {
			ownDocument = document;
		},
		getSharedResolveCount: () => sharedResolveCount,
		getCloudWrites: () => cloudWrites,
		blockNextSession: () => {
			const { gate, ...controls } = createRequestGate();
			nextSessionGate = gate;
			return controls;
		},
		blockNextSave: () => {
			const { gate, ...controls } = createRequestGate();
			nextSaveGate = gate;
			return controls;
		},
		blockOwnLoads: () => {
			const { gate, ...controls } = createRequestGate();
			ownLoadGate = gate;
			return {
				requested: controls.requested,
				release: () => {
					if (ownLoadGate === gate) ownLoadGate = null;
					controls.release();
				},
			};
		},
	};
}
