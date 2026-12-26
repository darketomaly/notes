import { expect, test, type BrowserContext, type FrameLocator, type Page } from "@playwright/test";
import { createCanvasDocumentSnapshot, parseCanvasDocumentValue } from "../src/scripts/canvas/document";
import type { AccessibleBoard } from "../src/scripts/canvas/boards/contracts";
import { selectCanvasTheme } from "./fixtures/canvas-theme";
import {
	createOwnDocument, HOST_ORIGIN, mockNotesEnvironment, NOTES_ORIGIN, OWN_HOME_ID,
	SHARED_BOARD_ID, SHARED_QUERY, SYNC_NAMESPACE,
} from "./fixtures/notes-environment";

type WireBoard = Omit<AccessibleBoard, "ownerUserId"> & { ownerUserId: number };
const own: WireBoard = { ownerUserId: 7, workspaceId: "default", boardId: OWN_HOME_ID, boardTitle: "Home", effectiveRole: "owner" };
const child: WireBoard = { ...own, boardId: "own-child", boardTitle: "Child" };
const company: WireBoard = { ...own, ownerUserId: 42, boardId: SHARED_BOARD_ID, boardTitle: "Company", effectiveRole: "viewer" };
const reply = (boards: WireBoard[], nextCursor: string | null = null) => ({
	json: { contractVersion: "notes-accessible-boards.v1", boards, nextCursor },
});
const homeDocument = () => {
	const document = createOwnDocument();
	document.boardPathIds = [OWN_HOME_ID];
	return document;
};
const row = (app: Page | FrameLocator, owner: number, id: string) =>
	app.locator(`#share-board-picker button[data-owner-user-id="${owner}"][data-board-id="${id}"]`);

async function directory(context: BrowserContext, respond: (url: URL, index: number) =>
	{ json: unknown; status?: number } | Promise<{ json: unknown; status?: number }> = () => reply([own, child, company])) {
	const requests: URL[] = [];
	await context.route("**/v1/notes/boards**", async route => {
		const url = new URL(route.request().url());
		requests.push(url);
		await route.fulfill(await respond(url, requests.length - 1));
	});
	return requests;
}

function projection(title = "Company", htmlContent = "Shared company note") {
	return createCanvasDocumentSnapshot({
		rootBoard: { id: SHARED_BOARD_ID, title, connections: [], items: [
			{ id: "shared-note", type: "note", x: 200, y: 200, htmlContent, typingBold: false },
		] },
		boardPathIds: [SHARED_BOARD_ID],
	});
}

function sharedEnvelope(role: "viewer" | "editor", document = projection()) {
	return {
		workspaceId: "default", version: 1, scopeRootBoardId: SHARED_BOARD_ID, document,
		access: {
			workspaceId: "default", isWorkspaceOwner: false, effectiveRole: role,
			canRead: true, canEdit: role === "editor",
			effectiveScopes: [{ workspaceId: "default", scopeRootBoardId: SHARED_BOARD_ID, includesDescendants: true }],
		},
	};
}

for (const theme of ["blue", "pink", "red"]) {
	for (const width of [1280, 320]) {
		test(`Boards rows match collaboration menu surfaces in ${theme} at ${width}px`, async ({ context, page }) => {
			await page.setViewportSize({ width, height: 720 });
			const environment = await mockNotesEnvironment(context, { ownDocument: homeDocument() });
			const requests = await directory(context);
			await page.goto(NOTES_ORIGIN);
			await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
			if (theme !== "blue") await selectCanvasTheme(page.locator("#canvas"), theme);
			await expect(page.locator("#canvas")).toHaveAttribute("data-canvas-theme", theme);
			const appearance = (selector: string) => page.locator(selector).evaluate(async element => {
				await Promise.all(element.getAnimations().map(animation => animation.finished));
				const style = getComputedStyle(element);
				return {
					background: style.backgroundColor, border: style.borderColor,
					radius: style.borderRadius, shadow: style.boxShadow, color: style.color,
				};
			});
			await page.locator("#board-picker-button").click();
			await expect(row(page, 42, SHARED_BOARD_ID)).toBeVisible();
			const selector = `#share-board-picker button[data-board-id="${OWN_HOME_ID}"]`;
			const normal = await appearance(selector);
			expect(normal.background).toBe("rgba(255, 255, 255, 0.03)");
			const panel = await appearance("#share-board-picker");
			const target = row(page, 7, OWN_HOME_ID);
			const targetHeight = await target.evaluate(element => element.getBoundingClientRect().height);
			const targetFontSize = await target.evaluate(element => getComputedStyle(element).fontSize);
			if (width === 320) expect((await target.boundingBox())?.height).toBeGreaterThanOrEqual(44);
			await target.hover();
			const hover = await appearance(selector);
			expect(hover.background).toBe("rgba(255, 255, 255, 0.08)");
			await page.mouse.move(0, 0);
			await page.getByLabel("Search board titles").focus();
			await page.keyboard.press("Tab");
			await expect(target).toBeFocused();
			const focus = await appearance(selector);
			await page.locator("[data-board-picker-close]").click();
			await page.locator("#share-invite-button").click();
			await expect(page.locator("#share-invite-popover")).toBeVisible();
			expect(await appearance("#share-invite-popover")).toEqual(panel);
			expect(await appearance("#share-invite-cancel-action")).toEqual(normal);
			expect(await page.locator("#share-invite-cancel-action").evaluate(element =>
				element.getBoundingClientRect().height)).toBe(targetHeight);
			expect(await page.locator("#share-invite-cancel-action").evaluate(element =>
				getComputedStyle(element).fontSize)).toBe(targetFontSize);
			await page.locator("#share-invite-cancel-action").hover();
			expect(await appearance("#share-invite-cancel-action")).toEqual(hover);
			await page.mouse.move(0, 0);
			await page.locator("#share-link-button").focus();
			await page.keyboard.press("Tab");
			await expect(page.locator("#share-invite-cancel-action")).toBeFocused();
			expect(await appearance("#share-invite-cancel-action")).toEqual(focus);
			expect(requests).toHaveLength(1);
			expect(environment.getCloudWrites()).toHaveLength(0);
		});
	}
}

