import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { simulateKeyboard } from "./fixtures/keyboard-viewport";
import { createOwnDocument, mockNotesEnvironment, NOTES_ORIGIN, OWN_HOME_ID, SHARED_BOARD_ID, SHARED_QUERY } from "./fixtures/notes-environment";

const checklist = '<ul><li data-note-list-style="checklist">First</li><li data-note-list-style="checklist" data-note-checked="true">Second</li></ul>';

function fixture(html = checklist, height?: number) {
	const document = createOwnDocument();
	document.boardPathIds = [OWN_HOME_ID];
	document.rootBoard.items = [{
		id: "check-note", type: "note", x: 30, y: 170, width: 280, height,
		htmlContent: html, typingBold: false,
	}, {
		id: "check-group", type: "group", title: "Child", x: 600, y: 170,
		board: { id: "check-child", title: "Child", items: [], connections: [] },
	}];
	return document;
}

async function openDocument(context: BrowserContext, page: Page, document: ReturnType<typeof fixture>) {
	await page.clock.install();
	const environment = await mockBaselineEnvironment(context, document);
	await page.goto(NOTES_ORIGIN);
	const editor = page.locator('[data-item-id="check-note"] .note-editor');
	await expect(editor).toHaveAttribute("contenteditable", "false");
	await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
	await page.clock.runFor(50);
	return { editor, environment };
}

async function open(context: BrowserContext, page: Page, html = checklist, height?: number, zoom = 1) {
	const document = fixture(html, height);
	document.camera = { x: 0, y: 0, zoom };
	return openDocument(context, page, document);
}

test("checklist interaction: dragging a note does not dim another note's disabled checks", async ({ context, page }) => {
	const document = fixture();
	document.rootBoard.items.push({
		id: "other-note", type: "note", x: 350, y: 350, width: 280, typingBold: false,
		htmlContent: '<ul><li data-note-list-style="checklist" data-note-checked="true">Other</li></ul>',
	});
	const { environment } = await openDocument(context, page, document);
	const note = page.locator('[data-item-id="check-note"]');
	const other = page.getByRole("checkbox", { name: "Other", exact: true });
	const opacity = await other.evaluate(control => getComputedStyle(control).opacity);
	const start = await note.boundingBox();
	if (!start) throw new Error("Missing draggable checklist note.");
	await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
	await page.mouse.down();
	try {
		await page.mouse.move(start.x + start.width / 2 + 90, start.y + start.height / 2 + 40, { steps: 6 });
		await page.clock.runFor(50);
		const moved = await note.boundingBox();
		if (!moved) throw new Error("Missing dragged checklist note.");
		expect(moved.x).toBeGreaterThan(start.x + 30);
		await expect(other).toBeDisabled();
		await expect(other).toHaveCSS("opacity", opacity);
		await other.evaluate(control => {
			if (!(control instanceof HTMLInputElement)) throw new Error("Missing unrelated checkbox.");
			control.checked = false;
			control.dispatchEvent(new Event("change", { bubbles: true }));
		});
		await expect(other).toBeChecked();
		expect(environment.attempts).toHaveLength(0);
	} finally {
		await page.mouse.up();
	}
	await page.clock.runFor(50);
	await expect(other).toBeEnabled();
	await expect(other).toHaveCSS("opacity", opacity);
});

test("checklist interaction: checkbox-focused shortcuts undo and redo both completion directions", async ({ context, page }) => {
	const { editor, environment } = await open(context, page);
	const first = page.getByRole("checkbox", { name: "First", exact: true });
	await first.check();
	await expect(first).toBeFocused();
	for (const key of ["Control+z", "Control+Shift+z", "Control+z", "Control+y"]) {
		await page.keyboard.press(key);
		await page.clock.runFor(50);
		await expect(first).toBeChecked({ checked: key !== "Control+z" });
	}
	await first.uncheck();
	await page.keyboard.press("Meta+z");
	await page.clock.runFor(50);
	await expect(first).toBeChecked();
	await page.keyboard.press("Meta+Shift+z");
	await page.clock.runFor(450);
	await expect(first).not.toBeChecked();
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: await editor.innerHTML() });
});

