import type { BrowserContext, CDPSession, Frame, Page } from "@playwright/test";

const targets = new WeakMap<CDPSession, Page | Frame>();

export async function touchSession(context: BrowserContext, page: Page, app: Page | Frame = page) {
	const session = await context.newCDPSession(page);
	targets.set(session, app);
	return session;
}

export async function contact(session: CDPSession, type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
	points: { x: number; y: number; id: number; radiusX?: number; radiusY?: number }[] = []) {
	const app = targets.get(session);
	if (!app) throw new Error("Missing native touch target.");
	// CDP acknowledges queued input before Chromium delivers its native DOM event.
	await app.evaluate(type => {
		Reflect.set(window, "__notesTouchDelivery", new Promise<void>(resolve => {
			document.addEventListener(type.toLowerCase(), () => resolve(), { once: true, passive: true });
		}));
	}, type);
	await session.send("Input.dispatchTouchEvent", { type, touchPoints: points });
	await app.evaluate(async () => {
		await Reflect.get(window, "__notesTouchDelivery");
		Reflect.deleteProperty(window, "__notesTouchDelivery");
	});
}