for (const viewport of [{ width: 1280, height: 720 }, { width: 320, height: 480 }]) {
	test(`shared action buttons match across Boards, Invite and Zoom at ${viewport.width}px`, async ({ context, page }) => {
		await page.setViewportSize(viewport);
		const environment = await mockNotesEnvironment(context, { ownDocument: homeDocument() });
		await directory(context);
		await page.goto(NOTES_ORIGIN);
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
		const appearance = (selector: string) => page.locator(selector).evaluate(async button => {
			await Promise.all(button.getAnimations().map(animation => animation.finished));
			const styles = getComputedStyle(button);
			return {
				height: button.getBoundingClientRect().height,
				styles: [styles.padding, styles.borderWidth, styles.borderColor, styles.borderRadius,
					styles.backgroundColor, styles.color, styles.fontFamily, styles.fontSize,
					styles.fontWeight, styles.lineHeight, styles.letterSpacing, styles.boxShadow, styles.outline],
			};
		});
		await page.locator("#board-picker-button").click();
		await expect(page.locator("#share-board-picker")).toBeVisible();
		const close = page.locator("[data-board-picker-close]");
		const normal = await appearance("[data-board-picker-close]");
		await close.hover();
		const hovered = await appearance("[data-board-picker-close]");
		await page.mouse.move(0, 0);
		await page.getByLabel("Search board titles").focus();
		await page.keyboard.press("Shift+Tab");
		await expect(close).toBeFocused();
		const focused = await appearance("[data-board-picker-close]");
		await close.press("Enter");
		await expect(page.locator("#share-board-picker")).toBeHidden();
		await expect(page.locator("#board-picker-button")).toBeFocused();
		await page.locator("#share-invite-button").click();
		await expect(page.locator("#share-invite-popover")).toBeVisible();
		await page.locator("#share-invite-popover").evaluate(async popup => {
			await Promise.all(popup.getAnimations().map(animation => animation.finished));
		});
		const cancel = page.locator("#share-invite-cancel-action");
		const inviteNormal = await appearance("#share-invite-cancel-action");
		expect(normal.styles).toEqual(inviteNormal.styles);
		expect(normal.height).toBeCloseTo(inviteNormal.height, 1);
		if (viewport.width === 320) expect(normal.height).toBeGreaterThanOrEqual(44);
		const [cancelBackground, primaryBackground] = await Promise.all(
			["#share-invite-cancel-action", "#share-invite-submit-action"].map(selector =>
				page.locator(selector).evaluate(button => getComputedStyle(button).backgroundColor)));
		expect(primaryBackground).not.toBe(cancelBackground);
		await cancel.hover();
		expect((await appearance("#share-invite-cancel-action")).styles).toEqual(hovered.styles);
		await page.mouse.move(0, 0);
		await page.locator("#share-link-button").focus();
		await page.keyboard.press("Tab");
		await expect(cancel).toBeFocused();
		expect((await appearance("#share-invite-cancel-action")).styles).toEqual(focused.styles);
		await cancel.press("Enter");
		await expect(page.locator("#share-invite-popover")).toBeHidden();
		await page.locator("#canvas").hover({ position: { x: 80, y: viewport.height / 2 } });
		await page.keyboard.down("Control");
		try {
			await page.mouse.wheel(0, -120);
		} finally {
			await page.keyboard.up("Control");
		}
		await expect(page.locator("#zoom-indicator")).not.toHaveText("100%");
		await page.locator("#zoom-indicator").click();
		await expect(page.locator("#zoom-menu")).toBeVisible();
		const zoomMenu = page.locator("#zoom-menu");
		await expect(zoomMenu).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
		await expect(zoomMenu).toHaveCSS("border-width", "0px");
		await expect(zoomMenu).toHaveCSS("padding", "0px");
		await expect(zoomMenu).toHaveCSS("box-shadow", "none");
		const zoomBounds = await zoomMenu.evaluate(menu => {
			const action = menu.querySelector("#zoom-reset-action");
			const center = menu.querySelector("#zoom-center-action");
			if (!action || !center) throw new Error("Missing zoom actions.");
			const bounds = (element: Element) => {
				const { x, y, width, height } = element.getBoundingClientRect();
				return { x, y, width, height };
			};
			return { menu: bounds(menu), action: bounds(action), center: bounds(center) };
		});
		expect(zoomBounds.action.x).toBe(zoomBounds.menu.x);
		expect(zoomBounds.action.y).toBe(zoomBounds.menu.y);
		expect(zoomBounds.action.width).toBe(zoomBounds.menu.width);
		expect(zoomBounds.center.x).toBe(zoomBounds.menu.x);
		expect(zoomBounds.center.width).toBe(zoomBounds.menu.width);
		expect(zoomBounds.center.y).toBeGreaterThan(zoomBounds.action.y + zoomBounds.action.height);
		expect(zoomBounds.menu.height).toBeCloseTo(
			zoomBounds.center.y + zoomBounds.center.height - zoomBounds.menu.y, 3,
		);
		const reset = page.locator("#zoom-reset-action");
		const resetNormal = await appearance("#zoom-reset-action");
		expect(resetNormal.styles).toEqual(inviteNormal.styles);
		expect(resetNormal.height).toBeCloseTo(inviteNormal.height, 1);
		const centerNormal = await appearance("#zoom-center-action");
		expect(centerNormal.styles).toEqual(inviteNormal.styles);
		expect(centerNormal.height).toBeCloseTo(inviteNormal.height, 1);
		await reset.hover();
		expect((await appearance("#zoom-reset-action")).styles).toEqual(hovered.styles);
		await page.mouse.move(0, 0);
		await page.locator("#zoom-indicator").focus();
		await page.keyboard.press("Tab");
		await expect(reset).toBeFocused();
		expect((await appearance("#zoom-reset-action")).styles).toEqual(focused.styles);
		await reset.press("Enter");
		await expect(page.locator("#zoom-menu")).toBeHidden();
		await expect(page.locator("#zoom-indicator")).toHaveText("100%");
		await expect.poll(() => page.locator("#canvas-items-layer").evaluate(element =>
			new DOMMatrixReadOnly(getComputedStyle(element).transform).a)).toBe(1);
		expect(environment.getCloudWrites()).toHaveLength(0);
	});
}

test("authenticated denied screens can discover boards, retry errors and leave an empty list without a shared link", async ({ context, page }) => {
	const environment = await mockNotesEnvironment(context, { ownDocument: homeDocument() });
	const requests = await directory(context, (url, index) => index === 0 ? { json: {} } :
		reply(url.searchParams.get("query") === "home" ? [own] : []));
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	await expect(page.locator("#canvas-no-access-title")).toHaveText('No access to "Company"');
	await expect(page.locator("#board-picker-button")).toBeEnabled();
	await expect(page.locator("#share-link-button")).toBeHidden();
	expect(requests).toHaveLength(0);
	await page.getByRole("button", { name: "Boards", exact: true }).click();
	await expect(page.locator("[data-board-picker-status]")).toHaveText("Could not load boards. Please retry.");
	await page.getByRole("button", { name: "Retry", exact: true }).click();
	await expect(page.locator("[data-board-picker-status]")).toHaveText("No accessible boards yet.");
	await page.getByLabel("Search board titles").fill("home");
	await row(page, 7, OWN_HOME_ID).click();
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect(page.locator("#canvas-no-access-state")).toBeHidden();
	await expect(page.locator("#canvas-items-layer")).toContainText("My private note");
	expect(environment.getCloudWrites()).toHaveLength(0);
});

