import { expect, test, type BrowserContext, type Locator } from "@playwright/test";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import {
	createOwnDocument, HOST_ORIGIN, mockNotesEnvironment, NOTES_ORIGIN, OWN_HOME_ID, SHARED_QUERY,
} from "./fixtures/notes-environment";

declare global {
	interface Window {
		notesCopiedUrls: string[];
		notesReleaseClipboard?: () => void;
	}
}

async function installClipboard(context: BrowserContext, mode: "success" | "fail-first" | "hold-first" = "success") {
	await context.addInitScript((mode) => {
		window.notesCopiedUrls = [];
		let attempts = 0;
		Object.defineProperty(navigator, "clipboard", {
			configurable: true,
			value: {
				writeText: async (url: string) => {
					const attempt = attempts++;
					if (mode === "fail-first" && attempt === 0) {
						throw new DOMException("Clipboard permission denied.", "NotAllowedError");
					}
					if (mode === "hold-first" && attempt === 0) {
						await new Promise<void>((resolve) => { window.notesReleaseClipboard = resolve; });
					}
					window.notesCopiedUrls.push(url);
				},
			},
		});
	}, mode);
}

async function expectTooltipInside(tooltip: Locator) {
	await expect(tooltip).toBeVisible();
	const geometry = await tooltip.evaluate(element => {
		const canvas = document.querySelector("#canvas");
		if (!(canvas instanceof HTMLElement)) throw new Error("Missing canvas.");
		const rect = element.getBoundingClientRect();
		const frame = canvas.getBoundingClientRect();
		const viewport = window.visualViewport;
		const styles = getComputedStyle(canvas);
		const safe = (side: string) => parseFloat(styles.getPropertyValue(`--canvas-safe-${side}`)) || 0;
		return {
			rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
			bounds: {
				left: Math.max(frame.left, viewport?.offsetLeft ?? 0) + safe("left") + 8,
				top: Math.max(frame.top, viewport?.offsetTop ?? 0) + safe("top") + 8,
				right: Math.min(frame.right, (viewport?.offsetLeft ?? 0) + (viewport?.width ?? innerWidth)) - safe("right") - 8,
				bottom: Math.min(frame.bottom, (viewport?.offsetTop ?? 0) + (viewport?.height ?? innerHeight)) - safe("bottom") - 8,
			},
		};
	});
	expect(geometry.rect.left).toBeGreaterThanOrEqual(geometry.bounds.left - 0.5);
	expect(geometry.rect.top).toBeGreaterThanOrEqual(geometry.bounds.top - 0.5);
	expect(geometry.rect.right).toBeLessThanOrEqual(geometry.bounds.right + 0.5);
	expect(geometry.rect.bottom).toBeLessThanOrEqual(geometry.bounds.bottom + 0.5);
	return geometry;
}

