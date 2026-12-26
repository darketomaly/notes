import { expect, test } from "@playwright/test";
import type { NotesShareGrant } from "../src/scripts/canvas/sharing/contracts";
import { BASELINE_ASSET_ORIGIN, createBaselineDocument } from "./fixtures/baseline-document";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { installBaselineProbe, readBaselineProbe } from "./fixtures/baseline-probe";
import {
	HOST_ORIGIN, NOTES_ORIGIN, OWN_HOME_ID, SHARED_BOARD_ID, SHARED_QUERY, createOwnDocument, mockNotesEnvironment,
} from "./fixtures/notes-environment";

const childId = "baseline-board-1";
const otherId = "baseline-board-2";
const childGroup = `[data-item-id="baseline-group-${childId}"]`;
const otherGroup = `[data-item-id="baseline-group-${otherId}"]`;

function grantFor(boardId: string, login: string): NotesShareGrant {
	return {
		grantId: "901", workspaceId: "default", scopeRootBoardId: boardId, role: "editor",
		principalUserId: 901, principalLogin: login,
		principalAvatarUrl: `${BASELINE_ASSET_ORIGIN}/collaborator.svg`,
		createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", revokedAt: null,
	};
}

for (const compact of [false, true]) {
	test(`collaborator roster and removal buttons match Invite sizing (${compact ? "compact" : "desktop"})`, async ({ page, context }) => {
		await page.setViewportSize(compact ? { width: 390, height: 844 } : { width: 1280, height: 800 });
		const environment = await mockBaselineEnvironment(context, createBaselineDocument("workspace"));
		environment.setGrants(OWN_HOME_ID, Array.from({ length: 6 }, (_, index) => ({
			...grantFor(OWN_HOME_ID, `collaborator-${index}`),
			grantId: String(901 + index), principalUserId: 901 + index,
		})));
		await installBaselineProbe(context);
		await page.goto(NOTES_ORIGIN);
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
		const sizing = (selector: string) => page.locator(selector).evaluate(element => {
			const style = getComputedStyle(element);
			return { height: element.getBoundingClientRect().height, padding: style.padding, fontSize: style.fontSize };
		});
		await page.locator("#share-invite-button").click();
		await expect(page.locator("#share-invite-popover")).toBeVisible();
		await page.locator("#share-invite-popover").evaluate(async element => {
			await Promise.all(element.getAnimations().map(animation => animation.finished));
		});
		const expected = await sizing("#share-invite-cancel-action");
		await page.locator("#share-invite-cancel-action").click();
		await page.getByRole("button", { name: "Show all 6 collaborators", exact: true }).click();
		const roster = page.locator("#share-roster-popover");
		await expect(roster).toBeVisible();
		expect(await sizing("[data-roster-close]")).toEqual(expected);
		await expect(roster.locator(".share-roster-member")).toHaveCount(6);
		for (const member of await roster.locator(".share-roster-member").all()) {
			expect(await member.evaluate(element => {
				const style = getComputedStyle(element);
				return { height: element.getBoundingClientRect().height, padding: style.padding, fontSize: style.fontSize };
			})).toEqual(expected);
		}
		if (compact) expect(expected.height).toBeGreaterThanOrEqual(44);
		await roster.getByRole("button", { name: "collaborator-0", exact: true }).click();
		await expect(page.locator("#share-collaborator-popover")).toBeVisible();
		await page.locator("#share-collaborator-popover").evaluate(async element => {
			await Promise.all(element.getAnimations().map(animation => animation.finished));
		});
		expect(await sizing(".share-collaborator-remove-action")).toEqual(expected);
		await expect(page.locator(".share-collaborator-remove-action")).toHaveCSS("color", "rgb(255, 213, 219)");
		expect(environment.attempts).toHaveLength(0);
		const probe = await readBaselineProbe(page);
		expect(probe.broadcasts).toBe(0);
		expect(probe.storage).toHaveLength(0);
	});
}