test("checklist interaction: immediate focused-text Undo reverts the check before preceding text", async ({ context, page }) => {
	const { editor } = await open(context, page);
	await editor.dblclick();
	await editor.press("Control+Home");
	await editor.pressSequentially("New ");
	await page.clock.runFor(50);
	await page.getByRole("checkbox", { name: "New First", exact: true }).check();
	await expect(editor).toBeFocused();
	await page.keyboard.insertText("More ");
	await page.keyboard.press("Control+z");
	await page.clock.runFor(50);
	await expect(page.getByRole("checkbox", { name: "New First", exact: true })).toBeChecked();
	await expect(editor).toBeFocused();
	await page.keyboard.press("Control+z");
	await page.clock.runFor(50);
	await expect(editor.locator("li").first()).not.toHaveAttribute("data-note-checked", "true");
	await expect(editor.locator("li").first()).toHaveText("New First");
	await page.keyboard.press("Control+Shift+z");
	await page.clock.runFor(50);
	await expect(page.getByRole("checkbox", { name: "New First", exact: true })).toBeChecked();
	await editor.dblclick();
	await page.getByRole("checkbox", { name: "New First", exact: true }).uncheck();
	await expect(editor).toBeFocused();
	await page.keyboard.press("Control+z");
	await page.clock.runFor(50);
	await expect(page.getByRole("checkbox", { name: "New First", exact: true })).toBeChecked();
	await page.keyboard.press("Control+Shift+z");
	await page.clock.runFor(50);
	await expect(page.getByRole("checkbox", { name: "New First", exact: true })).not.toBeChecked();
});

test("checklist interaction: native text Undo leaves pushed notes and completion reachable by canvas Undo", async ({ context, page }) => {
	const document = fixture();
	document.rootBoard.items.push({
		id: "below-note", type: "note", x: 30, y: 300, width: 280, typingBold: false, htmlContent: "Below",
	});
	const { editor } = await openDocument(context, page, document);
	const below = page.locator('[data-item-id="below-note"]');
	const belowY = () => below.evaluate(note => note.getBoundingClientRect().top);
	const initialY = await belowY();
	await editor.dblclick();
	await editor.press("Control+Home");
	await page.getByRole("checkbox", { name: "First", exact: true }).check();
	await page.keyboard.insertText("More ".repeat(100));
	await page.clock.runFor(50);
	expect(await belowY()).toBeGreaterThan(initialY);
	await page.keyboard.press("Control+z");
	await page.clock.runFor(50);
	await expect(editor.locator("li").first()).toHaveText("First");
	await expect(editor).toBeFocused();
	expect(await belowY()).toBeGreaterThan(initialY);
	await page.keyboard.press("Control+z");
	await page.clock.runFor(50);
	expect(await belowY()).toBe(initialY);
	await expect(page.getByRole("checkbox", { name: "First", exact: true })).toBeChecked();
	await page.keyboard.press("Control+z");
	await page.clock.runFor(50);
	await expect(page.getByRole("checkbox", { name: "First", exact: true })).not.toBeChecked();
});

test("checked fill, border and glow are darker but remain brighter than the original accent", async ({ context, page }) => {
	const { editor } = await open(context, page);
	await editor.dblclick();
	await page.locator("#text-color-action").click();
	const blue = await page.getByRole("menuitemradio", { name: "Blue", exact: true })
		.locator("span").evaluate(swatch => getComputedStyle(swatch).backgroundColor);
	await page.keyboard.press("Escape");
	const first = page.getByRole("checkbox", { name: "First", exact: true });
	await first.check();
	const checked = await first.evaluate(control => {
		for (const animation of control.getAnimations({ subtree: true })) animation.finish();
		const styles = getComputedStyle(control);
		return {
			fill: styles.backgroundColor, border: styles.borderColor, glow: styles.boxShadow,
			originalAccent: styles.getPropertyValue("--glow-rgb"),
		};
	});
	const blueChannels = blue.slice(4, -1).split(",").map(Number);
	const checkedChannels = checked.fill.slice(4, -1).split(",").map(Number);
	const originalChannels = checked.originalAccent.split(",").map(Number);
	for (const [index, channel] of checkedChannels.entries()) {
		expect(channel).toBeLessThan((blueChannels[index] + originalChannels[index]) / 2);
		expect(channel).toBeGreaterThan(originalChannels[index]);
	}
	expect(checked.border).toBe(checked.fill);
	expect(checked.glow).toContain(checked.fill.slice(4, -1));
});