for (const viewport of [{ width: 1280, height: 720 }, { width: 320, height: 480 }]) {
	test(`title-only boards group by owner without result counts at ${viewport.width}px`, async ({ context, page }) => {
		await page.setViewportSize(viewport);
		const environment = await mockNotesEnvironment(context, { ownDocument: homeDocument() });
		const team: WireBoard = {
			...company, ownerLogin: "Octocat", boardId: "team", boardTitle: "Team child", effectiveRole: "editor",
			ancestors: [{ boardId: company.boardId, boardTitle: company.boardTitle, effectiveRole: "viewer" }],
		};
		const design: WireBoard = { ...company, ownerUserId: 99, workspaceId: "design", boardId: "design", boardTitle: "Design", effectiveRole: "editor" };
		let ownerLogin = "Octocat";
		const requests = await directory(context, url => {
			const query = url.searchParams.get("query");
			if (query) return reply(query === "Team" ? [{ ...team, ownerLogin }] : []);
			if (url.searchParams.has("cursor")) {
				ownerLogin = "Octo-renamed";
				return reply([{ ...company, ownerLogin, workspaceId: "work", boardId: "extra", boardTitle: "Extra" }]);
			}
			return reply([{ ...company, ownerLogin }, child, { ...design, ownerLogin: null }, own, { ...team, ownerLogin }], "next");
		});
		await page.goto(NOTES_ORIGIN);
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
		await page.locator("#board-picker-button").click();
		const headings = page.locator("[data-board-picker-list] > h3");
		await expect(headings).toHaveText(["Your boards", "Octocat's boards", "GitHub user 99's boards"]);
		await expect(page.locator("[data-board-picker-status]")).toHaveText("");
		await expect(page.locator("[data-board-picker-status]")).toBeHidden();
		await expect(page.locator(".board-picker-detail")).toHaveCount(0);
		await expect(row(page, 42, company.boardId)).toHaveText("Company");
		await expect(row(page, 42, "team")).toHaveText("Team child");
		await expect(row(page, 99, "design")).toHaveText("Design");
		await expect(row(page, 99, "design")).toHaveAttribute("aria-label", "Design, Editor - GitHub user 99 - design, level 1");
		await expect(row(page, 42, "team")).toHaveAttribute("data-board-depth", "1");
		await expect(row(page, 42, "team")).toHaveAttribute("aria-label", "Team child, Editor - Octocat, level 2");
		expect(requests).toHaveLength(1);
		const companyHeight = await row(page, 42, company.boardId).evaluate(button => button.getBoundingClientRect().height);
		if (viewport.width === 320) expect(companyHeight).toBeGreaterThanOrEqual(44);
		else expect(companyHeight).toBeLessThan(44);
		await page.getByRole("button", { name: "Load more", exact: true }).click();
		await expect(row(page, 42, "extra")).toHaveText("Extra");
		await expect(headings).toHaveText(["Your boards", "Octo-renamed's boards", "GitHub user 99's boards"]);
		await expect(row(page, 42, company.boardId)).toHaveAttribute("aria-label", "Company, Viewer - Octo-renamed, level 1");
		expect(requests).toHaveLength(2);
		await expect(page.locator("[data-board-picker-status]")).toBeHidden();
		await page.getByLabel("Search board titles").fill("Team");
		await expect(headings).toHaveText(["Octo-renamed's boards"]);
		await expect(page.locator("[data-board-picker-list] button")).toHaveText(["Company", "Team child"]);
		await expect(row(page, 42, company.boardId)).toHaveAttribute("data-board-context", "true");
		await expect(row(page, 42, company.boardId)).toHaveAttribute("aria-label", "Company, Viewer - Octo-renamed, level 1");
		await expect(page.locator("[data-board-picker-status]")).toBeHidden();
		await page.getByLabel("Search board titles").fill("Missing");
		await expect(page.locator("[data-board-picker-status]")).toHaveText("No boards match this search.");
		await expect(page.locator("[data-board-picker-status]")).toBeVisible();
		await page.getByLabel("Search board titles").fill("");
		await row(page, 7, child.boardId).click();
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home/Child");
		expect(environment.getCloudWrites()).toHaveLength(0);
	});
}

test("malformed owner metadata fails explicitly and retries without separate profile requests", async ({ context, page }) => {
	const environment = await mockNotesEnvironment(context, { ownDocument: homeDocument() });
	const requests = await directory(context, (_url, index) => index === 0 ?
		reply([{ ...company, ownerLogin: "@invalid" }]) : reply([{ ...company, ownerLogin: "Octocat" }]));
	const unexpected: string[] = [];
	page.on("request", request => {
		const url = new URL(request.url());
		if (url.hostname === "api.github.com" || /\/v1\/.*(?:profile|user-suggestions)/.test(url.pathname)) unexpected.push(url.href);
	});
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await page.locator("#board-picker-button").click();
	await expect(page.locator("[data-board-picker-status]")).toHaveText("Could not load boards. Please retry.");
	await expect(row(page, 42, company.boardId)).toHaveCount(0);
	await page.getByRole("button", { name: "Retry", exact: true }).click();
	await expect(page.locator("[data-board-picker-list] > h3")).toHaveText(["Your boards", "Octocat's boards"]);
	await expect(row(page, 42, company.boardId)).toHaveAttribute("data-owner-user-id", "42");
	expect(requests).toHaveLength(2);
	expect(unexpected).toEqual([]);
	expect(environment.getCloudWrites()).toHaveLength(0);
});

test("maximum-length owner usernames wrap inside the compact directory", async ({ context, page }) => {
	await page.setViewportSize({ width: 320, height: 480 });
	const environment = await mockNotesEnvironment(context, { ownDocument: homeDocument() });
	const login = "W".repeat(39);
	const requests = await directory(context, () => reply([{ ...company, ownerLogin: login }]));
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await page.locator("#board-picker-button").click();
	const heading = page.locator("[data-board-picker-list] > h3").filter({ hasText: `${login}'s boards` });
	await expect(heading).toBeVisible();
	const bounds = await heading.evaluate(element => {
		const range = document.createRange();
		range.selectNodeContents(element);
		const rect = element.getBoundingClientRect();
		return { left: rect.left, right: rect.right, fragments: Array.from(range.getClientRects(), line => ({ left: line.left, right: line.right })) };
	});
	expect(bounds.fragments.length).toBeGreaterThan(1);
	for (const line of bounds.fragments) {
		expect(line.left).toBeGreaterThanOrEqual(bounds.left - 1);
		expect(line.right).toBeLessThanOrEqual(bounds.right + 1);
	}
	expect(requests).toHaveLength(1);
	expect(environment.getCloudWrites()).toHaveLength(0);
});