for (const compact of [false, true]) {
	test(`collaborator profile omits role labels and extra bottom space (${compact ? "compact" : "desktop"})`, async ({ page, context }) => {
		await page.setViewportSize(compact ? { width: 390, height: 844 } : { width: 1280, height: 800 });
		const environment = await mockBaselineEnvironment(context, createBaselineDocument("workspace"));
		environment.setGrants(OWN_HOME_ID, [grantFor(OWN_HOME_ID, "octocat")]);
		await context.route("https://api.darketomaly.com/v1/notes/share/grants/**", (route) =>
			route.fulfill({ status: 400, json: { error: "invalid_request", message: "Synthetic removal failure." } }));
		await page.goto(NOTES_ORIGIN);
		if (compact) await page.getByRole("button", { name: "Show all 1 collaborators", exact: true }).click();
		await page.getByRole("button", { name: "octocat", exact: true }).click();
		const popover = page.locator("#share-collaborator-popover");
		await expect(popover).toBeVisible();
		await expect(popover).toContainText("Direct access to this board");
		expect.soft(await popover.getByText(/^Can (edit|view)$/).count()).toBe(0);
		const spacing = await popover.evaluate(async (element) => {
			await Promise.all(element.getAnimations().map((animation) => animation.finished));
			const action = element.querySelector("button");
			if (!action) throw new Error("Missing collaborator removal action.");
			const style = getComputedStyle(element);
			return {
				bottomGap: element.getBoundingClientRect().bottom - action.getBoundingClientRect().bottom -
					parseFloat(style.borderBottomWidth),
				padding: parseFloat(style.paddingBottom),
			};
		});
		expect.soft(spacing.bottomGap).toBeCloseTo(spacing.padding, 0);
		await page.getByRole("button", { name: "Remove access", exact: true }).click();
		await expect(popover.getByRole("status")).toHaveText("Could not remove this grant. Try again.");
		await expect(popover.getByRole("status")).toBeVisible();
		await expect(page.getByRole("button", { name: "Remove access", exact: true })).toBeEnabled();
		expect(environment.attempts).toHaveLength(0);
	});
}

for (const embedded of [false, true]) {
	test(`fresh and empty cache hits skip HTTP, stale avatars render before revalidation (${embedded ? "iframe" : "standalone"})`, async ({ page, context }) => {
		const environment = await mockBaselineEnvironment(context, createBaselineDocument("workspace"));
		await installBaselineProbe(context);
		await page.clock.install();
		await page.goto(embedded ? `${HOST_ORIGIN}/tools/note` : NOTES_ORIGIN);
		const app = embedded ? page.frameLocator("iframe") : page;
		const home = app.getByRole("button", { name: "Go to your Home", exact: true });
		await expect(app.getByRole("button", { name: "baseline-root-0", exact: true })).toBeVisible();
		expect(environment.grantRequests).toEqual([OWN_HOME_ID]);
		await app.locator(childGroup).dblclick();
		await expect(app.getByRole("button", { name: "baseline-child-0", exact: true })).toBeVisible();
		await home.click();
		await expect(app.getByRole("button", { name: "baseline-root-0", exact: true })).toBeVisible();
		expect(environment.grantRequests).toEqual([OWN_HOME_ID, childId]);
		await page.clock.fastForward(30_000);
		const gate = environment.blockNextGrants(childId);
		try {
			await app.locator(childGroup).dblclick();
			await gate.requested;
			await expect(app.getByRole("button", { name: "baseline-child-0", exact: true })).toBeVisible();
			await expect(app.locator(".share-collaborators-avatar").first()).toHaveAttribute("loading", "eager");
			environment.setGrants(childId, [grantFor(childId, "updated-child")]);
			environment.setGrants(OWN_HOME_ID, []);
		} finally {
			gate.release();
		}
		await expect(app.getByRole("button", { name: "updated-child", exact: true })).toBeVisible();
		await home.click();
		await app.locator(otherGroup).dblclick();
		await expect.poll(() => environment.grantRequests.filter((board) => board === otherId).length).toBe(1);
		await expect.poll(() => app.locator("#canvas").evaluate(() => window.notesBaseline.requests.filter((request) =>
			request.path.endsWith("/share/grants") && request.parsed !== undefined,
		).length)).toBe(environment.grantRequests.length);
		await expect(app.locator(".share-collaborators-avatar")).toHaveCount(0);
		await home.click();
		await app.locator(otherGroup).dblclick();
		await expect(app.locator("#board-breadcrumbs")).toHaveText("Home/Board 2");
		await expect(app.locator(".share-collaborators-avatar")).toHaveCount(0);
		expect(environment.grantRequests.filter((board) => board === otherId)).toHaveLength(1);
		expect(environment.attempts).toHaveLength(0);
	});
}