test("checked glow and damped punch scale animate without changing the checkbox hit bounds", async ({ context, page }) => {
	await page.emulateMedia({ reducedMotion: "no-preference" });
	await open(context, page);
	const first = page.getByRole("checkbox", { name: "First", exact: true });
	const bounds = await first.boundingBox();
	const feedback = await first.evaluateHandle(control => {
		if (!(control instanceof HTMLInputElement)) throw new Error("Missing checklist checkbox.");
		const state: { animation: CSSAnimation | null } = { animation: null };
		const capture = (event: AnimationEvent): void => {
			if (event.pseudoElement !== "::after" || event.animationName !== "note-checklist-punch") return;
			const animation = control.getAnimations({ subtree: true }).find(animation =>
				animation instanceof CSSAnimation && animation.animationName === event.animationName);
			if (!(animation instanceof CSSAnimation)) return;
			animation.pause();
			state.animation = animation;
			control.removeEventListener("animationstart", capture);
		};
		control.addEventListener("animationstart", capture);
		return state;
	});
	await first.check();
	await page.clock.runFor(50);
	await expect.poll(() => feedback.evaluate(state => state.animation !== null)).toBe(true);
	const feedbackSamples = await first.evaluate((control, state) => {
		const animation = state.animation;
		const duration = animation?.effect?.getComputedTiming().duration;
		if (!animation || typeof duration !== "number" || duration <= 0) throw new Error("Missing checkmark animation.");
		const samples = [0, 0.25, 0.5, 0.75, 1].map(progress => {
			animation.currentTime = duration * progress;
			const matrix = new DOMMatrix(getComputedStyle(control, "::after").transform);
			const { x, y, width, height } = control.getBoundingClientRect();
			return { scale: Math.hypot(matrix.a, matrix.b), bounds: { x, y, width, height } };
		});
		for (const animation of control.getAnimations({ subtree: true })) animation.finish();
		return { samples, shadow: getComputedStyle(control).boxShadow };
	}, feedback);
	await feedback.dispose();
	const [start, punch, recoil, rebound, end] = feedbackSamples.samples;
	expect(start.scale).toBeCloseTo(1);
	expect(punch.scale).toBeGreaterThan(1);
	expect(recoil.scale).toBeLessThan(1);
	expect(1 - recoil.scale).toBeLessThan(punch.scale - 1);
	expect(rebound.scale).toBeGreaterThan(1);
	expect(rebound.scale - 1).toBeLessThan(1 - recoil.scale);
	expect(end.scale).toBeCloseTo(1);
	expect(feedbackSamples.shadow).not.toBe("none");
	for (const sample of feedbackSamples.samples) expect(sample.bounds).toEqual(bounds);
	await first.uncheck();
	const unchecked = await first.evaluate(control => {
		for (const animation of control.getAnimations({ subtree: true })) animation.finish();
		return { shadow: getComputedStyle(control).boxShadow, tick: getComputedStyle(control, "::after").opacity };
	});
	expect(unchecked).toEqual({ shadow: "none", tick: "0" });
});