test("search, pagination, keyboard dismissal and compact scrolling stay native and bounded", async ({ context, page }) => {
	await page.setViewportSize({ width: 320, height: 480 });
	const environment = await mockNotesEnvironment(context, { ownDocument: homeDocument() });
	let failedMore = false;
	const design: WireBoard = { ...company, ownerUserId: 99, boardId: "design", boardTitle: "Design" };
	const requests = await directory(context, url => {
		if (url.searchParams.get("query")) return reply(url.searchParams.get("query") === "Design" ? [design] : []);
		if (url.searchParams.has("cursor")) {
			if (!failedMore) { failedMore = true; return { json: {} }; }
			return reply([design]);
		}
		return reply([company, ...Array.from({ length: 45 }, (_, index) => ({
			...company, boardId: `board-${index}`, boardTitle: `Board ${index}`,
		}))], "next");
	});
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	const nodes = await page.locator("#canvas-items-layer > .item").elementHandles();
	const camera = await page.locator("#canvas-items-layer").getAttribute("style");
	const button = page.getByRole("button", { name: "Boards", exact: true });
	await button.hover();
	await expect(page.getByRole("tooltip")).toHaveText("Boards");
	await button.click();
	await expect(page.getByLabel("Search board titles")).toBeFocused();
	await expect(row(page, 42, SHARED_BOARD_ID)).toBeVisible();
	const bounds = await page.locator("#share-board-picker").boundingBox();
	expect(bounds).not.toBeNull();
	if (!bounds) throw new Error("Missing picker bounds.");
	expect(bounds.x).toBeGreaterThanOrEqual(8);
	expect(bounds.y).toBeGreaterThanOrEqual(8);
	expect(bounds.x + bounds.width).toBeLessThanOrEqual(312);
	expect(bounds.y + bounds.height).toBeLessThanOrEqual(472);
	expect(await button.boundingBox()).toMatchObject({ width: 44, height: 44 });
	expect(await row(page, 42, SHARED_BOARD_ID).evaluate(element => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
	await page.getByRole("button", { name: "Load more", exact: true }).click();
	await expect(page.getByRole("button", { name: "Retry", exact: true })).toBeVisible();
	await page.getByRole("button", { name: "Retry", exact: true }).click();
	await expect(row(page, 99, "design")).toBeVisible();
	await expect(page.getByRole("button", { name: "Load more", exact: true })).toBeHidden();
	const search = page.getByLabel("Search board titles");
	await search.fill("D");
	await search.fill("Des");
	await search.fill("Design");
	await expect(page.locator("[data-board-picker-list] button")).toHaveCount(1);
	await expect(row(page, 99, "design")).toBeVisible();
	expect(requests.filter(url => url.searchParams.has("query")).map(url => url.searchParams.get("query"))).toEqual(["Design"]);
	expect(requests.filter(url => url.searchParams.has("cursor")).map(url => url.searchParams.get("cursor"))).toEqual(["next", "next"]);
	await search.press("Escape");
	await expect(page.locator("#share-board-picker")).toBeHidden();
	await expect(button).toBeFocused();
	for (const node of nodes) expect(await node.evaluate(element => element.isConnected)).toBe(true);
	expect(await page.locator("#canvas-items-layer").getAttribute("style")).toBe(camera);
	expect(environment.getCloudWrites()).toHaveLength(0);
});

for (const shared of [false, true]) {
test(`new and renamed ${shared ? "shared" : "own"} live groups remain reachable before their save is acknowledged`, async ({ context, page }) => {
	const environment = await mockNotesEnvironment(context, { ownDocument: homeDocument(), sharedRole: "editor" });
	await directory(context, () => reply(shared ? [{ ...company, effectiveRole: "editor" }] : [own, child]));
	let loads = 0;
	page.on("request", request => { if (request.method() === "GET" && new URL(request.url()).pathname === "/v1/notes/document") loads += 1; });
	await page.goto(shared ? `${NOTES_ORIGIN}/?${SHARED_QUERY}` : NOTES_ORIGIN);
	const rootTitle = shared ? "Company" : "Home";
	await expect(page.locator("#board-breadcrumbs")).toHaveText(rootTitle);
	const gate = environment.blockNextSave();
	try {
		await page.locator("#canvas").click({ button: "right", position: { x: 850, y: 450 } });
		await page.locator("#create-group-action").click();
		const editor = page.locator(".group-item.is-editing input");
		await expect(editor).toBeFocused();
		await editor.fill("Unsaved team");
		await page.getByRole("button", { name: "Boards", exact: true }).click();
		await gate.requested;
		await page.locator("#share-board-picker button").filter({ has: page.locator(".board-picker-name", { hasText: "Unsaved team" }) }).click();
		await expect(page.locator("#board-breadcrumbs")).toHaveText(`${rootTitle}/Unsaved team`);
		await page.getByRole("button", { name: "Boards", exact: true }).click();
		await row(page, shared ? 42 : 7, shared ? SHARED_BOARD_ID : OWN_HOME_ID).click();
		await expect(page.locator("#board-breadcrumbs")).toHaveText(rootTitle);
		await expect(page.locator(".group-item")).toHaveCount(shared ? 1 : 2);
		await expect(page.locator('[data-canvas-action="undo"]')).toBeEnabled();
		expect(loads).toBe(1);
		expect(environment.getCloudWrites()).toHaveLength(1);
	} finally { gate.release(); }
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
});
}

for (const viewport of [{ width: 320, height: 480 }, { width: 1280, height: 900 }]) {
test(`board hierarchy retains readable context, sibling order and transparent scrollbars at ${viewport.width}px`, async ({ context, page }) => {
	await page.setViewportSize(viewport);
	const environment = await mockNotesEnvironment(context, { ownDocument: homeDocument() });
	const grand: WireBoard = { ...company, boardId: "grand", boardTitle: "Z Grandparent", ancestors: [] };
	const parent: WireBoard = { ...company, boardId: "parent", boardTitle: "B Parent", ancestors: [grand] };
	const leaf: WireBoard = {
		...company, boardId: "leaf", boardTitle: "A Needle child", effectiveRole: "editor", ancestors: [grand, parent],
	};
	const sibling: WireBoard = { ...company, boardId: "sibling", boardTitle: "A Sibling", ancestors: [grand] };
	const detached: WireBoard = { ...company, boardId: "detached", boardTitle: "A Detached", ancestors: [] };
	await directory(context, url => url.searchParams.has("query") ? reply([leaf]) :
		url.searchParams.has("cursor") ? reply([parent, sibling, grand]) : reply([leaf, detached], "more"));
	let documentLoads = 0;
	page.on("request", request => {
		if (request.method() === "GET" && new URL(request.url()).pathname === "/v1/notes/document") documentLoads += 1;
	});
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	const camera = await page.locator("#canvas-items-layer").getAttribute("style");
	await page.getByRole("button", { name: "Boards", exact: true }).click();
	const sharedRows = page.locator('[data-board-picker-list] button[data-owner-user-id="42"]');
	await expect(sharedRows.locator(".board-picker-name")).toHaveText(["A Detached", "Z Grandparent", "B Parent", "A Needle child"]);
	await expect(row(page, 42, "grand")).toHaveAttribute("data-board-context", "true");
	await expect(row(page, 42, "parent")).toHaveAttribute("aria-label", "B Parent, Viewer - GitHub user 42, level 2");
	await expect(row(page, 42, "leaf")).toHaveAttribute("aria-label", "A Needle child, Editor - GitHub user 42, level 3");
	await page.getByRole("button", { name: "Load more", exact: true }).click();
	await expect(sharedRows.locator(".board-picker-name")).toHaveText(["A Detached", "Z Grandparent", "A Sibling", "B Parent", "A Needle child"]);
	await expect(row(page, 42, "grand")).not.toHaveAttribute("data-board-context");
	await page.getByLabel("Search board titles").fill("Needle");
	await expect(sharedRows.locator(".board-picker-name")).toHaveText(["Z Grandparent", "B Parent", "A Needle child"]);
	await expect(page.locator("[data-board-picker-status]")).toBeHidden();
	const geometry = await sharedRows.evaluateAll(elements => elements.map(element => ({
		x: element.getBoundingClientRect().x, height: element.getBoundingClientRect().height,
		depth: element.getAttribute("data-board-depth"),
	})));
	expect(geometry.map(row => row.depth)).toEqual(["0", "1", "2"]);
	expect(geometry[1].x - geometry[0].x).toBeCloseTo(14, 0);
	expect(geometry[2].x - geometry[1].x).toBeCloseTo(14, 0);
	for (const row of geometry) {
		if (viewport.width === 320) expect(row.height).toBeGreaterThanOrEqual(44);
		else expect(row.height).toBeLessThan(44);
	}
	const scrollbar = await page.locator("#share-board-picker").evaluate(element => ({
		colors: getComputedStyle(element).scrollbarColor,
		track: getComputedStyle(element, "::-webkit-scrollbar-track").backgroundColor,
		corner: getComputedStyle(element, "::-webkit-scrollbar-corner").backgroundColor,
	}));
	expect(scrollbar.colors).toMatch(/(?:transparent|rgba\(0, 0, 0, 0\))$/);
	expect(scrollbar.track).toBe("rgba(0, 0, 0, 0)");
	expect(scrollbar.corner).toBe("rgba(0, 0, 0, 0)");
	expect(documentLoads).toBe(1);
	expect(environment.getCloudWrites()).toHaveLength(0);
	expect(await page.locator("#canvas-items-layer").getAttribute("style")).toBe(camera);
});
}

test("cross-document navigation drains held and newer saves in the original owner scope", async ({ context, page }) => {
	const environment = await mockNotesEnvironment(context, { ownDocument: homeDocument(), sharedRole: "editor" });
	await directory(context, () => reply([own, child, { ...company, effectiveRole: "editor" }]));
	await page.clock.install();
	let sharedLoads = 0;
	page.on("request", request => { const url = new URL(request.url()); if (request.method() === "GET" &&
		url.pathname === "/v1/notes/document" && url.searchParams.get("ownerUserId") === "42") sharedLoads += 1; });
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator(".note")).toHaveCount(1);
	const first = environment.blockNextSave();
	let releaseSecond = () => {};
	try {
		await page.locator(".note").dblclick();
		await page.locator(".note-editor").fill("First edit");
		await page.clock.runFor(450);
		await first.requested;
		await page.locator(".note-editor").fill("Newest edit");
		await page.getByRole("button", { name: "Boards", exact: true }).click();
		await row(page, 42, SHARED_BOARD_ID).click();
		await expect(page.locator("[data-board-picker-status]")).toHaveText("Opening Company...");
		expect(sharedLoads).toBe(0);
		await expect(page).toHaveURL(new RegExp(`board=${OWN_HOME_ID}`));
		const second = environment.blockNextSave();
		releaseSecond = second.release;
		first.release();
		await second.requested;
		expect(sharedLoads).toBe(0);
		await expect(page.locator(".canvas-save-status-label")).toHaveText("Saving... | Do not close");
		second.release();
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Company");
		await expect(page.locator("#canvas-items-layer")).toContainText("Shared company note");
		await expect(page.locator('[data-canvas-action="add"]')).toBeEnabled();
		await expect(page.locator('[data-canvas-action="undo"]')).toBeDisabled();
		expect(sharedLoads).toBe(1);
		expect(environment.getCloudWrites().map(write => write.ownerUserId)).toEqual([undefined, undefined]);
		expect(environment.getCloudWrites().at(-1)?.document.rootBoard.items[0]).toMatchObject({ htmlContent: "Newest edit" });
		await page.locator(".note").dblclick();
		await expect(page.locator(".note-editor")).toBeFocused();
		await page.locator(".note-editor").fill("Edit in the new shared scope");
		await page.locator(".note-editor").press("Tab");
		await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
		expect(environment.getCloudWrites().at(-1)?.ownerUserId).toBe(42);
	} finally { first.release(); releaseSecond(); }
});

test("failed outgoing saves keep the document, URL, edits and picker intact", async ({ context, page }) => {
	await mockNotesEnvironment(context, { ownDocument: homeDocument(), sharedRole: "viewer" });
	await directory(context);
	let sharedLoads = 0;
	await context.route("**/v1/notes/document**", async route => {
		if (route.request().method() === "PUT") {
			await route.fulfill({ status: 400, json: { error: "invalid_document", message: "Rejected test save." } });
			return;
		}
		if (new URL(route.request().url()).searchParams.has("ownerUserId")) sharedLoads += 1;
		await route.fallback();
	});
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator(".note")).toHaveCount(1);
	await page.locator(".note").dblclick();
	await page.locator(".note-editor").fill("Keep these unsaved edits");
	await page.getByRole("button", { name: "Boards", exact: true }).click();
	await row(page, 42, SHARED_BOARD_ID).click();
	await expect(page.locator("[data-board-picker-status]")).toHaveAttribute("data-tone", "error");
	await expect(page.locator("#share-board-picker")).toBeVisible();
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect(page.locator(".note-editor")).toHaveText("Keep these unsaved edits");
	await expect(page).toHaveURL(new RegExp(`board=${OWN_HOME_ID}`));
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Save failed");
	expect(sharedLoads).toBe(0);
});