for (const embedded of [false, true]) {
	test(`copies the current board URL without canvas mutations (${embedded ? "iframe" : "standalone"})`, async ({ page, context }) => {
		const document = createOwnDocument();
		document.boardPathIds = [OWN_HOME_ID];
		const environment = await mockNotesEnvironment(context, { ownDocument: document });
		await installClipboard(context);
		await page.goto(embedded ? `${HOST_ORIGIN}/tools/note` : NOTES_ORIGIN);
		const app = embedded ? page.frameLocator("iframe") : page;
		const link = app.getByRole("button", { name: "Copy board link", exact: true });
		await expect(app.locator("#board-breadcrumbs")).toHaveText("Home");
		await expect(link).toBeEnabled();
		const homeUrl = await app.locator("#canvas").evaluate(() => window.location.href);
		await link.dblclick();
		await expect(app.locator("#canvas-source-status")).toHaveText("Board Home URL copied to clipboard");
		expect(await app.locator("#canvas").evaluate(() => window.notesCopiedUrls)).toEqual([homeUrl, homeUrl]);
		await expect(app.locator("#canvas-items-layer > .item")).toHaveCount(2);
		await app.locator('[data-item-id="private-group"]').dblclick();
		await expect(app.locator("#board-breadcrumbs")).toHaveText("Home/Child");
		const childUrl = await app.locator("#canvas").evaluate(() => window.location.href);
		expect(new URL(childUrl).searchParams.get("board")).toBe("own-child");
		expect(childUrl).not.toBe(homeUrl);
		await link.focus();
		await link.press("Enter");
		await expect(app.locator("#canvas-source-status")).toHaveText("Board Child URL copied to clipboard");
		await expect(app.locator("#canvas-source-status")).toHaveAttribute("data-tone", "success");
		expect(await app.locator("#canvas").evaluate(() => window.notesCopiedUrls.at(-1))).toBe(childUrl);
		await expect(app.locator("#canvas-items-layer > .item")).toHaveCount(0);
		expect(environment.getCloudWrites()).toHaveLength(0);
	});

	test(`link and collaborator tooltips share styling, stay below the top edge and clear with scope (${embedded ? "iframe" : "standalone"})`, async ({ page, context }) => {
		const document = createOwnDocument();
		document.boardPathIds = [OWN_HOME_ID];
		const environment = await mockBaselineEnvironment(context, document);
		await page.goto(embedded ? `${HOST_ORIGIN}/tools/note` : NOTES_ORIGIN);
		const app = embedded ? page.frameLocator("iframe") : page;
		const avatar = app.getByRole("button", { name: "baseline-root-0", exact: true });
		const link = app.getByRole("button", { name: "Copy board link", exact: true });
		const tooltip = app.getByRole("tooltip");
		await avatar.hover();
		await expect(tooltip).toHaveText("baseline-root-0");
		await expect(tooltip).toHaveAttribute("data-placement", "below");
		const avatarGeometry = await expectTooltipInside(tooltip);
		const avatarBottom = await avatar.evaluate(element => element.getBoundingClientRect().bottom);
		expect(avatarGeometry.rect.top).toBeCloseTo(avatarBottom + 14, 1);
		expect(await tooltip.evaluate(element => element.parentElement?.id)).toBe("canvas");
		const avatarStyle = await tooltip.evaluate(element => {
			const styles = getComputedStyle(element);
			return [styles.backgroundColor, styles.color, styles.borderColor, styles.borderRadius, styles.fontSize, styles.boxShadow];
		});
		await link.hover();
		expect(await link.locator("svg").boundingBox()).toMatchObject({ width: 16, height: 16 });
		expect(await link.boundingBox()).toMatchObject({ width: 32, height: 32 });
		await expect(tooltip).toHaveText("Copy board link");
		expect(await link.getAttribute("title")).toBeNull();
		const linkGeometry = await expectTooltipInside(tooltip);
		const linkBottom = await link.evaluate(element => element.getBoundingClientRect().bottom);
		expect(linkGeometry.rect.top).toBeCloseTo(linkBottom + 14, 1);
		expect(await tooltip.evaluate(element => {
			const styles = getComputedStyle(element);
			return [styles.backgroundColor, styles.color, styles.borderColor, styles.borderRadius, styles.fontSize, styles.boxShadow];
		})).toEqual(avatarStyle);
		await page.mouse.move(0, 0);
		await expect(tooltip).toBeHidden();
		await link.focus();
		await link.press("Tab");
		await page.keyboard.press("Shift+Tab");
		await expect(tooltip).toHaveText("Copy board link");
		await expect(link).toHaveAttribute("aria-describedby", "canvas-tooltip");
		await link.press("Escape");
		await expect(tooltip).toBeHidden();
		await expect(link).not.toHaveAttribute("aria-describedby");
		await link.press("Shift+Tab");
		const lastAvatar = app.locator(".share-collaborators-avatar-trigger").last();
		await expect(tooltip).toHaveText("baseline-root-4");
		await lastAvatar.press("Enter");
		await expect(app.locator("#share-collaborator-popover")).toBeVisible();
		await expect(tooltip).toBeHidden();
		await avatar.hover();
		await expect(tooltip).toHaveText("baseline-root-0");
		environment.setSession(false);
		await app.locator("#canvas").evaluate(() => window.dispatchEvent(new Event("focus")));
		await expect(app.locator("#canvas-no-access-title")).toHaveText("Please log in to view your cloud notes");
		await expect(tooltip).toBeHidden();
		expect(environment.attempts).toHaveLength(0);
	});
}