test("Undo/Redo animates only the changed checkbox after inserting a native list row", async ({ context, page }) => {
	await page.emulateMedia({ reducedMotion: "no-preference" });
	const document = fixture();
	document.rootBoard.items.push({
		id: "other-note", type: "note", x: 350, y: 350, width: 280, typingBold: false,
		htmlContent: '<ul><li data-note-list-style="checklist" data-note-checked="true">Other</li></ul>',
	});
	const { editor } = await openDocument(context, page, document);
	await editor.dblclick();
	await editor.press("Control+Home");
	await editor.press("End");
	await editor.press("Enter");
	await page.keyboard.insertText("Middle");
	await editor.evaluate(editor => editor.blur());
	await page.clock.runFor(50);
	const first = page.getByRole("checkbox", { name: "First", exact: true });
	await first.check();
	await page.clock.runFor(50);
	const feedback = await page.locator("#canvas-items-layer").evaluateHandle(surface => {
		const labels: string[] = [];
		for (const type of ["animationstart", "transitionrun"]) {
			surface.addEventListener(type, event => {
				if (event.target instanceof HTMLInputElement) labels.push(event.target.getAttribute("aria-label") ?? "");
			});
		}
		return labels;
	});
	for (const key of ["Control+z", "Control+Shift+z", "Control+z", "Control+y"]) {
		await page.locator(".note-checklist-checkbox").evaluateAll(controls => {
			for (const control of controls) {
				for (const animation of control.getAnimations({ subtree: true })) animation.finish();
			}
		});
		await feedback.evaluate(labels => { labels.length = 0; });
		await page.keyboard.press(key);
		await page.clock.runFor(50);
		await expect(first).toBeChecked({ checked: key !== "Control+z" });
		await expect(page.getByRole("checkbox", { name: "Second", exact: true })).toBeChecked();
		await expect(page.getByRole("checkbox", { name: "Middle", exact: true })).not.toBeChecked();
		await expect(page.getByRole("checkbox", { name: "Other", exact: true })).toBeChecked();
		await expect.poll(() => feedback.evaluate(labels => [...new Set(labels)])).toEqual(["First"]);
	}
	await feedback.dispose();
});

test("reduced motion retains the checked glow and immediate checkmark without animation", async ({ context, page }) => {
	await page.emulateMedia({ reducedMotion: "reduce" });
	await open(context, page);
	const first = page.getByRole("checkbox", { name: "First", exact: true });
	for (const checked of [true, false]) {
		await first.setChecked(checked);
		const styles = await first.evaluate(control => ({
			animations: control.getAnimations({ subtree: true }).length,
			shadow: getComputedStyle(control).boxShadow,
			tick: getComputedStyle(control, "::after").opacity,
		}));
		expect(styles.animations).toBe(0);
		expect(styles.tick).toBe(checked ? "1" : "0");
		expect(styles.shadow === "none").toBe(!checked);
	}
});

test("checkboxes check/uncheck without editing, save only row state and support canvas Undo/Redo/reload", async ({ context, page }) => {
	const { editor, environment } = await open(context, page);
	const first = page.getByRole("checkbox", { name: "First", exact: true });
	const second = page.getByRole("checkbox", { name: "Second", exact: true });
	await expect(first).not.toBeChecked();
	await expect(second).toBeChecked();
	const geometry = await page.locator(".note").getAttribute("style");
	await first.check();
	await expect(editor).toHaveAttribute("contenteditable", "false");
	await expect(page.locator("#text-toolbar")).toBeHidden();
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	expect(await editor.locator("li").evaluateAll(rows => rows.map(row => row.getAttribute("data-note-checked")))).toEqual(["true", "true"]);
	expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: await editor.innerHTML() });
	expect(await editor.innerHTML()).not.toContain("<input");
	await page.locator("#canvas-home-action").press("Control+z");
	await page.clock.runFor(50);
	await expect(first).not.toBeChecked();
	await expect(second).toBeChecked();
	await page.locator("#canvas-home-action").press("Control+Shift+z");
	await page.clock.runFor(50);
	await expect(first).toBeChecked();
	await second.uncheck();
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	await page.clock.runFor(50);
	await first.focus();
	await page.keyboard.press("Space");
	await expect(first).not.toBeChecked();
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	expect(await page.locator(".note").getAttribute("style")).toBe(geometry);
	await page.reload();
	await expect(editor).toHaveAttribute("contenteditable", "false");
	await page.clock.runFor(50);
	await expect(page.getByRole("checkbox", { name: "First", exact: true })).not.toBeChecked();
	await expect(page.getByRole("checkbox", { name: "Second", exact: true })).not.toBeChecked();
	await expect(page.locator(".note")).toHaveCount(1);
});