test("full identities disambiguate identical board IDs across owners and workspaces", async ({ context, page }) => {
	const environment = await mockNotesEnvironment(context, { ownDocument: homeDocument(), sharedRole: "viewer" });
	const other = { ...company, ownerUserId: 99 };
	const work = { ...own, workspaceId: "work", boardId: "work-home", boardTitle: "Workspace Home" };
	await directory(context, () => reply([own, company, other, work]));
	const ownerLoads: string[] = [];
	await context.route("**/v1/notes/document**", async route => {
		const url = new URL(route.request().url());
		if (url.searchParams.get("ownerUserId")) ownerLoads.push(url.searchParams.get("ownerUserId") ?? "");
		if (url.searchParams.get("ownerUserId") === "99") {
			expect(url.searchParams.get("boardId")).toBe(SHARED_BOARD_ID);
			await route.fulfill({ json: sharedEnvelope("viewer", projection("Company", "Owner 99 note")) });
		} else if (url.searchParams.get("workspaceId") === "work") {
			expect(url.searchParams.has("ownerUserId")).toBe(false);
			expect(url.searchParams.has("boardId")).toBe(false);
			await route.fulfill({ json: {
				workspaceId: "work", version: 1,
				document: createCanvasDocumentSnapshot({ rootBoard: { id: "work-home", title: "Workspace Home", items: [], connections: [] }, boardPathIds: ["work-home"] }),
			} });
		} else await route.fallback();
	});
	await context.route("**/v1/notes/share/grants**", async route => {
		const url = new URL(route.request().url());
		await route.fulfill({ json: {
			contractVersion: "notes-effective-collaborators.v1", workspaceId: url.searchParams.get("workspaceId") ?? "default",
			ownerUserId: Number(url.searchParams.get("ownerUserId") ?? 7),
			boardId: url.searchParams.get("boardId"), canManageSharing: !url.searchParams.has("ownerUserId"), collaborators: [],
		} });
	});
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await page.getByRole("button", { name: "Boards", exact: true }).click();
	await row(page, 99, SHARED_BOARD_ID).click();
	await expect(page.locator("#canvas-items-layer")).toContainText("Owner 99 note");
	await page.getByRole("button", { name: "Boards", exact: true }).click();
	await row(page, 42, SHARED_BOARD_ID).click();
	await expect(page.locator("#canvas-items-layer")).toContainText("Shared company note");
	await page.getByRole("button", { name: "Boards", exact: true }).click();
	await row(page, 7, "work-home").click();
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Workspace Home");
	expect(ownerLoads).toEqual(["99", "42"]);
	expect(environment.getSharedResolveCount()).toBe(0);
	expect(environment.getCloudWrites()).toHaveLength(0);
	expect(new URL(page.url()).searchParams.has("ownerUserId")).toBe(false);
	expect(new URL(page.url()).searchParams.has("workspaceId")).toBe(false);
});

