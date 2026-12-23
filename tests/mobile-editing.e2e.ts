import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { createBaselineDocument } from "./fixtures/baseline-document";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { installBaselineProbe, readBaselineProbe } from "./fixtures/baseline-probe";
import { mockNotesEnvironment, NOTES_ORIGIN, SHARED_QUERY } from "./fixtures/notes-environment";
import { simulateKeyboard } from "./fixtures/keyboard-viewport";

type EditorKind = "note" | "group" | "organizer";

async function openEditors(
	context: BrowserContext,
	page: Page,
	noteHtml = "Editable note.",
	group = { title: "Group", width: 150 },
	zoom = 1,
) {
	const document = createBaselineDocument();
	if (!document.camera) throw new Error("The editing fixture must include a camera.");
	document.camera.zoom = zoom;
	document.rootBoard.items[0] = {
		id: "keyboard-note", type: "note", x: 50, y: 300, width: 220, height: 90,
		htmlContent: noteHtml, typingBold: false,
	};
	document.rootBoard.items.push({
		id: "keyboard-group", type: "group", title: group.title, x: 50, y: 420, width: group.width,
		board: { id: "keyboard-child", title: group.title, items: [], connections: [] },
	}, {
		id: "keyboard-organizer", type: "organizer", title: "Organizer", x: 50, y: 520, width: 220, height: 120,
	});
	const environment = await mockBaselineEnvironment(context, document);
	await installBaselineProbe(context);
	await page.clock.install();
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator(".item")).toHaveCount(3);
	await page.mouse.move(340, 640);
	await page.mouse.down({ button: "middle" });
	await page.mouse.move(360, 650);
	await page.mouse.up({ button: "middle" });
	await page.clock.runFor(120);
	await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
	return environment;
}

async function beginEditing(page: Page, kind: EditorKind) {
	if (kind === "note") {
		await page.locator(".note").tap();
		await page.clock.runFor(100);
		await page.locator(".note").tap();
	} else {
		await page.locator(`.${kind}-item`).tap();
		await page.locator('[data-canvas-action="actions"]').tap();
		await page.locator(`#rename-${kind}-action`).tap();
	}
	const editor = page.locator(kind === "note" ? ".note-editor" : `.${kind}-item input`);
	await expect(editor).toBeFocused();
	await expect(page.locator("#editing-done-action")).toBeVisible();
	return editor;
}

async function view(page: Page) {
	return page.evaluate(() => ({
		transform: document.getElementById("canvas-items-layer")?.style.transform,
		preference: sessionStorage.getItem("notes.canvas.camera.session.v1"),
		geometry: [...document.querySelectorAll<HTMLElement>(".item")].map(item => ({
			transform: item.style.transform, width: item.style.width, height: item.style.height,
		})),
		url: location.href,
	}));
}

async function assertReachable(page: Page, locator: Locator, height: number) {
	const box = await locator.boundingBox();
	if (!box) throw new Error("Missing editing control.");
	expect(box.x).toBeGreaterThanOrEqual(0);
	expect(box.y).toBeGreaterThanOrEqual(0);
	expect(box.width).toBeGreaterThanOrEqual(44);
	expect(box.height).toBeGreaterThanOrEqual(44);
	expect(box.x + box.width).toBeLessThanOrEqual((page.viewportSize()?.width ?? 0) + 1);
	expect(box.y + box.height).toBeLessThanOrEqual(height + 1);
}