test("checking during text editing preserves the caret and keeps text/check history boundaries", async ({ context, page }) => {
	const { editor, environment } = await open(context, page);
	await editor.dblclick();
	await editor.press("Control+Home");
	await editor.pressSequentially("New ");
	await page.clock.runFor(50);
	await editor.evaluate(element => {
		element.addEventListener("blur", () => { element.dataset.testBlurred = "true"; }, { once: true });
	});
	await page.getByRole("checkbox", { name: "New First", exact: true }).check();
	await expect(editor).toBeFocused();
	await expect(editor).toHaveAttribute("contenteditable", "true");
	await expect(editor).not.toHaveAttribute("data-test-blurred");
	await expect(page.locator("#text-toolbar")).toBeVisible();
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: await editor.innerHTML() });
	await page.keyboard.insertText("More ");
	await expect(editor.locator("li").first()).toHaveText("New More First");
	await page.locator("#canvas-home-action").press("Control+z");
	await page.clock.runFor(50);
	await expect(page.getByRole("checkbox", { name: "New First", exact: true })).toBeChecked();
	await page.locator("#canvas-home-action").press("Control+z");
	await page.clock.runFor(50);
	await expect(page.getByRole("checkbox", { name: "New First", exact: true })).not.toBeChecked();
	await page.locator("#canvas-home-action").press("Control+z");
	await page.clock.runFor(50);
	await expect(page.getByRole("checkbox", { name: "First", exact: true })).not.toBeChecked();
	await page.locator("#canvas-home-action").press("Control+Shift+z");
	await page.locator("#canvas-home-action").press("Control+Shift+z");
	await page.locator("#canvas-home-action").press("Control+Shift+z");
	await page.clock.runFor(50);
	await expect(page.getByRole("checkbox", { name: "New More First", exact: true })).toBeChecked();
});

test("checking and unchecking preserve the native backward selection and subsequent text undo", async ({ context, page }) => {
	const { editor } = await open(context, page);
	await editor.dblclick();
	await editor.evaluate(element => {
		const text = element.querySelector("li")?.firstChild;
		const selection = window.getSelection();
		if (!text || !selection) throw new Error("Missing checklist selection.");
		selection.setBaseAndExtent(text, 5, text, 1);
	});
	const selection = await editor.evaluateHandle(() => {
		const selection = window.getSelection();
		if (!selection) throw new Error("Missing native selection.");
		return { anchor: selection.anchorNode, focus: selection.focusNode };
	});
	for (const [name, checked] of [["First", true], ["First", false], ["Second", false]] as const) {
		await page.getByRole("checkbox", { name, exact: true }).setChecked(checked);
		await expect(editor).toBeFocused();
		expect(await editor.evaluate((_, original) => {
			const selection = window.getSelection();
			return {
				retained: selection?.anchorNode === original.anchor && selection?.focusNode === original.focus,
				anchor: selection?.anchorOffset, focus: selection?.focusOffset, text: selection?.toString(),
			};
		}, selection)).toEqual({ retained: true, anchor: 5, focus: 1, text: "irst" });
	}
	await selection.dispose();
	await page.keyboard.insertText("ocus");
	await expect(editor.locator("li").first()).toHaveText("Focus");
	await page.keyboard.press("Control+z");
	await expect(editor.locator("li").first()).toHaveText("First");
	await page.keyboard.press("Control+Shift+z");
	await expect(editor.locator("li").first()).toHaveText("Focus");
	await page.clock.runFor(50);
	await expect(page.getByRole("checkbox", { name: "Focus", exact: true })).not.toBeChecked();
	await expect(page.getByRole("checkbox", { name: "Second", exact: true })).not.toBeChecked();
});

