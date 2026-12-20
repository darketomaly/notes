import { expect, test, type BrowserContext, type FrameLocator, type Locator, type Page } from "@playwright/test";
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

async function openSharing(app: Page | FrameLocator) {
	await app.locator("#share-invite-button").click();
	await expect(app.locator("#share-invite-popover")).toBeVisible();
	await app.locator("#share-invite-popover").evaluate(async popup => {
		await Promise.all(popup.getAnimations().map(animation => animation.finished));
	});
}

async function expectCopyFooter(app: Page | FrameLocator) {
	const geometry = await app.locator(".share-invite-actions").evaluate(footer => {
		const cancel = footer.querySelector("#share-invite-cancel-action");
		const invite = footer.querySelector("#share-invite-submit-action");
		const copy = footer.querySelector("#share-link-button");
		if (!cancel || !invite || !copy) throw new Error("Missing sharing footer actions.");
		const bounds = (element: Element) => {
			const rect = element.getBoundingClientRect();
			return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
		};
		const buttonStyle = (element: Element) => {
			const styles = getComputedStyle(element);
			return [styles.borderColor, styles.borderRadius, styles.padding, styles.backgroundColor,
				styles.color, styles.fontSize, styles.fontWeight];
		};
		return {
			order: Array.from(footer.querySelectorAll("button"), button => button.id),
			gap: parseFloat(getComputedStyle(footer).columnGap),
			footer: bounds(footer), cancel: bounds(cancel), invite: bounds(invite), copy: bounds(copy),
			cancelStyle: buttonStyle(cancel), copyStyle: buttonStyle(copy),
		};
	});
	expect(geometry.order).toEqual(["share-link-button", "share-invite-cancel-action", "share-invite-submit-action"]);
	expect(geometry.copyStyle).toEqual(geometry.cancelStyle);
	expect(geometry.copy.top).toBeCloseTo(geometry.cancel.top, 1);
	expect(geometry.copy.bottom).toBeCloseTo(geometry.cancel.bottom, 1);
	expect(geometry.copy.top).toBeCloseTo(geometry.invite.top, 1);
	expect(geometry.copy.left).toBeCloseTo(geometry.footer.left, 1);
	expect(geometry.cancel.left).toBeGreaterThan(geometry.copy.right);
	expect(geometry.invite.left - geometry.cancel.right).toBeCloseTo(geometry.gap, 1);
	expect(geometry.invite.right).toBeCloseTo(geometry.footer.right, 1);
}