test("Home, Invite, Boards, breadcrumbs and collaborator details use modern tooltips instead of native titles", async ({ page, context }) => {
	const document = createOwnDocument();
	document.boardPathIds = [OWN_HOME_ID];
	const environment = await mockBaselineEnvironment(context, document);
	environment.setGrants(OWN_HOME_ID, Array.from({ length: 6 }, (_, index) => ({
		grantId: String(index + 1), workspaceId: "default", scopeRootBoardId: OWN_HOME_ID,
		role: "editor", principalUserId: 100 + index, principalLogin: `baseline-root-${index}`,
		principalAvatarUrl: null, createdAt: "2026-01-01T00:00:00.000Z",
		updatedAt: "2026-01-01T00:00:00.000Z", revokedAt: null,
	})));
	await page.goto(NOTES_ORIGIN);
	const tooltip = page.getByRole("tooltip");
	await expect(page.locator("#share-link-button")).toBeEnabled();
	for (const [selector, label] of [
		["#canvas-home-action", "Go to your Home"],
		["#share-invite-button", "Invite collaborators"],
		["#board-picker-button", "Boards"],
		[".breadcrumbs-current", "Home"],
	] as const) {
		await page.locator(selector).hover();
		await expect(tooltip).toHaveText(label);
		await expectTooltipInside(tooltip);
		await expect(page.locator(selector)).not.toHaveAttribute("title");
	}
	await page.locator(".share-collaborators-overflow").hover();
	await expect(tooltip).toHaveText("1 more collaborator");
	await page.locator(".share-collaborators-avatar-trigger").first().click();
	const username = page.locator("#share-collaborator-username");
	await expect(username).toHaveText("baseline-root-0");
	await username.hover();
	await expect(tooltip).toHaveText("baseline-root-0");
	await expectTooltipInside(tooltip);
	await expect(page.locator("#canvas [title]")).toHaveCount(0);
	await page.keyboard.press("Escape");
	await expect(tooltip).toBeHidden();
	await page.locator('[data-item-id="private-group"]').dblclick();
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home/Child");
	await page.locator(".breadcrumbs-link").hover();
	await expect(tooltip).toHaveText("Home");
	await expectTooltipInside(tooltip);
	expect(environment.attempts).toHaveLength(0);
});

test("focused copy tooltip follows resized frames, safe areas and the visual viewport", async ({ page, context }) => {
	await page.setViewportSize({ width: 800, height: 600 });
	const environment = await mockNotesEnvironment(context, { sharedRole: "viewer" });
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	const link = page.getByRole("button", { name: "Copy board link", exact: true });
	const tooltip = page.getByRole("tooltip");
	await expect(link).toBeEnabled();
	await link.focus();
	await link.press("Shift+Tab");
	await page.keyboard.press("Tab");
	await expect(tooltip).toHaveText("Copy board link");
	await page.setViewportSize({ width: 320, height: 560 });
	expect(await link.locator("svg").boundingBox()).toMatchObject({ width: 16, height: 16 });
	expect(await link.boundingBox()).toMatchObject({ width: 44, height: 44 });
	await expectTooltipInside(tooltip);
	await page.evaluate(() => {
		const canvas = document.querySelector("#canvas");
		const viewport = window.visualViewport;
		if (!(canvas instanceof HTMLElement) || !viewport) throw new Error("Missing canvas viewport.");
		canvas.style.setProperty("--canvas-safe-top", "20px");
		canvas.style.setProperty("--canvas-safe-right", "12px");
		canvas.style.setProperty("--canvas-safe-bottom", "12px");
		canvas.style.setProperty("--canvas-safe-left", "8px");
		Object.defineProperties(viewport, {
			width: { configurable: true, value: 280 },
			height: { configurable: true, value: 400 },
			offsetLeft: { configurable: true, value: 24 },
			offsetTop: { configurable: true, value: 40 },
		});
		viewport.dispatchEvent(new Event("resize"));
	});
	await expect.poll(() => page.locator(".canvas-top-chrome").evaluate(element => element.getBoundingClientRect().top)).toBe(68);
	const geometry = await expectTooltipInside(tooltip);
	await expect(tooltip).toHaveAttribute("data-placement", "below");
	const anchor = await link.evaluate(element => {
		const rect = element.getBoundingClientRect();
		return { bottom: rect.bottom, center: rect.left + rect.width / 2 };
	});
	const width = geometry.rect.right - geometry.rect.left;
	const expectedLeft = Math.max(geometry.bounds.left, Math.min(anchor.center - width / 2, geometry.bounds.right - width));
	expect(geometry.rect.left).toBeCloseTo(expectedLeft, 0);
	expect(geometry.rect.top).toBeCloseTo(anchor.bottom + 14, 1);
	const arrow = await tooltip.evaluate(element =>
		parseFloat(getComputedStyle(element).getPropertyValue("--canvas-tooltip-arrow-x")));
	expect(geometry.rect.left + arrow).toBeCloseTo(anchor.center, 0);
	expect(environment.getCloudWrites()).toHaveLength(0);
});

