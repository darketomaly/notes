import { expect, test, type BrowserContext } from "@playwright/test";
import {
	createCanvasDocumentSnapshot,
	type CanvasDocumentV1,
} from "../src/scripts/canvas/document";

const NOTES_ORIGIN = "https://notes.e2e.test";
const HOST_ORIGIN = "https://host.e2e.test";
const SHARED_BOARD_ID = "shared-company";
const SHARED_TITLE = "Company";
const SYNC_NAMESPACE = "notes-canvas-url-sync.v1";
const OWN_HOME_ID = "own-home";
const SHARED_QUERY = new URLSearchParams({
	board: SHARED_BOARD_ID,
	title: "Company",
}).toString();

function createOwnDocument(): CanvasDocumentV1 {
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

async function mockNotesEnvironment(
	context: BrowserContext,
	{
		authenticated = false,
		ownDocument = null,
	}: { authenticated?: boolean; ownDocument?: CanvasDocumentV1 | null } = {},
) {
	let nextSessionGate: { started: () => void; wait: Promise<void> } | null = null;
	let sharedResolveCount = 0;
	if (!authenticated && ownDocument) {
		await context.addInitScript(({ origin, document }) => {
			if (location.origin === origin) {
				localStorage.setItem("notes.canvas.document.guest", JSON.stringify(document));
			}
		}, { origin: NOTES_ORIGIN, document: ownDocument });
	}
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
			await route.fulfill({
				contentType: "text/html",
				body: `<!doctype html>
					<title>Notes | Company</title>
					<iframe src="${NOTES_ORIGIN}/?${url.searchParams}"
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
				await route.fulfill({ json: { authenticated, user: authenticated ? { id: 7 } : null } });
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
						boardTitle: SHARED_TITLE,
					},
				});
				return;
			}
			if (url.pathname === "/v1/notes/document") {
				expect(route.request().method()).toBe("GET");
				expect(authenticated).toBe(true);
				if (url.searchParams.get("ownerUserId") === "42") {
					await route.fulfill({
						status: 403,
						json: { error: "forbidden", message: "No access." },
					});
					return;
				}
				expect(url.searchParams.has("ownerUserId")).toBe(false);
				expect(url.searchParams.has("boardId")).toBe(false);
				await route.fulfill({
					json: { workspaceId: "default", version: 1, document: ownDocument },
				});
				return;
			}
			if (url.pathname === "/v1/notes/share/grants") {
				await route.fulfill({
					json: {
						workspaceId: "default",
						ownerUserId: 7,
						boardId: url.searchParams.get("boardId"),
						grants: [],
					},
				});
				return;
			}
			throw new Error(`Unexpected API request: ${url}`);
		}
		await route.abort();
	});

	return {
		getSharedResolveCount: () => sharedResolveCount,
		blockNextSession: () => {
			let started = () => {};
			let release = () => {};
			const requested = new Promise<void>((resolve) => { started = resolve; });
			const wait = new Promise<void>((resolve) => { release = resolve; });
			nextSessionGate = { started, wait };
			return { requested, release };
		},
	};
}

for (const embedded of [false, true]) {
	for (const authenticated of [false, true]) {
		for (const hasOwnDocument of [false, true]) {
			const mode = `${embedded ? "embedded" : "standalone"} ${authenticated ? "authenticated" : "guest"}`;
			test(`${mode} stays on ${hasOwnDocument ? "existing" : "empty"} Home after leaving a denied board`, async ({ page, context }) => {
				const environment = await mockNotesEnvironment(context, {
					authenticated,
					ownDocument: hasOwnDocument ? createOwnDocument() : null,
				});
				const errors: string[] = [];
				const documents: string[] = [];
				page.on("pageerror", (error) => errors.push(error.message));
				page.on("request", (request) => {
					if (request.isNavigationRequest() && request.url().startsWith(NOTES_ORIGIN)) {
						documents.push(request.url());
					}
				});
				const sharedUrl = embedded
					? `${HOST_ORIGIN}/tools/note?${SHARED_QUERY}`
					: `${NOTES_ORIGIN}/?${SHARED_QUERY}`;
				await page.goto(sharedUrl);

				const canvas = embedded ? page.frameLocator("iframe") : page;
				await expect(canvas.locator("#canvas-no-access-title")).toHaveText('No access to "Company"');
				await expect(page).toHaveURL(sharedUrl);
				await expect(canvas.locator("#canvas-no-access-state")).toBeVisible();
				await canvas.getByRole("button", { name: "Go to Home" }).click();

				await expect(page).not.toHaveURL(new RegExp(`board=${SHARED_BOARD_ID}`));
				await expect(canvas.locator("#board-breadcrumbs")).toHaveText("Home");
				await expect(canvas.locator("#canvas-no-access-state")).toBeHidden();
				await expect(page).toHaveTitle("Notes | Home");
				expect(new URL(page.url()).searchParams.get("title")).toBe("Notes | Home");
				if (hasOwnDocument) {
					await expect(canvas.locator("#canvas-items-layer")).toContainText("My private note");
					await expect(page).toHaveURL(new RegExp(`board=${OWN_HOME_ID}`));
				}
				// Cross the real periodic auth refresh that used to restore the denied board.
				await page.waitForTimeout(6_000);
				await expect(canvas.locator("#canvas-no-access-state")).toBeHidden();
				await expect(canvas.locator("#board-breadcrumbs")).toHaveText("Home");
				expect(environment.getSharedResolveCount()).toBe(1);
				expect(documents).toHaveLength(1);
				expect(errors).toEqual([]);
			});
		}
	}
}

test("Go to Home preserves forced hydration while an auth refresh is in flight", async ({ page, context }) => {
	const environment = await mockNotesEnvironment(context);
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	await expect(page.locator("#canvas-no-access-state")).toBeVisible();

	const gate = environment.blockNextSession();
	await page.evaluate(() => window.dispatchEvent(new Event("focus")));
	await gate.requested;
	try {
		await page.getByRole("button", { name: "Go to Home" }).click();
	} finally {
		gate.release();
	}

	await expect(page.locator("#canvas-no-access-state")).toBeHidden();
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect(page).not.toHaveURL(new RegExp(`board=${SHARED_BOARD_ID}`));
});

test("leaving a denied board does not blacklist later explicit navigation to it", async ({ page, context }) => {
	const environment = await mockNotesEnvironment(context);
	await page.goto(`${HOST_ORIGIN}/tools/note?${SHARED_QUERY}`);
	const canvas = page.frameLocator("iframe");
	await expect(canvas.locator("#canvas-no-access-state")).toBeVisible();
	await canvas.getByRole("button", { name: "Go to Home" }).click();
	await expect(canvas.locator("#board-breadcrumbs")).toHaveText("Home");

	await page.evaluate(({ namespace, boardId, origin }) => {
		const url = new URL(location.href);
		url.searchParams.set("board", boardId);
		url.searchParams.set("title", "Company");
		history.replaceState(null, "", url);
		document.querySelector("iframe")?.contentWindow?.postMessage({
			namespace, kind: "set-board", boardId,
		}, origin);
	}, { namespace: SYNC_NAMESPACE, boardId: SHARED_BOARD_ID, origin: NOTES_ORIGIN });
	await expect(canvas.locator("#canvas-no-access-title")).toHaveText('No access to "Company"');
	await expect(canvas.locator("#canvas-no-access-state")).toBeVisible();
	await expect(page).toHaveURL(new RegExp(`board=${SHARED_BOARD_ID}`));
	expect(environment.getSharedResolveCount()).toBe(2);
});