test("checking keeps caret-only Bold and Color intent for continued typing", async ({ context, page }) => {
	const { editor } = await open(context, page);
	await editor.dblclick();
	await editor.press("Control+End");
	await page.locator("#bold-action").click();
	await page.locator("#text-color-action").click();
	await page.getByRole("menuitemradio", { name: "Red", exact: true }).click();
	const color = await editor.evaluate(() => document.queryCommandValue("foreColor"));
	await page.getByRole("checkbox", { name: "First", exact: true }).check();
	await expect(editor).toBeFocused();
	expect(await editor.evaluate(() => document.queryCommandState("bold"))).toBe(true);
	expect(await editor.evaluate(() => document.queryCommandValue("foreColor"))).toBe(color);
	await page.keyboard.insertText("!");
	await expect(editor.locator("li").last()).toHaveText("Second!");
	const styles = await editor.locator("li").last().evaluate(row => {
		const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
		let last: Node | null = null;
		while (walker.nextNode()) last = walker.currentNode;
		if (!last?.parentElement) throw new Error("Missing typed checklist text.");
		const styles = getComputedStyle(last.parentElement);
		return { color: styles.color, bold: Number(styles.fontWeight) >= 600 };
	});
	expect(styles).toEqual({ color, bold: true });
});

test("Enter after a checked row creates unchecked rows; native undo and empty Enter/Backspace remain intact", async ({ context, page }) => {
	const { editor, environment } = await open(context, page, '<ul><li data-note-list-style="checklist" data-note-checked="true">Done</li></ul>');
	await editor.dblclick();
	await editor.press("Control+End");
	await editor.press("Enter");
	await editor.pressSequentially("Next");
	await page.clock.runFor(50);
	await expect(page.getByRole("checkbox", { name: "Done", exact: true })).toBeChecked();
	await expect(page.getByRole("checkbox", { name: "Next", exact: true })).not.toBeChecked();
	await editor.press("Control+z");
	await editor.press("Control+Shift+z");
	await page.clock.runFor(50);
	await expect(page.getByRole("checkbox", { name: "Next", exact: true })).not.toBeChecked();
	await editor.press("Control+End");
	await editor.press("Enter");
	await editor.press("Backspace");
	await editor.pressSequentially("Outside");
	await expect(editor.locator("li")).toHaveText(["Done", "Next"]);
	await editor.press("Enter");
	await page.locator("#text-list-menu-action").click();
	await page.getByRole("menuitemradio", { name: "Checklist", exact: true }).click();
	await editor.pressSequentially("Last");
	await editor.press("Enter");
	await editor.press("Enter");
	await editor.pressSequentially("After");
	await expect(editor.locator("li")).toHaveText(["Done", "Next", "Last"]);
	await page.clock.runFor(450);
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: await editor.innerHTML() });
});

test("converting a checked row leaves other checks intact and native undo restores its checked state", async ({ context, page }) => {
	const { editor } = await open(context, page, checklist.replace(">First", ' data-note-checked="true">First'));
	await editor.dblclick();
	await editor.press("Control+Home");
	await page.locator("#text-list-menu-action").click();
	await page.getByRole("menuitemradio", { name: "Bullet", exact: true }).click();
	await page.clock.runFor(50);
	await expect(page.getByRole("checkbox")).toHaveCount(1);
	await expect(page.getByRole("checkbox", { name: "Second", exact: true })).toBeChecked();
	await editor.press("Control+z");
	await editor.press("Control+z");
	await page.clock.runFor(50);
	await expect(page.getByRole("checkbox")).toHaveCount(2);
	await expect(page.getByRole("checkbox", { name: "First", exact: true })).toBeChecked();
	await expect(page.getByRole("checkbox", { name: "Second", exact: true })).toBeChecked();
});

for (const zoom of [0.5, 2]) {
	test(`wrapped checklist controls align to the first line at ${zoom * 100}% zoom`, async ({ context, page }) => {
		const text = "A longer task that wraps across multiple visual lines in this note";
		const { editor } = await open(context, page, `<ul><li data-note-list-style="checklist"><b>${text}</b></li></ul>`, undefined, zoom);
		const box = page.getByRole("checkbox", { name: text, exact: true });
		const bounds = await box.boundingBox();
		const first = await editor.locator("b").evaluate(element => {
			const text = element.firstChild;
			if (!text) throw new Error("Missing checklist text.");
			const range = document.createRange();
			range.setStart(text, 0);
			range.setEnd(text, 1);
			const rect = range.getBoundingClientRect();
			return { top: rect.top, height: rect.height };
		});
		if (!bounds) throw new Error("Missing scaled checkbox.");
		expect(Math.abs(bounds.y + bounds.height / 2 - (first.top + first.height / 2))).toBeLessThan(1);
		await box.check();
		await expect(editor.locator("li")).toHaveAttribute("data-note-checked", "true");
		await expect(page.locator("#zoom-indicator")).toHaveText(`${zoom * 100}%`);
	});
}