test("a late old-board error neither blocks nor clears active collaborators, and revisiting retries", async ({ page, context }) => {
	const environment = await mockBaselineEnvironment(context, createBaselineDocument("workspace"));
	environment.setGrants(otherId, [grantFor(otherId, "active-board")]);
	await installBaselineProbe(context);
	const errors: string[] = [];
	page.on("console", (message) => {
		if (message.type() === "error" && message.text().includes("Failed to refresh shared collaborators")) {
			errors.push(message.text());
		}
	});
	await page.goto(NOTES_ORIGIN);
	await expect(page.getByRole("button", { name: "baseline-root-0", exact: true })).toBeVisible();
	const gate = environment.blockNextGrants(childId);
	environment.failNextGrants(childId);
	try {
		await page.locator(childGroup).dblclick();
		await gate.requested;
		await expect(page.locator(".share-collaborators-avatar")).toHaveCount(0);
		await page.getByRole("button", { name: "Go to your Home", exact: true }).click();
		await page.locator(otherGroup).dblclick();
		await expect(page.getByRole("button", { name: "active-board", exact: true })).toBeVisible();
	} finally {
		gate.release();
	}
	await expect.poll(async () => (await readBaselineProbe(page)).requests.some((request) =>
		request.path.endsWith("/share/grants") && request.status === 503 && request.parsed !== undefined,
	)).toBe(true);
	await expect(page.getByRole("button", { name: "active-board", exact: true })).toBeVisible();
	await expect(page.locator("#canvas-source-status")).not.toContainText("Synthetic collaborator failure");
	expect(errors).toEqual([]);
	await page.getByRole("button", { name: "Go to your Home", exact: true }).click();
	await page.locator(childGroup).dblclick();
	await expect(page.getByRole("button", { name: "baseline-child-0", exact: true })).toBeVisible();
	expect(environment.grantRequests.filter((board) => board === childId)).toHaveLength(2);
});

test("logout aborts old requests and signing into a different account does not reuse cached results", async ({ page, context }) => {
	const environment = await mockBaselineEnvironment(context, createBaselineDocument("workspace"));
	await page.goto(NOTES_ORIGIN);
	await expect(page.getByRole("button", { name: "baseline-root-0", exact: true })).toBeVisible();
	const gate = environment.blockNextGrants(childId);
	try {
		await page.locator(childGroup).dblclick();
		await gate.requested;
		environment.setSession(false);
		await page.evaluate(() => window.dispatchEvent(new Event("focus")));
		await expect(page.locator("#canvas-no-access-title")).toHaveText("Please log in to view your cloud notes");
		await expect(page.locator("#share-toolbar")).toBeHidden();
		await expect(page.locator(".share-collaborators-avatar")).toHaveCount(0);
	} finally {
		gate.release();
	}
	environment.setGrants(OWN_HOME_ID, [grantFor(OWN_HOME_ID, "new-account")]);
	environment.setSession(true, 8);
	await page.evaluate(() => window.dispatchEvent(new Event("focus")));
	await expect(page.getByRole("button", { name: "new-account", exact: true })).toBeVisible();
	expect(environment.grantRequests.filter((board) => board === OWN_HOME_ID)).toHaveLength(2);
	await page.locator(childGroup).dblclick();
	await expect(page.getByRole("button", { name: "baseline-child-0", exact: true })).toBeVisible();
	expect(environment.grantRequests.filter((board) => board === childId)).toHaveLength(2);
});