test.describe("native mobile editing", () => {
	test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
	for (const kind of ["note", "group", "organizer"] as const) {
		test(`${kind} Done reveals the simulated-keyboard caret and flushes once without saving the reveal`, async ({ context, page }) => {
			const environment = await openEditors(context, page);
			const before = await view(page);
			const editor = await beginEditing(page, kind);
			const original = await editor.elementHandle();
			await simulateKeyboard(page, 300);
			await page.clock.runFor(100);
			await assertReachable(page, page.locator("#editing-done-action"), 300);
			expect(await editor.evaluate(element => parseFloat(getComputedStyle(element).fontSize))).toBeGreaterThanOrEqual(16);
			const box = await editor.boundingBox();
			if (!box) throw new Error("Missing editor.");
			expect(box.y).toBeGreaterThanOrEqual(0);
			expect(box.y + box.height).toBeLessThanOrEqual(300);
			expect((await view(page)).transform).not.toBe(before.transform);
			expect((await view(page)).preference).toBe(before.preference);
			expect((await view(page)).geometry).toEqual(before.geometry);
			expect(environment.attempts).toHaveLength(0);
			expect((await readBaselineProbe(page)).broadcasts).toBe(0);
			await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
			await editor.fill(`Updated ${kind}`);
			await page.clock.runFor(100);
			await page.locator("#editing-done-action").tap();
			await expect(editor).not.toBeFocused();
			await expect.poll(() => environment.attempts.map(attempt => attempt.outcome)).toEqual(["committed"]);
			await page.clock.runFor(2_000);
			expect(environment.attempts).toHaveLength(1);
			const stored = environment.getDocument();
			expect(stored.camera).toEqual({ x: 20, y: 10, zoom: 1 });
			expect(stored.rootBoard.items.find(item => item.type === kind)).toMatchObject(
				kind === "note" ? { htmlContent: "Updated note" } : { title: `Updated ${kind}` },
			);
			if (kind === "group") expect(stored.rootBoard.items.find(item => item.type === "group"))
				.toMatchObject({ board: { title: "Updated group" } });
			expect(await editor.evaluate((element, original) => element === original, original)).toBe(true);
			await simulateKeyboard(page, 844);
			await page.clock.runFor(100);
			expect(await view(page)).toEqual(before);
			await expect(page.locator(".canvas-action-toolbar")).toBeVisible();
		});

	}

	for (const kind of ["note", "group", "organizer"] as const) {
		test(`${kind} Done and Bold cannot commit native provisional IME text`, async ({ context, page }) => {
			const environment = await openEditors(context, page);
			const editor = await beginEditing(page, kind);
			await editor.fill("Committed");
			await page.clock.runFor(450);
			await expect.poll(() => environment.attempts.map(attempt => attempt.outcome)).toEqual(["committed"]);
			await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
			await editor.press("Control+a");
			const ime = await context.newCDPSession(page);
			try {
				await ime.send("Input.imeSetComposition", { text: "\u65e5\u672c", selectionStart: 2, selectionEnd: 2 });
				await simulateKeyboard(page, 260);
				await page.clock.runFor(2_500);
				await expect(page.locator("#editing-done-action")).toBeDisabled();
				await page.locator("#editing-done-action").dispatchEvent("click");
				if (kind === "note") {
					await expect(page.locator("#bold-action")).toBeDisabled();
					await page.locator("#bold-action").dispatchEvent("click");
				}
				await expect(editor).toBeFocused();
				expect(environment.attempts).toHaveLength(1);
				expect(environment.getDocument().rootBoard.items.find(item => item.type === kind))
					.toMatchObject(kind === "note" ? { htmlContent: "Committed" } : { title: "Committed" });
				await ime.send("Input.insertText", { text: "\u65e5\u672c\u8a9e" });
				await expect(page.locator("#editing-done-action")).toBeEnabled();
				await page.clock.runFor(449);
				expect(environment.attempts).toHaveLength(1);
				await page.locator("#editing-done-action").tap();
				await expect.poll(() => environment.attempts.map(attempt => attempt.outcome)).toEqual(["committed", "committed"]);
				expect(environment.getDocument().rootBoard.items.find(item => item.type === kind))
					.toMatchObject(kind === "note" ? { htmlContent: "\u65e5\u672c\u8a9e" } : { title: "\u65e5\u672c\u8a9e" });
			} finally {
				await ime.detach();
			}
		});
	}

	test("native selection, Bold and text undo survive viewport offsets, rotation and Done", async ({ context, page }) => {
		const environment = await openEditors(context, page);
		const editor = await beginEditing(page, "note");
		await simulateKeyboard(page, 240, 20);
		await page.clock.runFor(100);
		await editor.press("Control+a");
		await page.locator("#bold-action").tap();
		await expect(editor).toBeFocused();
		await expect(editor.locator("b, strong")).toHaveText("Editable note.");
		expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("Editable note.");
		await editor.press("Control+z");
		await expect(editor).toHaveText("Editable note.");
		await expect(editor.locator("b, strong")).toHaveCount(0);
		await expect(editor).toBeFocused();
		await page.setViewportSize({ width: 844, height: 390 });
		await simulateKeyboard(page, 160);
		await page.clock.runFor(100);
		await assertReachable(page, page.locator("#editing-done-action"), 160);
		await assertReachable(page, page.locator("#bold-action"), 160);
		await page.locator("#editing-done-action").tap();
		await page.clock.runFor(2_000);
		await expect(page.locator(".item")).toHaveCount(3);
		expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: "Editable note." });
		expect(environment.getDocument().camera).toEqual({ x: 20, y: 10, zoom: 1 });
	});

	test("keyboard-focused continuous input retains the exact scheduling bound and restores the view on keyboard close", async ({ context, page }) => {
		const environment = await openEditors(context, page);
		const before = await view(page);
		const editor = await beginEditing(page, "note");
		await simulateKeyboard(page, 260);
		await page.clock.runFor(100);
		const start = await page.evaluate(() => performance.now());
		for (let input = 1; input <= 10; input++) {
			await editor.fill(`Keyboard input ${input}`);
			if (input < 10) await page.clock.runFor(200);
		}
		await page.clock.runFor(199);
		expect(environment.attempts).toHaveLength(0);
		await page.clock.runFor(1);
		await expect.poll(() => environment.attempts.map(attempt => attempt.outcome)).toEqual(["committed"]);
		await page.clock.runFor(100);
		await expect(editor).toBeFocused();
		const probe = await readBaselineProbe(page);
		expect(probe.requests.find(request => request.method === "PUT")?.start).toBe(start + 2_000);
		const caret = await editor.evaluate(element => {
			const selection = getSelection();
			if (!selection?.rangeCount) throw new Error("Missing native caret.");
			const range = selection.getRangeAt(0).cloneRange();
			range.collapse(false);
			return {
				bottom: range.getBoundingClientRect().bottom,
				footer: document.querySelector(".canvas-chrome-footer")?.getBoundingClientRect().top,
				retained: document.activeElement === element,
			};
		});
		expect(caret.bottom).toBeLessThanOrEqual((caret.footer ?? 0) - 6 + 1);
		expect(caret.retained).toBe(true);
		expect(environment.getDocument().camera).toEqual({ x: 20, y: 10, zoom: 1 });
		await simulateKeyboard(page, 844);
		await page.clock.runFor(100);
		await expect(editor).toBeFocused();
		expect((await view(page)).transform).toBe(before.transform);
		expect((await view(page)).preference).toBe(before.preference);
		await page.locator("#editing-done-action").tap();
		await page.clock.runFor(2_000);
		expect(environment.attempts).toHaveLength(1);
	});

	test("a wide title keeps native End and Home carets reachable without saving a view change", async ({ context, page }) => {
		const environment = await openEditors(context, page, "Editable note.", { title: "W".repeat(120), width: 600 });
		const editor = await beginEditing(page, "group");
		const before = await view(page);
		await simulateKeyboard(page, 300);
		await page.clock.runFor(100);
		await editor.press("End");
		await page.clock.runFor(100);
		const end = await editor.boundingBox();
		if (!end) throw new Error("Missing wide native title bounds.");
		expect(end.width).toBeGreaterThan(500);
		expect(end.x + end.width).toBeLessThanOrEqual(384);
		await editor.press("Home");
		await page.clock.runFor(100);
		const caret = await editor.evaluate(element => {
			if (!(element instanceof HTMLInputElement)) throw new Error("Missing native title input.");
			return { selection: element.selectionStart, scroll: element.scrollLeft, left: element.getBoundingClientRect().left };
		});
		expect(caret.selection).toBe(0);
		expect(caret.scroll).toBe(0);
		expect(caret.left).toBeGreaterThanOrEqual(8);
		await expect(editor).toBeFocused();
		expect((await view(page)).geometry).toEqual(before.geometry);
		expect((await view(page)).preference).toBe(before.preference);
		expect(environment.attempts).toHaveLength(0);
	});

	test("keyboard reveal keeps the full native caret above controls at 200% canvas zoom", async ({ context, page }) => {
		const environment = await openEditors(context, page, "Editable note.", { title: "Group", width: 150 }, 2);
		const before = await view(page);
		const editor = await beginEditing(page, "note");
		await simulateKeyboard(page, 300);
		await page.clock.runFor(100);
		await editor.press("End");
		await page.clock.runFor(100);
		const caret = await editor.evaluate(() => {
			const selection = getSelection();
			if (!selection?.rangeCount) throw new Error("Missing zoomed native caret.");
			const range = selection.getRangeAt(0).cloneRange();
			range.collapse(false);
			const rect = range.getBoundingClientRect();
			return { top: rect.top, bottom: rect.bottom, height: rect.height,
				footer: document.querySelector(".canvas-chrome-footer")?.getBoundingClientRect().top };
		});
		expect(caret.height).toBeGreaterThan(25);
		expect(caret.top).toBeGreaterThanOrEqual(8);
		expect(caret.bottom).toBeLessThanOrEqual((caret.footer ?? 0) - 6 + 1);
		expect(await page.evaluate(() => {
			const canvas = document.getElementById("canvas");
			if (!canvas) throw new Error("Missing native editor canvas.");
			return [canvas, document.body, document.documentElement].map(element => ({
				x: element.scrollLeft, y: element.scrollTop,
			}));
		})).toEqual([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }]);
		await assertReachable(page, page.locator("#editing-done-action"), 300);
		await expect(editor).toBeFocused();
		expect((await view(page)).preference).toBe(before.preference);
		expect((await view(page)).geometry).toEqual(before.geometry);
		expect(environment.attempts).toHaveLength(0);
	});

	test("native focused-note swipes scroll without panning the keyboard preview or saving, and Done retains that scroll", async ({ context, page }) => {
		const environment = await openEditors(context, page, Array.from({ length: 40 }, (_, line) => `<div>Line ${line}</div>`).join(""));
		const before = await view(page);
		const editor = await beginEditing(page, "note");
		await simulateKeyboard(page, 300);
		await page.clock.runFor(100);
		const preview = (await view(page)).transform;
		const box = await editor.boundingBox();
		if (!box) throw new Error("Missing native scroll bounds.");
		const cdp = await context.newCDPSession(page);
		const contact = async (type: "touchStart" | "touchMove" | "touchEnd", y = 0) => {
			await page.evaluate(type => {
				Reflect.set(window, "keyboardTouchDelivery", new Promise<void>(resolve => {
					document.addEventListener(type.toLowerCase(), () => resolve(), { once: true, passive: true });
				}));
			}, type);
			await cdp.send("Input.dispatchTouchEvent", {
				type, touchPoints: type === "touchEnd" ? [] : [{ id: 12, x: box.x + box.width - 25, y }],
			});
			await page.evaluate(async () => {
				await Reflect.get(window, "keyboardTouchDelivery");
				Reflect.deleteProperty(window, "keyboardTouchDelivery");
			});
			await page.clock.runFor(32);
		};
		try {
			await editor.evaluate(element => {
				Reflect.set(element, "keyboardScrollEnd", new Promise<void>(resolve => {
					element.addEventListener("scrollend", () => resolve(), { once: true });
				}));
			});
			await contact("touchStart", box.y + box.height - 10);
			await contact("touchMove", box.y + box.height - 50);
			await contact("touchEnd");
			await editor.evaluate(async element => {
				await Reflect.get(element, "keyboardScrollEnd");
				Reflect.deleteProperty(element, "keyboardScrollEnd");
			});
			await expect.poll(() => editor.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
			expect((await view(page)).transform).toBe(preview);
			expect(environment.attempts).toHaveLength(0);
			expect((await readBaselineProbe(page)).broadcasts).toBe(0);
			const scrolled = await editor.evaluate(element => element.scrollTop);
			await page.locator("#editing-done-action").tap();
			await page.clock.runFor(100);
			await expect(editor).toHaveAttribute("contenteditable", "false");
			expect(await editor.evaluate(element => element.scrollTop)).toBeGreaterThanOrEqual(scrolled);
			expect((await view(page)).transform).toBe(before.transform);
			expect((await view(page)).preference).toBe(before.preference);
			expect(environment.attempts).toHaveLength(0);
		} finally { if (!page.isClosed()) await cdp.detach(); }
	});

	test("logout clears the active keyboard preview and controls without saving private content", async ({ context, page }) => {
		const environment = await openEditors(context, page);
		await beginEditing(page, "note");
		await simulateKeyboard(page, 260);
		await page.clock.runFor(100);
		await expect(page.locator("#editing-done-action")).toBeVisible();
		environment.setSession(false);
		await page.clock.runFor(6_000);
		await expect(page.locator("#canvas-no-access-title")).toHaveText("Please log in to view your cloud notes");
		await expect(page.locator(".item")).toHaveCount(0);
		await expect(page.locator("#editing-done-action")).toBeHidden();
		expect(await page.locator("#canvas").evaluate(element =>
			element.classList.contains("canvas-editing-docked") || element.classList.contains("canvas-editing-keyboard"))).toBe(false);
		expect(environment.attempts).toHaveLength(0);
	});

	test("read-only access exposes no Done or mutable editor", async ({ context, page }) => {
		const environment = await mockNotesEnvironment(context, { sharedRole: "viewer" });
		await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
		await expect(page.locator(".note-editor")).toHaveText("Shared company note");
		await page.locator(".note").tap();
		await page.locator(".note").tap();
		await simulateKeyboard(page, 240);
		await expect(page.locator("#editing-done-action")).toBeHidden();
		await expect(page.locator(".note-editor")).toHaveAttribute("contenteditable", "false");
		expect(environment.getCloudWrites()).toHaveLength(0);
	});
});