test("scrolling and resizing keep checks aligned with visible rows, without saving view changes", async ({ context, page }) => {
	const html = `<ul>${Array.from({ length: 14 }, (_, index) =>
		`<li data-note-list-style="checklist">Task ${index + 1}</li>`).join("")}</ul>`;
	const { editor, environment } = await open(context, page, html, 100);
	await editor.dblclick();
	await editor.press("Control+End");
	await page.clock.runFor(50);
	expect(await editor.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
	await expect(page.getByRole("checkbox", { name: "Task 1", exact: true })).toBeHidden();
	const last = page.getByRole("checkbox", { name: "Task 14", exact: true });
	const control = await last.boundingBox();
	const row = await editor.locator("li").last().boundingBox();
	if (!control || !row) throw new Error("Missing scrolled checkbox.");
	expect(Math.abs((control.y + control.height / 2) - (row.y + row.height / 2))).toBeLessThan(1);
	expect(control.x + control.width).toBeLessThan(row.x);
	await page.setViewportSize({ width: 700, height: 700 });
	await page.clock.runFor(50);
	await last.check();
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	expect(environment.attempts).toHaveLength(1);
	await expect(last).toBeChecked();
});

test("composition disables checks without committing provisional text", async ({ context, page }) => {
	const { editor, environment } = await open(context, page);
	await editor.dblclick();
	await editor.press("Control+End");
	const ime = await context.newCDPSession(page);
	try {
		await ime.send("Input.imeSetComposition", { text: "\u65e5\u672c", selectionStart: 2, selectionEnd: 2 });
		await page.clock.runFor(50);
		await expect(page.getByRole("checkbox").first()).toBeDisabled();
		await page.getByRole("checkbox").first().evaluate(element => {
			if (!(element instanceof HTMLInputElement)) throw new Error("Missing checkbox.");
			element.checked = true;
			element.dispatchEvent(new Event("change", { bubbles: true }));
		});
		await page.clock.runFor(2_500);
		expect(environment.attempts).toHaveLength(0);
		await ime.send("Input.insertText", { text: "\u65e5\u672c\u8a9e" });
		await page.clock.runFor(50);
		await expect(page.getByRole("checkbox").first()).toBeEnabled();
		await expect(page.getByRole("checkbox").first()).not.toBeChecked();
	} finally {
		await ime.detach();
	}
});

test("viewer checks are visible and disabled and reject synthetic changes", async ({ context, page }) => {
	const shared = fixture();
	shared.rootBoard.id = SHARED_BOARD_ID;
	shared.boardPathIds = [SHARED_BOARD_ID];
	const environment = await mockNotesEnvironment(context, { sharedRole: "viewer", sharedDocument: shared });
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	const box = page.getByRole("checkbox", { name: "First", exact: true });
	await expect(box).toBeDisabled();
	await expect(box).toHaveCSS("opacity", "0.65");
	await box.evaluate(element => {
		if (!(element instanceof HTMLInputElement)) throw new Error("Missing checkbox.");
		element.checked = true;
		element.dispatchEvent(new Event("change", { bubbles: true }));
	});
	await expect(box).not.toBeChecked();
	expect(environment.getCloudWrites()).toHaveLength(0);
});

test("navigation and logout dispose checkboxes and fence detached controls", async ({ context, page }) => {
	const { environment } = await open(context, page);
	const first = await page.getByRole("checkbox", { name: "First", exact: true }).elementHandle();
	if (!first) throw new Error("Missing original checkbox.");
	await page.locator('[data-item-id="check-group"]').dblclick();
	await expect(page.getByRole("checkbox")).toHaveCount(0);
	await first.evaluate(element => {
		if (!(element instanceof HTMLInputElement)) throw new Error("Missing checkbox.");
		element.checked = true;
		element.dispatchEvent(new Event("change", { bubbles: true }));
	});
	await page.locator("#canvas-home-action").click();
	await page.clock.runFor(50);
	await expect(page.getByRole("checkbox", { name: "First", exact: true })).not.toBeChecked();
	environment.setSession(false);
	await page.clock.runFor(30_001);
	await expect(page.getByRole("checkbox")).toHaveCount(0);
	expect(environment.attempts).toHaveLength(0);
});

test.describe("touch checklists", () => {
	test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
	test("tapping checks preserves focused text and the docked editing toolbar", async ({ context, page }) => {
		const { editor, environment } = await open(context, page);
		await editor.tap();
		await page.clock.runFor(100);
		await editor.tap();
		await expect(editor).toBeFocused();
		await editor.press("Control+End");
		await simulateKeyboard(page, 380);
		await page.clock.runFor(100);
		const transform = await page.locator("#canvas-items-layer").getAttribute("style");
		await editor.evaluate(element => {
			element.addEventListener("blur", () => { element.dataset.testBlurred = "true"; }, { once: true });
		});
		const first = page.getByRole("checkbox", { name: "First", exact: true });
		for (const checked of [true, false]) {
			await first.tap();
			await expect(first).toBeChecked({ checked });
			await expect(editor).toBeFocused();
			await expect(editor).not.toHaveAttribute("data-test-blurred");
			await expect(page.locator("#canvas")).toHaveClass(/canvas-editing-docked/);
			await expect(page.locator("#editing-done-action")).toBeVisible();
		}
		expect(await page.locator("#canvas-items-layer").getAttribute("style")).toBe(transform);
		await page.keyboard.insertText("!");
		await expect(editor.locator("li").last()).toHaveText("Second!");
		await page.locator("#editing-done-action").tap();
		await expect(editor).toHaveAttribute("contenteditable", "false");
		await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
		expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: await editor.innerHTML() });
	});

	test("tapping checks leaves camera and item geometry unchanged and supports keyboard toggling", async ({ context, page }) => {
		const { editor, environment } = await open(context, page);
		const transform = await page.locator("#canvas-items-layer").getAttribute("style");
		const geometry = await page.locator(".note").getAttribute("style");
		const first = page.getByRole("checkbox", { name: "First", exact: true });
		await first.tap();
		await expect(first).toBeChecked();
		await expect(editor).toHaveAttribute("contenteditable", "false");
		await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
		expect(await page.locator("#canvas-items-layer").getAttribute("style")).toBe(transform);
		expect(await page.locator(".note").getAttribute("style")).toBe(geometry);
		expect(environment.attempts).toHaveLength(1);
		await page.locator('[data-canvas-action="undo"]').tap();
		await page.clock.runFor(50);
		await expect(first).not.toBeChecked();
		await page.locator('[data-canvas-action="redo"]').tap();
		await page.clock.runFor(50);
		await expect(first).toBeChecked();
		await first.focus();
		await page.keyboard.press("Space");
		await expect(first).not.toBeChecked();
		await page.locator('[data-canvas-action="undo"]').tap();
		await page.clock.runFor(50);
		await expect(first).toBeChecked();
		await page.locator('[data-canvas-action="redo"]').tap();
		await page.clock.runFor(50);
		await expect(first).not.toBeChecked();
	});

	test("Select disables checks until Exit Select without adding a content write", async ({ context, page }) => {
		const { environment } = await open(context, page);
		const first = page.getByRole("checkbox", { name: "First", exact: true });
		await page.getByRole("button", { name: "Select", exact: true }).tap();
		await expect(first).toBeDisabled();
		await page.getByRole("button", { name: "Exit Select", exact: true }).tap();
		await expect(first).toBeEnabled();
		expect(environment.attempts).toHaveLength(0);
		await first.tap();
		await expect(first).toBeChecked();
	});
});