test("direct invite and revoke refresh the current cache, including previously empty results", async ({ page, context }) => {
	const environment = await mockBaselineEnvironment(context, createBaselineDocument("workspace"));
	environment.setGrants(OWN_HOME_ID, []);
	const grant = grantFor(OWN_HOME_ID, "octocat");
	const mutations: string[] = [];
	await context.route("https://api.darketomaly.com/v1/notes/share/user-suggestions**", (route) =>
		route.fulfill({ json: { suggestions: [] } }));
	await context.route("https://api.darketomaly.com/v1/notes/share/grants**", async (route) => {
		const method = route.request().method();
		if (method === "GET") return route.fallback();
		mutations.push(method);
		if (method === "POST") {
			const payload: unknown = route.request().postDataJSON();
			if (!payload || typeof payload !== "object") throw new Error("Missing invite payload.");
			expect(Reflect.get(payload, "scopeRootBoardId")).toBe(OWN_HOME_ID);
			expect(Reflect.get(payload, "inviteeLogin")).toBe("octocat");
			environment.setGrants(OWN_HOME_ID, [grant]);
			await route.fulfill({ json: { grant } });
		} else {
			expect(method).toBe("DELETE");
			expect(new URL(route.request().url()).pathname).toBe("/v1/notes/share/grants/901");
			environment.setGrants(OWN_HOME_ID, []);
			await route.fulfill({ json: { grant: { ...grant, revokedAt: "2026-01-02T00:00:00.000Z" } } });
		}
	});
	await page.goto(NOTES_ORIGIN);
	await expect.poll(() => environment.grantRequests).toEqual([OWN_HOME_ID]);
	await page.locator(childGroup).dblclick();
	await expect(page.getByRole("button", { name: "baseline-child-0", exact: true })).toBeVisible();
	await page.getByRole("button", { name: "Go to your Home", exact: true }).click();
	await expect(page.locator(".share-collaborators-avatar")).toHaveCount(0);
	await page.getByRole("button", { name: "Invite collaborators", exact: true }).click();
	await page.locator("#share-invite-input").fill("octocat");
	await page.locator("#share-invite-submit-action").click();
	await expect(page.getByRole("button", { name: "octocat", exact: true })).toBeVisible();
	expect(environment.grantRequests.filter((board) => board === OWN_HOME_ID)).toHaveLength(2);
	await page.locator(childGroup).dblclick();
	await expect.poll(() => environment.grantRequests.filter((board) => board === childId).length).toBe(2);
	await page.getByRole("button", { name: "Go to your Home", exact: true }).click();
	await page.getByRole("button", { name: "octocat", exact: true }).click();
	await page.getByRole("button", { name: "Remove access", exact: true }).click();
	await expect(page.locator(".share-collaborators-avatar")).toHaveCount(0);
	await expect.poll(() => environment.grantRequests.filter((board) => board === OWN_HOME_ID).length).toBe(3);
	await page.locator(childGroup).dblclick();
	await expect.poll(() => environment.grantRequests.filter((board) => board === childId).length).toBe(3);
	await page.getByRole("button", { name: "Go to your Home", exact: true }).click();
	await expect(page.locator(".share-collaborators-avatar")).toHaveCount(0);
	expect(environment.grantRequests.filter((board) => board === OWN_HOME_ID)).toHaveLength(3);
	expect(mutations).toEqual(["POST", "DELETE"]);
	expect(environment.attempts).toHaveLength(0);
});

for (const status of [200, 503]) {
	test(`a late invite ${status} refreshes affected descendants without another board's outcome pill`, async ({ page, context }) => {
		const environment = await mockBaselineEnvironment(context, createBaselineDocument("workspace"));
		environment.setGrants(OWN_HOME_ID, []);
		const started = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		await context.route("https://api.darketomaly.com/v1/notes/share/user-suggestions**", (route) =>
			route.fulfill({ json: { suggestions: [] } }));
		await context.route("https://api.darketomaly.com/v1/notes/share/grants**", async (route) => {
			if (route.request().method() !== "POST") return route.fallback();
			started.resolve();
			await release.promise;
			if (status === 200) environment.setGrants(OWN_HOME_ID, [grantFor(OWN_HOME_ID, "octocat")]);
			await route.fulfill({
				status, json: status === 200 ? { grant: grantFor(OWN_HOME_ID, "octocat") } : { error: "unavailable" },
			});
		});
		await page.goto(NOTES_ORIGIN);
		await expect.poll(() => environment.grantRequests).toEqual([OWN_HOME_ID]);
		await page.getByRole("button", { name: "Invite collaborators", exact: true }).click();
		await page.locator("#share-invite-input").fill("octocat");
		await page.locator("#share-invite-submit-action").click();
		await started.promise;
		try {
			await expect(page.locator("#canvas-source-status")).toHaveClass(/is-visible/);
			await page.locator(childGroup).dblclick();
			await expect(page.getByRole("button", { name: "baseline-child-0", exact: true })).toBeVisible();
			await expect(page.locator("#canvas-source-status")).not.toHaveClass(/is-visible/);
		} finally {
			release.resolve();
		}
		await expect(page.locator("#share-invite-popover")).toBeHidden();
		if (status === 200) {
			await expect.poll(() => environment.grantRequests.filter((board) => board === childId).length).toBe(2);
		}
		await expect(page.getByRole("button", { name: "baseline-child-0", exact: true })).toBeVisible();
		await expect(page.locator("#canvas-source-status")).not.toHaveClass(/is-visible/);
		await page.getByRole("button", { name: "Go to your Home", exact: true }).click();
		await expect.poll(() => environment.grantRequests.filter((board) => board === OWN_HOME_ID).length).toBe(2);
		if (status === 200) {
			await expect(page.getByRole("button", { name: "octocat", exact: true })).toBeVisible();
		} else {
			await expect(page.locator(".share-collaborators-avatar")).toHaveCount(0);
		}
	});
}