for (const role of ["viewer", "editor"] as const) {
	test(`a cold inherited ${role} can open a shared child directly without visiting its parent`, async ({ context, page }) => {
		await mockNotesEnvironment(context, { ownDocument: homeDocument() });
		const project = { ...company, boardId: "shared-project", boardTitle: "Project", effectiveRole: role };
		const tasks = { ...project, boardId: "shared-tasks", boardTitle: "Tasks" };
		await directory(context, () => reply([own, { ...company, effectiveRole: role }, project, tasks]));
		let document = createCanvasDocumentSnapshot({
			rootBoard: { id: project.boardId, title: project.boardTitle, connections: [], items: [
				{ id: "project-note", type: "note", x: 200, y: 200, htmlContent: "Inherited project note", typingBold: false },
				{ id: "tasks-group", type: "group", title: tasks.boardTitle, x: 500, y: 200,
					board: { id: tasks.boardId, title: tasks.boardTitle, items: [], connections: [] } },
			] },
			boardPathIds: [project.boardId],
		});
		let version = 1;
		let reads = 0;
		let writes = 0;
		const departmentId = "shared-department";
		const envelope = (boardId = project.boardId) => ({
			workspaceId: "default", ownerUserId: 42, version,
			document: boardId === project.boardId ? document : createCanvasDocumentSnapshot({
				rootBoard: { id: SHARED_BOARD_ID, title: "Company", connections: [], items: [
					{ id: "department-group", type: "group", title: "Department", x: 200, y: 200,
						board: { id: departmentId, title: "Department", connections: [], items: [
							{ id: "project-group", type: "group", title: project.boardTitle, x: 200, y: 200, board: document.rootBoard },
						] } },
				] },
				boardPathIds: [SHARED_BOARD_ID],
			}),
			scope: { boardId, ancestryBoardIds: ["shared-home", SHARED_BOARD_ID, departmentId, project.boardId],
				readableAncestors: boardId === project.boardId ? [
					{ boardId: SHARED_BOARD_ID, boardTitle: "Company" },
					{ boardId: departmentId, boardTitle: "Department" },
				] : [] },
			access: sharedEnvelope(role).access,
		});
		await context.route("**/v1/notes/document**", async route => {
			if (route.request().method() === "PUT") {
				const payload: unknown = route.request().postDataJSON();
				if (!payload || typeof payload !== "object") throw new Error("Missing scoped save payload.");
				expect(role).toBe("editor");
				expect(Reflect.get(payload, "ownerUserId")).toBe(42);
				expect(Reflect.get(payload, "scopeRootBoardId")).toBe(project.boardId);
				expect(Reflect.get(payload, "baseVersion")).toBe(version);
				const saved = parseCanvasDocumentValue(Reflect.get(payload, "document"));
				if (!saved) throw new Error("Invalid scoped save document.");
				expect(saved.rootBoard.id).toBe(project.boardId);
				document = saved;
				version += 1;
				writes += 1;
				await route.fulfill({ json: { ...envelope(), saveId: Reflect.get(payload, "saveId") } });
			} else if (new URL(route.request().url()).searchParams.get("ownerUserId") === "42") {
				const boardId = new URL(route.request().url()).searchParams.get("boardId");
				expect([project.boardId, SHARED_BOARD_ID]).toContain(boardId);
				reads += 1;
				await route.fulfill({ json: envelope(boardId ?? undefined) });
			} else await route.fallback();
		});
		await context.route("**/v1/notes/share/resolve-board-link**", async route => {
			expect(new URL(route.request().url()).searchParams.get("boardId")).toBe(project.boardId);
			await route.fulfill({ json: {
				workspaceId: "default", ownerUserId: 42, boardId: project.boardId, boardTitle: project.boardTitle,
			} });
		});
		await page.goto(NOTES_ORIGIN);
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
		await page.getByRole("button", { name: "Boards", exact: true }).click();
		await row(page, 42, project.boardId).click();
		await expect(page.locator("#canvas-no-access-state")).toBeHidden();
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Company/Department/Project");
		await expect(page.locator(".note-editor")).toHaveText("Inherited project note");
		await page.locator(".note").dblclick();
		await expect(page.locator(".note-editor")).toHaveAttribute("contenteditable", String(role === "editor"));
		await page.getByRole("button", { name: "Boards", exact: true }).click();
		await row(page, 42, tasks.boardId).click();
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Company/Department/Project/Tasks");
		await page.getByRole("button", { name: "Boards", exact: true }).click();
		await row(page, 42, project.boardId).click();
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Company/Department/Project");
		expect(reads).toBe(1);
		expect(writes).toBe(0);
		if (role === "editor") {
			await page.locator(".note").dblclick();
			await page.locator(".note-editor").fill("Saved directly in the inherited child");
			await page.locator(".note-editor").blur();
			await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
			expect(writes).toBe(1);
		}
		await page.reload();
		await expect(page.locator("#canvas-no-access-state")).toBeHidden();
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Company/Department/Project");
		await expect(page.locator(".note-editor")).toHaveText(role === "editor"
			? "Saved directly in the inherited child" : "Inherited project note");
		await page.locator(".note").dblclick();
		await expect(page.locator(".note-editor")).toHaveAttribute("contenteditable", String(role === "editor"));
		expect(reads).toBe(2);
		if (role === "editor") await page.locator(".note-editor").fill("Saved before opening an ancestor");
		await page.getByRole("button", { name: "Go to Company", exact: true }).click();
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Company");
		expect(writes).toBe(role === "editor" ? 2 : 0);
		expect(reads).toBe(3);
		await page.locator(".group-item").dblclick();
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Company/Department");
		await page.locator(".group-item").dblclick();
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Company/Department/Project");
	});
}