async function expectUnobscuredCopyFeedback(app: Page | FrameLocator) {
	const feedback = app.locator("#canvas-source-status");
	await expect(feedback).toBeVisible();
	await expect(app.locator("#share-invite-popover")).toBeVisible();
	await expect.poll(() => feedback.evaluate(element => getComputedStyle(element).opacity)).toBe("1");
	const paintedOnTop = await feedback.evaluate(element => {
		const popup = document.getElementById("share-invite-popover");
		if (!popup) throw new Error("Missing sharing popup.");
		const rect = element.getBoundingClientRect();
		const popupRect = popup.getBoundingClientRect();
		const left = Math.max(rect.left, popupRect.left);
		const top = Math.max(rect.top, popupRect.top);
		const right = Math.min(rect.right, popupRect.right);
		const bottom = Math.min(rect.bottom, popupRect.bottom);
		const overlaps = left < right && top < bottom;
		const x = overlaps ? (left + right) / 2 : (rect.left + rect.right) / 2;
		const y = overlaps ? (top + bottom) / 2 : (rect.top + rect.bottom) / 2;
		const pointerEvents = element.style.pointerEvents;
		try {
			// Enable hit-testing only to inspect the actual paint order.
			element.style.pointerEvents = "auto";
			return document.elementFromPoint(x, y) === element;
		} finally {
			element.style.pointerEvents = pointerEvents;
		}
	});
	expect(paintedOnTop).toBe(true);
	await expect(feedback).toHaveCSS("pointer-events", "none");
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
		await expect(app.locator("#share-toolbar #share-link-button")).toHaveCount(0);
		await expect(link).toBeHidden();
		await openSharing(app);
		await expect(link).toBeEnabled();
		await expectCopyFooter(app);
		expect(await link.evaluate(element => element.closest("#share-invite-popover")?.id)).toBe("share-invite-popover");
		const homeUrl = await app.locator("#canvas").evaluate(() => window.location.href);
		await link.dblclick();
		await expect(app.locator("#canvas-source-status")).toHaveText("Board Home URL copied to clipboard");
		await expectUnobscuredCopyFeedback(app);
		expect(await app.locator("#canvas").evaluate(() => window.notesCopiedUrls)).toEqual([homeUrl, homeUrl]);
		await expect(app.locator("#canvas-items-layer > .item")).toHaveCount(2);
		await app.locator('[data-item-id="private-group"]').dblclick();
		await expect(app.locator("#board-breadcrumbs")).toHaveText("Home/Child");
		const childUrl = await app.locator("#canvas").evaluate(() => window.location.href);
		expect(new URL(childUrl).searchParams.get("board")).toBe("own-child");
		expect(childUrl).not.toBe(homeUrl);
		await openSharing(app);
		await link.focus();
		await link.press("Enter");
		await expect(app.locator("#canvas-source-status")).toHaveText("Board Child URL copied to clipboard");
		await expect(app.locator("#canvas-source-status")).toHaveAttribute("data-tone", "success");
		await expectUnobscuredCopyFeedback(app);
		expect(await app.locator("#canvas").evaluate(() => window.notesCopiedUrls.at(-1))).toBe(childUrl);
		await expect(app.locator("#canvas-items-layer > .item")).toHaveCount(0);
		expect(environment.getCloudWrites()).toHaveLength(0);
	});

	test(`sharing and submenu link tooltips share styling and clear with scope (${embedded ? "iframe" : "standalone"})`, async ({ page, context }) => {
		const document = createOwnDocument();
		document.boardPathIds = [OWN_HOME_ID];
		const environment = await mockBaselineEnvironment(context, document);
		await page.goto(embedded ? `${HOST_ORIGIN}/tools/note` : NOTES_ORIGIN);
		const app = embedded ? page.frameLocator("iframe") : page;
		const avatar = app.getByRole("button", { name: "baseline-root-0", exact: true });
		const link = app.getByRole("button", { name: "Copy board link", exact: true });
		const invite = app.locator("#share-invite-button");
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
		await invite.hover();
		await expect(tooltip).toHaveText("Invite collaborators");
		const inviteGeometry = await expectTooltipInside(tooltip);
		const inviteBottom = await invite.evaluate(element => element.getBoundingClientRect().bottom);
		expect(inviteGeometry.rect.top).toBeCloseTo(inviteBottom + 14, 1);
		await openSharing(app);
		await link.hover();
		expect(await link.locator("svg").boundingBox()).toMatchObject({ width: 16, height: 16 });
		const cancel = await app.locator("#share-invite-cancel-action").boundingBox();
		expect((await link.boundingBox())?.height).toBeCloseTo(cancel?.height ?? 0, 1);
		await expect(tooltip).toHaveText("Copy board link");
		expect(await link.getAttribute("title")).toBeNull();
		const linkGeometry = await expectTooltipInside(tooltip);
		const linkTop = await link.evaluate(element => element.getBoundingClientRect().top);
		await expect(tooltip).toHaveAttribute("data-placement", "above");
		expect(linkGeometry.rect.bottom).toBeCloseTo(linkTop - 6, 1);
		expect(await tooltip.evaluate(element => {
			const styles = getComputedStyle(element);
			return [styles.backgroundColor, styles.color, styles.borderColor, styles.borderRadius, styles.fontSize, styles.boxShadow];
		})).toEqual(avatarStyle);
		await app.locator("#share-invite-cancel-action").click();
		await page.mouse.move(0, 0);
		await expect(tooltip).toBeHidden();
		await invite.focus();
		await invite.press("Tab");
		await page.keyboard.press("Shift+Tab");
		await expect(tooltip).toHaveText("Invite collaborators");
		await expect(invite).toHaveAttribute("aria-describedby", "canvas-tooltip");
		await invite.press("Escape");
		await expect(tooltip).toBeHidden();
		await expect(invite).not.toHaveAttribute("aria-describedby");
		await invite.press("Shift+Tab");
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

test.describe("compact sharing footer", () => {
	test.use({ viewport: { width: 320, height: 480 }, isMobile: true, hasTouch: true });

	test("Copy shares the footer row and visible feedback without losing touch targets or access cleanup", async ({ page, context }) => {
		const document = createOwnDocument();
		document.boardPathIds = [OWN_HOME_ID];
		const environment = await mockNotesEnvironment(context, { ownDocument: document });
		await installClipboard(context);
		await page.goto(NOTES_ORIGIN);
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
		await openSharing(page);
		const copy = page.locator("#share-link-button");
		await expect.poll(async () => (await copy.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
		await expectCopyFooter(page);
		await copy.tap();
		await expect(page.locator("#canvas-source-status")).toHaveText("Board Home URL copied to clipboard");
		await expectUnobscuredCopyFeedback(page);
		expect(await page.evaluate(() => window.notesCopiedUrls)).toEqual([page.url()]);
		expect(environment.getCloudWrites()).toHaveLength(0);
		environment.setSession(false);
		await page.evaluate(() => window.dispatchEvent(new Event("focus")));
		await expect(page.locator("#canvas-no-access-title")).toHaveText("Please log in to view your cloud notes");
		await expect(page.locator("#canvas-source-status")).toBeHidden();
	});
});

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
	await openSharing(page);
	await expect(link).toBeEnabled();
	await link.focus();
	await link.press("Shift+Tab");
	await page.keyboard.press("Tab");
	await expect(tooltip).toHaveText("Copy board link");
	await page.setViewportSize({ width: 320, height: 560 });
	expect(await link.locator("svg").boundingBox()).toMatchObject({ width: 16, height: 16 });
	expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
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
	await expect(tooltip).toHaveAttribute("data-placement", "above");
	const anchor = await link.evaluate(element => {
		const rect = element.getBoundingClientRect();
		return { top: rect.top, center: rect.left + rect.width / 2 };
	});
	const width = geometry.rect.right - geometry.rect.left;
	const expectedLeft = Math.max(geometry.bounds.left, Math.min(anchor.center - width / 2, geometry.bounds.right - width));
	expect(geometry.rect.left).toBeCloseTo(expectedLeft, 0);
	expect(geometry.rect.bottom).toBeCloseTo(anchor.top - 6, 1);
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

for (const role of ["viewer", "editor"] as const) {
	test(`readable shared ${role}s can copy from the submenu without invitation permission`, async ({ page, context }) => {
		const environment = await mockNotesEnvironment(context, { sharedRole: role });
		let invites = 0;
		let suggestions = 0;
		page.on("request", request => {
			if (request.method() === "POST" && request.url().includes("/v1/notes/share/grants")) invites++;
			if (request.url().includes("/v1/notes/share/user-suggestions")) suggestions++;
		});
		await installClipboard(context);
		await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Company");
		await expect(page.getByRole("button", { name: "Invite collaborators", exact: true })).toBeHidden();
		await expect(page.getByRole("button", { name: "Share board", exact: true })).toBeEnabled();
		await openSharing(page);
		await expect(page.locator("#share-invite-title")).toHaveText("Share board");
		await expect(page.locator("[data-share-invite-fields]")).toBeHidden();
		await expect(page.locator("#share-invite-input")).toBeDisabled();
		await expect(page.locator("#share-invite-submit-action")).toBeHidden();
		await expect(page.locator("#share-invite-submit-action")).toBeDisabled();
		await page.locator("#share-invite-submit-action").dispatchEvent("click");
		await page.getByRole("button", { name: "Copy board link", exact: true }).click();
		await expect(page.locator("#canvas-source-status")).toHaveText("Board Company URL copied to clipboard");
		expect(await page.evaluate(() => window.notesCopiedUrls)).toEqual([page.url()]);
		expect(environment.getCloudWrites()).toHaveLength(0);
		expect(invites).toBe(0);
		expect(suggestions).toBe(0);
		await page.keyboard.press("Escape");
		await expect(page.locator("#share-invite-popover")).toBeHidden();
	});
}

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
	await openSharing(page);
	await link.click();
	await expect(page.locator("#canvas-source-status")).toHaveText("Could not copy board URL to clipboard.");
	await expect(page.locator("#canvas-source-status")).toHaveAttribute("data-tone", "error");
	await expectUnobscuredCopyFeedback(page);
	expect(errors.some(message => message.includes("Failed to copy board URL to clipboard."))).toBe(true);
	expect(await page.evaluate(() => window.notesCopiedUrls)).toEqual([]);
	await link.click();
	await expect(page.locator("#canvas-source-status")).toHaveText("Board Child URL copied to clipboard");
	await expectUnobscuredCopyFeedback(page);
	expect(await page.evaluate(() => window.notesCopiedUrls)).toEqual([page.url()]);
});

for (const transition of ["board", "logout"] as const) {
	test(`late clipboard completion cannot show another scope's confirmation after ${transition}`, async ({ page, context }) => {
		const environment = await mockNotesEnvironment(context, { ownDocument: createOwnDocument() });
		await installClipboard(context, "hold-first");
		await page.goto(NOTES_ORIGIN);
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home/Child");
		await openSharing(page);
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