test("cached collaborator profiles never grant viewers management controls", async ({ page, context }) => {
	await mockNotesEnvironment(context, { sharedRole: "viewer" });
	await context.route("https://api.darketomaly.com/v1/notes/share/grants**", (route) => route.fulfill({
		json: {
			contractVersion: "notes-effective-collaborators.v1",
			workspaceId: "default", ownerUserId: 42, boardId: SHARED_BOARD_ID, canManageSharing: false,
			collaborators: [{
				principalUserId: 901, principalLogin: "octocat", principalAvatarUrl: null, effectiveRole: "editor",
				grants: [
					{ grantId: null, role: "viewer", isInherited: false, canManage: false,
						grantingScope: { boardId: SHARED_BOARD_ID, boardTitle: "Company" } },
					{ grantId: null, role: "editor", isInherited: true, canManage: false, grantingScope: null },
				],
			}, {
				principalUserId: 902, principalLogin: "octocat", principalAvatarUrl: null, effectiveRole: "viewer",
				grants: [{ grantId: null, role: "viewer", isInherited: true, canManage: false, grantingScope: null }],
			}, {
				principalUserId: 903, principalLogin: null, principalAvatarUrl: null, effectiveRole: "viewer",
				grants: [{ grantId: null, role: "viewer", isInherited: true, canManage: false, grantingScope: null }],
			}],
		},
	}));
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	await expect(page.getByRole("button", { name: "octocat", exact: true })).toHaveCount(2);
	await expect(page.locator("#share-invite-button")).toHaveAttribute("aria-label", "Share board");
	await expect(page.locator("#share-invite-input")).toBeDisabled();
	await page.getByRole("button", { name: "octocat", exact: true }).first().click();
	await expect(page.locator("#share-collaborator-popover")).toBeVisible();
	await expect(page.locator(".share-collaborator-access-source")).toHaveCount(2);
	await expect(page.locator("#share-collaborator-access-sources")).toContainText("Inherited access");
	await expect(page.locator("#share-collaborator-access-sources a")).toHaveCount(0);
	await expect(page.locator(".share-collaborator-remove-action")).toHaveCount(0);
	await page.getByRole("button", { name: "octocat", exact: true }).nth(1).click();
	await expect(page.locator(".share-collaborator-access-source")).toHaveCount(1);
	await page.getByRole("button", { name: "GitHub user 903", exact: true }).click();
	await expect(page.locator("#share-collaborator-profile-avatar")).toBeHidden();
	await expect(page.locator("#share-collaborator-profile-fallback")).toBeVisible();
	await expect(page.locator("#share-collaborator-username")).toHaveText("GitHub user 903");
});