test("collaborator tooltip flips above a lower anchor and wraps long labels within the canvas", async ({ page, context }) => {
	const document = createOwnDocument();
	document.boardPathIds = [OWN_HOME_ID];
	const environment = await mockBaselineEnvironment(context, document);
	await page.goto(NOTES_ORIGIN);
	const avatar = page.locator(".share-collaborators-avatar-trigger").first();
	await expect(avatar).toHaveAttribute("aria-label", "baseline-root-0");
	const label = "Long collaborator display name ".repeat(20).trim();
	await avatar.evaluate((element, label) => {
		element.setAttribute("aria-label", label);
		const toolbar = element.closest<HTMLElement>(".share-toolbar");
		if (!toolbar) throw new Error("Missing sharing toolbar.");
		toolbar.style.transform = "translateY(100px)";
	}, label);
	await avatar.hover();
	const tooltip = page.getByRole("tooltip");
	await expect(tooltip).toHaveText(label);
	await expect(tooltip).toHaveAttribute("data-placement", "above");
	const geometry = await expectTooltipInside(tooltip);
	const anchorTop = await avatar.evaluate(element => element.getBoundingClientRect().top);
	expect(geometry.rect.bottom).toBeLessThanOrEqual(anchorTop - 5.5);
	expect(geometry.rect.bottom - geometry.rect.top).toBeGreaterThan(30);
	expect(environment.attempts).toHaveLength(0);
});

test("readable viewers can copy links without invitation permission", async ({ page, context }) => {
	const environment = await mockNotesEnvironment(context, { sharedRole: "viewer" });
	await installClipboard(context);
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Company");
	await expect(page.getByRole("button", { name: "Invite collaborators", exact: true })).toBeHidden();
	await page.getByRole("button", { name: "Copy board link", exact: true }).click();
	await expect(page.locator("#canvas-source-status")).toHaveText("Board Company URL copied to clipboard");
	expect(await page.evaluate(() => window.notesCopiedUrls)).toEqual([page.url()]);
	expect(environment.getCloudWrites()).toHaveLength(0);
});

test("clipboard denial reports an error and another click can retry", async ({ page, context }) => {
	await mockNotesEnvironment(context, { ownDocument: createOwnDocument() });
	await installClipboard(context, "fail-first");
	const errors: string[] = [];
	page.on("console", (message) => {
		if (message.type() === "error") errors.push(message.text());
	});
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home/Child");
	const link = page.getByRole("button", { name: "Copy board link", exact: true });
	await link.click();
	await expect(page.locator("#canvas-source-status")).toHaveText("Could not copy board URL to clipboard.");
	await expect(page.locator("#canvas-source-status")).toHaveAttribute("data-tone", "error");
	expect(errors.some(message => message.includes("Failed to copy board URL to clipboard."))).toBe(true);
	expect(await page.evaluate(() => window.notesCopiedUrls)).toEqual([]);
	await link.click();
	await expect(page.locator("#canvas-source-status")).toHaveText("Board Child URL copied to clipboard");
	expect(await page.evaluate(() => window.notesCopiedUrls)).toEqual([page.url()]);
});

for (const transition of ["board", "logout"] as const) {
	test(`late clipboard completion cannot show another scope's confirmation after ${transition}`, async ({ page, context }) => {
		const environment = await mockNotesEnvironment(context, { ownDocument: createOwnDocument() });
		await installClipboard(context, "hold-first");
		await page.goto(NOTES_ORIGIN);
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home/Child");
		await page.getByRole("button", { name: "Copy board link", exact: true }).click();
		await expect.poll(() => page.evaluate(() => typeof window.notesReleaseClipboard)).toBe("function");
		if (transition === "board") {
			await page.getByRole("button", { name: "Go to your Home", exact: true }).click();
			await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
		} else {
			environment.setSession(false);
			await page.evaluate(() => window.dispatchEvent(new Event("focus")));
			await expect(page.locator("#canvas-no-access-title")).toHaveText("Please log in to view your cloud notes");
			await expect(page.getByRole("button", { name: "Copy board link", exact: true })).toBeHidden();
		}
		await page.evaluate(() => {
			if (!window.notesReleaseClipboard) throw new Error("Missing held clipboard operation.");
			window.notesReleaseClipboard();
		});
		await expect.poll(() => page.evaluate(() => window.notesCopiedUrls.length)).toBe(1);
		await expect(page.locator("#canvas-source-status")).not.toContainText("URL copied to clipboard");
		expect(environment.getCloudWrites()).toHaveLength(0);
	});
}