test.describe("desktop editing layout transitions", () => {
	test.use({ viewport: { width: 1200, height: 900 }, isMobile: false, hasTouch: false });
	for (const locked of [false, true]) {
		test(`${locked ? "locked-height scrolling never pushes" : "native text undo leaves displacement for canvas undo"} in nearby notes`, async ({ context, page }) => {
			const fixture = createBaselineDocument();
			fixture.rootBoard.items = [
				{ id: "growing", type: "note", x: 50, y: 120, width: 240, height: locked ? 90 : undefined, htmlContent: "Short", typingBold: false },
				{ id: "below", type: "note", x: 50, y: 230, width: 240, htmlContent: "Below", typingBold: false },
			];
			const environment = await mockBaselineEnvironment(context, fixture);
			await page.clock.install();
			await page.goto(NOTES_ORIGIN);
			await expect(page.locator(".item")).toHaveCount(2);
			await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
			const note = page.locator('[data-item-id="growing"]');
			const editor = note.locator(".note-editor");
			const below = page.locator('[data-item-id="below"]');
			const readY = () => below.evaluate(element => parseFloat(element.style.top));
			const initialY = await readY();
			await note.dblclick();
			await editor.press("Control+End");
			expect(await editor.evaluate(() => document.execCommand("insertHTML", false, "<div>Additional line</div>".repeat(8)))).toBe(true);
			const pushedY = await readY();
			if (locked) {
				expect(pushedY).toBe(initialY);
				expect(await note.evaluate(element => {
					if (!(element instanceof HTMLElement)) throw new Error("Missing locked note.");
					return element.offsetHeight;
				})).toBe(90);
				expect(await editor.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
			} else expect(pushedY).toBeGreaterThan(initialY);
			await editor.press("Control+z");
			await expect(editor).toHaveText("Short");
			expect(await readY()).toBe(pushedY);
			if (locked) {
				await editor.blur();
				await expect(page.locator('[data-canvas-action="undo"]')).toBeDisabled();
			} else {
				await page.locator("#canvas-home-action").press("Control+z");
				await expect(editor).toHaveText("Short");
				expect(await readY()).toBe(initialY);
				await page.locator("#canvas-home-action").press("Control+Shift+z");
				await expect(editor).toHaveText("Short");
				expect(await readY()).toBe(pushedY);
			}
			await page.clock.runFor(450);
			await expect.poll(() => environment.getDocument().rootBoard.items.find(item => item.id === "below")?.y).toBe(pushedY);
		});
	}

	test("a focused desktop editor retains its baseline across height-only compact transitions", async ({ context, page }) => {
		const environment = await openEditors(context, page);
		const before = await view(page);
		const editor = page.locator(".note-editor");
		await editor.dblclick();
		await expect(editor).toBeFocused();
		await expect(page.locator("#editing-done-action")).toBeHidden();
		for (let transition = 0; transition < 2; transition++) {
			await page.setViewportSize({ width: 1200, height: 480 });
			await page.clock.runFor(100);
			await expect(page.locator("#canvas")).toHaveClass(/canvas-editing-docked/);
			await expect(page.locator("#canvas")).toHaveClass(/canvas-editing-keyboard/);
			await expect(page.locator("#editing-done-action")).toBeVisible();
			await expect(editor).toBeFocused();
			await page.setViewportSize({ width: 1200, height: 900 });
			await page.clock.runFor(100);
			await expect(page.locator("#canvas")).not.toHaveClass(/canvas-editing-docked|canvas-editing-keyboard/);
			await expect(page.locator("#editing-done-action")).toBeHidden();
			await expect(editor).toBeFocused();
		}
		expect(await view(page)).toEqual(before);
		expect(environment.attempts).toHaveLength(0);
		expect((await readBaselineProbe(page)).broadcasts).toBe(0);
	});
});

for (const profile of [
	{ name: "PC compact", viewport: { width: 720, height: 900 }, isMobile: false, hasTouch: false },
	{ name: "mobile", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
]) {
	test.describe(`note editing history ${profile.name}`, () => {
		test.use({ viewport: profile.viewport, isMobile: profile.isMobile, hasTouch: profile.hasTouch });
		for (const zoom of [0.5, 1, 2]) {
			test(`auto-growing notes push branched chains and organizers with saved undo/redo at ${zoom * 100}%`, async ({ context, page }) => {
				const fixture = createBaselineDocument();
				fixture.camera = { x: 0, y: 0, zoom };
				fixture.rootBoard.items = [
					{ id: "growing", type: "note", x: 20, y: 100, width: 240, htmlContent: "Short", typingBold: false },
					{ id: "left", type: "note", x: 20, y: 160, width: 170, htmlContent: "Left", typingBold: false },
					{ id: "right", type: "note", x: 210, y: 160, width: 170, htmlContent: "Right", typingBold: false },
					{ id: "bridge", type: "note", x: 110, y: 225, width: 240, htmlContent: "Bridge", typingBold: false },
					{ id: "pushed-organizer", type: "organizer", x: 20, y: 290, width: 240, height: 120, title: "Organizer" },
					{ id: "pushed-child", type: "note", x: 30, y: 338, width: 220, htmlContent: "Child", typingBold: false, parentOrganizerId: "pushed-organizer" },
					{ id: "beside", type: "note", x: 500, y: 160, width: 170, htmlContent: "Beside", typingBold: false },
					{ id: "above", type: "note", x: 20, y: 40, width: 170, htmlContent: "Above", typingBold: false },
				];
				fixture.rootBoard.connections = [{ id: "growth-edge", fromItemId: "growing", toItemId: "bridge" }];
				const environment = await mockBaselineEnvironment(context, fixture);
				await page.clock.install();
				await page.goto(NOTES_ORIGIN);
				await expect(page.locator(".item")).toHaveCount(8);
				await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
				const layout = () => page.locator(".item").evaluateAll(elements => Object.fromEntries(elements.map(element => {
					if (!(element instanceof HTMLElement)) throw new Error("Missing item geometry.");
					return [element.dataset.itemId, {
						x: parseFloat(element.style.left), y: parseFloat(element.style.top),
						width: element.offsetWidth, height: element.offsetHeight,
					}];
				})));
				const before = await layout();
				const note = page.locator('[data-item-id="growing"]');
				const editor = note.locator(".note-editor");
				const original = await editor.elementHandle();
				const edge = page.locator(".connection-line");
				const initialEdge = await edge.getAttribute("y2");
				if (profile.hasTouch) {
					await note.tap();
					await page.clock.runFor(100);
					await note.tap();
				} else await note.dblclick();
				await expect(editor).toBeFocused();
				await editor.press("Control+End");
				// Insert real native line breaks rather than replacing editor HTML.
				for (let line = 0; line < 8; line++) {
					await editor.press("Enter");
					await page.keyboard.insertText(`Growing line ${line}`);
				}
				await expect(editor).toBeFocused();
				expect(await editor.evaluate((element, original) => element === original, original)).toBe(true);
				const grown = await layout();
				const gap = (upper: string, lower: string) => grown[lower].y - grown[upper].y - grown[upper].height;
				expect(gap("growing", "left")).toBeGreaterThanOrEqual(12);
				expect(gap("growing", "right")).toBeGreaterThanOrEqual(12);
				expect(gap("left", "bridge")).toBeGreaterThanOrEqual(12);
				expect(gap("right", "bridge")).toBeGreaterThanOrEqual(12);
				expect(gap("bridge", "pushed-organizer")).toBeGreaterThanOrEqual(12);
				for (const id of ["left", "right", "bridge", "pushed-organizer", "pushed-child"]) {
					expect(grown[id].y).toBeGreaterThan(before[id].y);
					expect(grown[id].x).toBe(before[id].x);
				}
				expect(grown["pushed-child"].y - grown["pushed-organizer"].y)
					.toBe(before["pushed-child"].y - before["pushed-organizer"].y);
				expect(grown.beside).toEqual(before.beside);
				expect(grown.above).toEqual(before.above);
				expect(await edge.getAttribute("y2")).not.toBe(initialEdge);
				expect(await page.locator(".connection-hit-area").getAttribute("y2")).toBe(await edge.getAttribute("y2"));
				await page.clock.runFor(450);
				await expect.poll(() => environment.getDocument().rootBoard.items.find(item => item.id === "bridge")?.y).toBe(grown.bridge.y);
				expect(environment.getDocument().camera).toEqual(fixture.camera);
				await editor.blur();
				const html = await editor.innerHTML();
				await page.locator('[data-canvas-action="undo"]').click();
				await expect(editor).toHaveText("Short");
				expect(await layout()).toEqual(before);
				await expect(page.locator('[data-canvas-action="undo"]')).toBeDisabled();
				await page.clock.runFor(450);
				await expect.poll(() => environment.getDocument().rootBoard.items.find(item => item.id === "bridge")?.y).toBe(before.bridge.y);
				await page.locator('[data-canvas-action="redo"]').click();
				expect(await editor.innerHTML()).toBe(html);
				expect(await layout()).toEqual(grown);
				await page.clock.runFor(450);
				await expect.poll(() => environment.getDocument().rootBoard.items.find(item => item.id === "bridge")?.y).toBe(grown.bridge.y);
				await page.reload();
				await expect(page.locator(".item")).toHaveCount(8);
				expect(await layout()).toEqual(grown);
				expect(await editor.innerHTML()).toBe(html);
			});
		}

		test("pasted new-note content survives edit and creation undo/redo plus reload", async ({ context, page }) => {
			const environment = await openEditors(context, page, "Original");
			await page.locator('[data-canvas-action="add"]').click();
			await page.locator("#create-note-action").click();
			const editor = page.locator(".note-editor").last();
			await expect(editor).toBeFocused();
			// Browser editing command exercises rich paste without changing the shared system clipboard.
			expect(await editor.evaluate(() => document.execCommand("insertHTML", false,
				"<b>Pasted clipboard text</b><div>Second line</div>"))).toBe(true);
			await editor.blur();
			const pasted = await editor.innerHTML();
			expect(pasted).toMatch(/<(b|strong)>Pasted clipboard text/);
			await page.locator('[data-canvas-action="undo"]').click();
			await expect(editor).toHaveText("");
			await expect(page.locator(".note")).toHaveCount(2);
			await page.locator('[data-canvas-action="undo"]').click();
			await expect(page.locator(".note")).toHaveCount(1);
			await page.locator('[data-canvas-action="redo"]').click();
			await expect(editor).toHaveText("");
			await page.locator('[data-canvas-action="redo"]').click();
			expect(await editor.innerHTML()).toBe(pasted);
			await page.clock.runFor(2_000);
			await expect.poll(() => environment.getDocument().rootBoard.items
				.find(item => item.type === "note" && item.id !== "keyboard-note"))
				.toMatchObject({ htmlContent: pasted });
			await page.reload();
			expect(await page.locator(".note-editor").last().innerHTML()).toBe(pasted);
		});

		test("typing enables canvas Undo while native text undo stays inside the focused editor", async ({ context, page }) => {
			const environment = await openEditors(context, page, "Original");
			const editor = profile.hasTouch ? await beginEditing(page, "note") : page.locator(".note-editor");
			if (!profile.hasTouch) await page.locator(".note").dblclick();
			await expect(editor).toBeFocused();
			const undo = page.locator('[data-canvas-action="undo"]');
			const redo = page.locator('[data-canvas-action="redo"]');
			await expect(undo).toBeDisabled();
			await editor.press("Control+End");
			await editor.pressSequentially(" changed");
			await expect(undo).toBeEnabled();
			await editor.press("Control+z");
			await expect(editor).toHaveText("Original");
			await expect(editor).toBeFocused();
			await expect(page.locator(".note")).toHaveCount(1);
			await expect(undo).toBeDisabled();
			await editor.press("Control+Shift+z");
			await expect(editor).toHaveText("Original changed");
			await expect(undo).toBeEnabled();
			await undo.click();
			await expect(editor).not.toBeFocused();
			await expect(editor).toHaveText("Original");
			await expect(redo).toBeEnabled();
			await redo.click();
			await expect(editor).toHaveText("Original changed");
			await page.clock.runFor(2_000);
			await expect.poll(() => environment.getDocument().rootBoard.items[0])
				.toMatchObject({ htmlContent: "Original changed" });
		});

		test("undoing an auto-height contained note saves the restored organizer layout", async ({ context, page }) => {
			const fixture = createBaselineDocument();
			fixture.rootBoard.items = [
				{ id: "edit-organizer", type: "organizer", title: "Organizer", x: 50, y: 180, width: 260, height: 160 },
				{ id: "edited-child", type: "note", x: 60, y: 230, width: 220, htmlContent: "Short", typingBold: false, parentOrganizerId: "edit-organizer" },
				{ id: "following-child", type: "note", x: 60, y: 300, width: 220, htmlContent: "Following", typingBold: false, parentOrganizerId: "edit-organizer" },
				{ id: "outside-organizer", type: "note", x: 50, y: 360, width: 220, htmlContent: "Outside", typingBold: false },
			];
			const environment = await mockBaselineEnvironment(context, fixture);
			await page.clock.install();
			await page.goto(NOTES_ORIGIN);
			await expect(page.locator(".item")).toHaveCount(4);
			await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
			const layout = () => page.evaluate(() => {
				const organizer = document.querySelector<HTMLElement>(".organizer-item");
				const following = document.querySelectorAll<HTMLElement>(".note")[1];
				if (!organizer || !following) throw new Error("Missing contained-note layout.");
				const outside = document.querySelector<HTMLElement>('[data-item-id="outside-organizer"]');
				if (!outside) throw new Error("Missing external note.");
				return { height: parseFloat(organizer.style.height), y: parseFloat(following.style.top), outsideY: parseFloat(outside.style.top) };
			});
			const before = await layout();
			const note = page.locator(".note").first();
			if (profile.hasTouch) {
				await note.tap();
				await page.clock.runFor(100);
				await note.tap();
			} else await note.dblclick();
			const editor = page.locator(".note-editor").first();
			await expect(editor).toBeFocused();
			await editor.fill("Tall line\n".repeat(10));
			await editor.blur();
			await expect.poll(() => environment.attempts.map(attempt => attempt.outcome)).toEqual(["committed"]);
			const grown = await layout();
			expect(grown.height).toBeGreaterThan(before.height);
			expect(grown.outsideY).toBeGreaterThanOrEqual(180 + grown.height + 12);
			await page.locator('[data-canvas-action="undo"]').click();
			await expect(editor).toHaveText("Short");
			expect(await layout()).toEqual(before);
			await page.clock.runFor(2_000);
			await expect.poll(() => ({
				height: environment.getDocument().rootBoard.items.find(item => item.type === "organizer")?.height,
				y: environment.getDocument().rootBoard.items.find(item => item.id === "following-child")?.y,
				outsideY: environment.getDocument().rootBoard.items.find(item => item.id === "outside-organizer")?.y,
			})).toEqual(before);
		});
	});
}