test("owner removes the actual inherited source, retains direct access, and does not retry an acknowledged delete after reload failure", async ({ page, context }) => {
	const environment = await mockBaselineEnvironment(context, createBaselineDocument("workspace"));
	const inherited = grantFor(OWN_HOME_ID, "octocat");
	const direct = { ...grantFor(childId, "octocat"), grantId: "902", role: "viewer" as const };
	environment.setGrants(OWN_HOME_ID, [inherited]);
	environment.setGrants(childId, [direct]);
	const removals: string[] = [];
	await context.route("https://api.darketomaly.com/v1/notes/share/grants/**", async (route) => {
		expect(route.request().method()).toBe("DELETE");
		const grantId = new URL(route.request().url()).pathname.split("/").pop();
		const grant = grantId === inherited.grantId ? inherited : direct;
		expect(grantId).toBe(grant.grantId);
		removals.push(grant.grantId);
		environment.setGrants(grant.scopeRootBoardId, []);
		if (grant === direct) environment.failNextGrants(childId);
		await route.fulfill({ json: { grant: { ...grant, revokedAt: "2026-01-02T00:00:00.000Z" } } });
	});
	await page.goto(NOTES_ORIGIN);
	await expect(page.getByRole("button", { name: "octocat", exact: true })).toBeVisible();
	await page.locator(otherGroup).dblclick();
	await expect(page.getByRole("button", { name: "octocat", exact: true })).toBeVisible();
	await page.getByRole("button", { name: "Go to your Home", exact: true }).click();
	await page.locator(childGroup).dblclick();
	await expect(page.locator(".share-collaborators-avatar")).toHaveCount(1);
	await page.getByRole("button", { name: "octocat", exact: true }).click();
	await expect(page.locator(".share-collaborator-access-source")).toHaveCount(2);
	await expect(page.locator("#share-collaborator-access-sources")).toContainText('Inherited from "Home"');
	await expect(page.locator("#share-collaborator-access-sources")).toContainText('affects "Home" and all its subboards');
	await page.getByRole("button", { name: "Remove inherited access", exact: true }).click();
	await expect(page.locator("#canvas-source-status")).toHaveText("Grant removed. Other access remains.");
	await expect(page.locator(".share-collaborators-avatar")).toHaveCount(1);
	await page.getByRole("button", { name: "octocat", exact: true }).click();
	await expect(page.locator(".share-collaborator-access-source")).toHaveCount(1);
	await expect(page.locator("#share-collaborator-access-sources")).toContainText("Direct access to this board");
	await expect(page.getByRole("button", { name: "Remove inherited access" })).toHaveCount(0);
	await page.getByRole("button", { name: "Remove access", exact: true }).click();
	await expect(page.locator("#canvas-source-status")).toContainText("Grant removed, but remaining access could not be checked");
	await expect(page.locator("#share-collaborator-popover")).toBeHidden();
	await expect(page.locator(".share-collaborators-avatar")).toHaveCount(0);
	await page.getByRole("button", { name: "Go to your Home", exact: true }).click();
	await page.locator(otherGroup).dblclick();
	await expect.poll(() => environment.grantRequests.filter((board) => board === otherId).length).toBe(2);
	await expect(page.locator(".share-collaborators-avatar")).toHaveCount(0);
	expect(removals).toEqual(["901", "902"]);
});

test("renaming a granting board invalidates descendants without refilling from the old committed hierarchy", async ({ page, context }) => {
	const document = createOwnDocument();
	document.boardPathIds = [OWN_HOME_ID];
	const group = document.rootBoard.items.find((item) => item.type === "group");
	if (!group || group.type !== "group") throw new Error("Missing private board.");
	const nestedId = "nested-board";
	group.board.items.push({
		type: "group", id: "nested-group", title: "Nested", x: 650, y: 150, width: 150,
		board: { id: nestedId, title: "Nested", items: [], connections: [] },
	});
	const environment = await mockBaselineEnvironment(context, document);
	environment.setGrants(OWN_HOME_ID, []);
	environment.setGrants(group.board.id, [grantFor(group.board.id, "octocat")]);
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await page.locator('[data-item-id="private-group"]').dblclick();
	await page.locator('[data-item-id="nested-group"]').dblclick();
	await expect(page.getByRole("button", { name: "octocat", exact: true })).toBeVisible();
	await page.getByRole("button", { name: "Go to your Home", exact: true }).click();
	await page.locator('[data-item-id="private-group"]').click({ button: "right" });
	await page.locator("#rename-group-action").click();
	const gate = environment.blockNextSave();
	try {
		await page.locator(".group-item input").fill("Renamed parent");
		await page.locator(".group-item input").press("Enter");
		await gate.requested;
		await page.locator('[data-item-id="private-group"]').dblclick();
		await page.locator('[data-item-id="nested-group"]').dblclick();
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home/Renamed parent/Nested");
		await expect(page.locator(".share-collaborators-avatar")).toHaveCount(0);
		expect(environment.grantRequests.filter((board) => board === nestedId)).toHaveLength(1);
	} finally {
		gate.release();
	}
	await expect(page.getByRole("button", { name: "octocat", exact: true })).toBeVisible();
	await page.getByRole("button", { name: "octocat", exact: true }).click();
	await expect(page.locator("#share-collaborator-access-sources")).toContainText('Inherited from "Renamed parent"');
	expect(environment.grantRequests.filter((board) => board === nestedId)).toHaveLength(2);
	expect(environment.attempts).toHaveLength(1);
});