for (const missingOwn of [false, true]) {
	test(`${missingOwn ? "deleted own" : "revoked shared"} targets fail closed with an actionable directory`, async ({ context, page }) => {
		const environment = await mockNotesEnvironment(context, { ownDocument: homeDocument() });
		const target = missingOwn ? { ...own, boardId: "deleted", boardTitle: "Deleted" } : company;
		await directory(context, () => reply([own, target]));
		await page.goto(NOTES_ORIGIN);
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
		await page.getByRole("button", { name: "Boards", exact: true }).click();
		await row(page, target.ownerUserId, target.boardId).click();
		await expect(page.locator("#canvas-no-access-title")).toHaveText(`No access to "${target.boardTitle}"`);
		await expect(page.locator("#canvas-items-layer > .item")).toHaveCount(0);
		await expect(page.locator("#board-picker-button")).toBeEnabled();
		await page.getByRole("button", { name: "Boards", exact: true }).click();
		await row(page, 7, OWN_HOME_ID).click();
		await expect(page.locator("#canvas-no-access-state")).toBeHidden();
		await expect(page.locator("#canvas-items-layer")).toContainText("My private note");
		expect(environment.getCloudWrites()).toHaveLength(0);
	});
}

test("observed role changes trigger authoritative hydration instead of granting permissions from the list", async ({ context, page }) => {
	await mockNotesEnvironment(context, { sharedRole: "editor", sharedDocument: projection() });
	await directory(context, () => reply([company]));
	let demoted = false;
	let demotionReads = 0;
	await context.route("**/v1/notes/document**", async route => {
		if (demoted) { demotionReads += 1; await route.fulfill({ json: sharedEnvelope("viewer") }); }
		else await route.fallback();
	});
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Company");
	demoted = true;
	await page.getByRole("button", { name: "Boards", exact: true }).click();
	await row(page, 42, SHARED_BOARD_ID).click();
	await expect(page.locator('[data-canvas-action="add"]')).toBeDisabled();
	await expect(page.locator(".note-editor")).toHaveAttribute("contenteditable", "false");
	await expect(page.locator("#canvas-no-access-state")).toBeHidden();
	expect(demotionReads).toBe(1);
});

test("late directory results cannot return after logout or populate another account", async ({ context, page }) => {
	const environment = await mockNotesEnvironment(context, { ownDocument: homeDocument() });
	let release = () => {};
	let started = () => {};
	const waiting = new Promise<void>(resolve => { started = resolve; });
	const held = new Promise<void>(resolve => { release = resolve; });
	await directory(context, async (_url, index) => {
		if (index === 0) { started(); await held; return reply([own, { ...company, ownerLogin: "Previous-user" }]); }
		return reply([{ ...own, ownerUserId: 8, boardId: "other-home", boardTitle: "Other Home" },
			{ ...company, ownerLogin: null, effectiveRole: "editor" }]);
	});
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await page.getByRole("button", { name: "Boards", exact: true }).click();
	await waiting;
	environment.setSession(false);
	await page.evaluate(() => window.dispatchEvent(new Event("focus")));
	await expect(page.locator("#board-picker-button")).toBeHidden();
	await expect(page.locator("#share-board-picker")).toBeHidden();
	release();
	environment.setSession(true, 8);
	environment.setOwnDocument(createCanvasDocumentSnapshot({ rootBoard: { id: "other-home", title: "Other Home", items: [], connections: [] }, boardPathIds: ["other-home"] }));
	await page.evaluate(() => window.dispatchEvent(new Event("focus")));
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Other Home");
	await page.getByRole("button", { name: "Boards", exact: true }).click();
	await expect(row(page, 8, "other-home")).toBeVisible();
	await expect(row(page, 42, SHARED_BOARD_ID)).toHaveAttribute("aria-label", "Company, Editor - GitHub user 42, level 1");
	await expect(page.locator("[data-board-picker-list] > h3")).toHaveText(["Your boards", "GitHub user 42's boards"]);
	await expect(row(page, 7, OWN_HOME_ID)).toHaveCount(0);
});

test("logout during a held outgoing save cancels the navigation before changing scope", async ({ context, page }) => {
	const environment = await mockNotesEnvironment(context, { ownDocument: homeDocument(), sharedRole: "viewer" });
	await directory(context);
	let sharedLoads = 0;
	page.on("request", request => { if (new URL(request.url()).searchParams.get("ownerUserId") === "42" &&
		new URL(request.url()).pathname === "/v1/notes/document") sharedLoads += 1; });
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator(".note")).toHaveCount(1);
	const gate = environment.blockNextSave();
	try {
		await page.locator(".note").dblclick();
		await page.locator(".note-editor").fill("Original account only");
		await page.getByRole("button", { name: "Boards", exact: true }).click();
		await gate.requested;
		await row(page, 42, SHARED_BOARD_ID).click();
		await expect(page.locator("[data-board-picker-status]")).toHaveText("Opening Company...");
		environment.setSession(false);
		await page.evaluate(() => window.dispatchEvent(new Event("focus")));
		await expect(page.locator("#canvas-no-access-title")).toHaveText("Please log in to view your cloud notes");
		await expect(page.locator("#board-picker-button")).toBeHidden();
		await expect(page.locator("#canvas-items-layer > .item")).toHaveCount(0);
		expect(sharedLoads).toBe(0);
	} finally { gate.release(); }
});

test("native provisional composition disables Boards without blurring the editor", async ({ context, page }) => {
	const environment = await mockNotesEnvironment(context, { ownDocument: homeDocument() });
	const requests = await directory(context);
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator(".note")).toHaveCount(1);
	await page.locator(".note").dblclick();
	const editor = page.locator(".note-editor");
	const ime = await context.newCDPSession(page);
	try {
		await ime.send("Input.imeSetComposition", { text: "\u65e5\u672c", selectionStart: 2, selectionEnd: 2 });
		await expect(page.locator("#board-picker-button")).toBeDisabled();
		await expect(editor).toBeFocused();
		expect(requests).toHaveLength(0);
		expect(environment.getCloudWrites()).toHaveLength(0);
		await ime.send("Input.insertText", { text: "\u65e5\u672c\u8a9e" });
		await expect(page.locator("#board-picker-button")).toBeEnabled();
	} finally { await ime.detach(); }
});