for (const transition of ["navigation", "account"] as const) {
	test(`a late source removal cannot close or alter a new profile after ${transition}`, async ({ page, context }) => {
		const environment = await mockBaselineEnvironment(context, createBaselineDocument("workspace"));
		await installBaselineProbe(context);
		const started = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		await context.route("https://api.darketomaly.com/v1/notes/share/grants/**", async (route) => {
			expect(route.request().method()).toBe("DELETE");
			expect(new URL(route.request().url()).pathname).toBe("/v1/notes/share/grants/6");
			started.resolve();
			await release.promise;
			environment.setGrants(childId, []);
			await route.fulfill({ json: { grant: {
				...grantFor(childId, "baseline-child-0"), grantId: "6",
				revokedAt: "2026-01-02T00:00:00.000Z",
			} } });
		});
		await page.goto(NOTES_ORIGIN);
		await expect(page.getByRole("button", { name: "baseline-root-0", exact: true })).toBeVisible();
		await page.locator(childGroup).dblclick();
		await page.getByRole("button", { name: "baseline-child-0", exact: true }).click();
		await page.getByRole("button", { name: "Remove access", exact: true }).click();
		await started.promise;
		const nextLogin = transition === "account" ? "new-account" : "baseline-root-0";
		try {
			if (transition === "account") {
				environment.setSession(false);
				await page.evaluate(() => window.dispatchEvent(new Event("focus")));
				await expect(page.locator("#canvas-no-access-title")).toHaveText("Please log in to view your cloud notes");
				environment.setGrants(OWN_HOME_ID, [grantFor(OWN_HOME_ID, nextLogin)]);
				environment.setSession(true, 8);
				await page.evaluate(() => window.dispatchEvent(new Event("focus")));
			} else {
				await page.getByRole("button", { name: "Go to your Home", exact: true }).click();
				await page.locator(otherGroup).dblclick();
			}
			await page.getByRole("button", { name: nextLogin, exact: true }).click();
			await expect(page.locator("#share-collaborator-username")).toHaveText(nextLogin);
		} finally {
			release.resolve();
		}
		await expect.poll(async () => (await readBaselineProbe(page)).requests.some((request) =>
			request.method === "DELETE" && request.parsed !== undefined)).toBe(true);
		await expect(page.locator("#share-collaborator-popover")).toBeVisible();
		await expect(page.locator("#share-collaborator-username")).toHaveText(nextLogin);
		await expect(page.locator(".share-collaborator-remove-action")).toBeEnabled();
		await expect(page.locator("#canvas-source-status")).not.toHaveClass(/is-visible/);
	});
}

test("localhost invite and revoke keep the cached mock collaborators consistent without cloud requests", async ({ page, context }) => {
	const document = createOwnDocument();
	document.boardPathIds = [OWN_HOME_ID];
	await page.addInitScript((document) => {
		localStorage.setItem("notes.canvas.document.development", JSON.stringify(document));
	}, document);
	const cloudRequests: string[] = [];
	await context.route("https://api.darketomaly.com/**", async (route) => {
		cloudRequests.push(route.request().url());
		await route.fulfill({ status: 401, json: { error: "unauthorized" } });
	});
	await context.route("https://github.com/**", (route) => route.fulfill({
		contentType: "image/svg+xml",
		body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="teal"/></svg>',
	}));
	await page.goto("http://127.0.0.1:4387");
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await page.getByRole("button", { name: "Invite collaborators", exact: true }).click();
	await page.locator("#share-invite-input").fill("octocat");
	await page.locator("#share-invite-submit-action").click();
	await expect(page.getByRole("button", { name: "octocat", exact: true })).toBeVisible();
	await page.reload();
	await expect(page.getByRole("button", { name: "octocat", exact: true })).toBeVisible();
	await page.locator('[data-item-id="private-group"]').dblclick();
	await page.getByRole("button", { name: "Go to your Home", exact: true }).click();
	await page.getByRole("button", { name: "octocat", exact: true }).click();
	await page.getByRole("button", { name: "Remove access", exact: true }).click();
	await expect(page.locator(".share-collaborators-avatar")).toHaveCount(0);
	expect(cloudRequests).toEqual([]);
});