test("an active native structural drag disables Boards until its history transaction ends", async ({ context, page }) => {
	await mockNotesEnvironment(context, { ownDocument: homeDocument() });
	const requests = await directory(context);
	await page.goto(NOTES_ORIGIN);
	const button = page.getByRole("button", { name: "Boards", exact: true });
	await expect(button).toBeEnabled();
	const note = page.locator(".note");
	const before = await note.boundingBox();
	if (!before) throw new Error("Missing draggable note.");
	await page.mouse.move(before.x + 50, before.y + 20);
	await page.mouse.down();
	try {
		await page.mouse.move(before.x + 100, before.y + 55, { steps: 5 });
		await expect(button).toBeDisabled();
		expect((await note.boundingBox())?.x).toBeGreaterThan(before.x);
		await expect(page.locator("#share-board-picker")).toBeHidden();
		expect(requests).toHaveLength(0);
	} finally { await page.mouse.up(); }
	await expect(button).toBeEnabled();
});

test("double-clicking a live board row cannot create an item through the closing picker", async ({ context, page }) => {
	const environment = await mockNotesEnvironment(context, { ownDocument: homeDocument() });
	await directory(context);
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-picker-button")).toBeEnabled();
	await page.getByRole("button", { name: "Boards", exact: true }).click();
	await row(page, 7, "own-child").dblclick();
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home/Child");
	await expect(page.locator("#canvas-items-layer > .item")).toHaveCount(0);
	expect(environment.getCloudWrites()).toHaveLength(0);
});

test("iframe jumps publish canonical URLs without reload or waiting behind an auth probe", async ({ context, page }) => {
	const environment = await mockNotesEnvironment(context, { ownDocument: homeDocument(), sharedRole: "viewer" });
	await directory(context);
	await page.goto(`${HOST_ORIGIN}/tools/note`);
	const app = page.frameLocator("iframe");
	await expect(app.locator("#board-breadcrumbs")).toHaveText("Home");
	const origin = await app.locator("#canvas").evaluate(() => performance.timeOrigin);
	await app.getByRole("button", { name: "Boards", exact: true }).click();
	await row(app, 42, SHARED_BOARD_ID).click();
	await expect(page).toHaveURL(new RegExp(`board=${SHARED_BOARD_ID}`));
	const gate = environment.blockNextSession();
	await app.locator("#canvas").evaluate(() => window.dispatchEvent(new Event("focus")));
	await gate.requested;
	try {
		await app.getByRole("button", { name: "Boards", exact: true }).click();
		await row(app, 7, "own-child").click();
		await expect(app.locator("#board-breadcrumbs")).toHaveText("Home/Child", { timeout: 1_500 });
		await expect(page).toHaveURL(/board=own-child/);
		await expect(page).toHaveTitle("Notes | Child");
		expect(await app.locator("#canvas").evaluate(() => performance.timeOrigin)).toBe(origin);
		expect(environment.getCloudWrites()).toHaveLength(0);
	} finally { gate.release(); }
});

test("a resolver started before a picker handoff cannot cancel saves or replace the selected owner", async ({ context, page }) => {
	const environment = await mockNotesEnvironment(context, { ownDocument: homeDocument(), sharedRole: "viewer" });
	await directory(context, () => reply([{ ...company, ownerUserId: 99 }]));
	let releaseResolver = () => {};
	let resolverStarted = () => {};
	const requested = new Promise<void>(resolve => { resolverStarted = resolve; });
	const held = new Promise<void>(resolve => { releaseResolver = resolve; });
	await context.route("**/v1/notes/share/resolve-board-link**", async route => {
		resolverStarted();
		await held;
		await route.fulfill({ json: { workspaceId: "default", ownerUserId: 42, boardId: SHARED_BOARD_ID, boardTitle: "Company" } });
	});
	const targetLoads: string[] = [];
	await context.route("**/v1/notes/document**", async route => {
		const url = new URL(route.request().url());
		if (route.request().method() === "GET" && url.searchParams.has("ownerUserId")) {
			targetLoads.push(url.searchParams.get("ownerUserId") ?? "");
			await route.fulfill({ json: sharedEnvelope("viewer", projection("Company", "Chosen owner 99")) });
		} else await route.fallback();
	});
	await context.route("**/v1/notes/share/grants**", async route => {
		const url = new URL(route.request().url());
		await route.fulfill({ json: {
			contractVersion: "notes-effective-collaborators.v1", workspaceId: "default",
			ownerUserId: Number(url.searchParams.get("ownerUserId") ?? 7),
			boardId: url.searchParams.get("boardId"), canManageSharing: !url.searchParams.has("ownerUserId"), collaborators: [],
		} });
	});
	await page.goto(`${HOST_ORIGIN}/tools/note`);
	const app = page.frameLocator("iframe");
	await expect(app.locator("#board-breadcrumbs")).toHaveText("Home");
	const save = environment.blockNextSave();
	try {
		await app.locator(".note").dblclick();
		await app.locator(".note-editor").fill("Preserved original scope edit");
		await page.evaluate(({ namespace, boardId, origin }) => {
			document.querySelector("iframe")?.contentWindow?.postMessage({ namespace, kind: "set-board", boardId }, origin);
		}, { namespace: SYNC_NAMESPACE, boardId: SHARED_BOARD_ID, origin: NOTES_ORIGIN });
		await requested;
		await app.getByRole("button", { name: "Boards", exact: true }).click();
		await save.requested;
		await row(app, 99, SHARED_BOARD_ID).click();
		const response = page.waitForResponse(response => new URL(response.url()).pathname === "/v1/notes/share/resolve-board-link");
		releaseResolver();
		await (await response).finished();
		await app.locator("#canvas").evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
		await expect(app.locator("[data-board-picker-status]")).toHaveText("Opening Company...");
		await expect(app.locator(".note-editor")).toHaveText("Preserved original scope edit");
		expect(targetLoads).toEqual([]);
		save.release();
		await expect(app.locator("#canvas-items-layer")).toContainText("Chosen owner 99");
		expect(targetLoads).toEqual(["99"]);
		expect(environment.getCloudWrites().map(write => write.ownerUserId)).toEqual([undefined]);
	} finally { save.release(); releaseResolver(); }
});

test("LAN development discovery uses live own boards with zero cloud calls or document writes", async ({ context, page }) => {
	const document = homeDocument();
	const serialized = JSON.stringify(document);
	await context.addInitScript(serialized => localStorage.setItem("notes.canvas.document.development", serialized), serialized);
	let cloudCalls = 0;
	await context.route("https://api.darketomaly.com/**", async route => { cloudCalls += 1; await route.abort(); });
	await context.route("http://192.168.56.77:4387/**", async route => {
		const url = new URL(route.request().url());
		await route.fulfill({ response: await route.fetch({ url: `http://127.0.0.1:4387${url.pathname}${url.search}` }) });
	});
	await page.goto("http://192.168.56.77:4387");
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await page.getByRole("button", { name: "Boards", exact: true }).click();
	await page.getByRole("button", { name: "Child, Your board, level 2", exact: true }).click();
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home/Child");
	expect(await page.evaluate(() => localStorage.getItem("notes.canvas.document.development"))).toBe(serialized);
	expect(cloudCalls).toBe(0);
});
