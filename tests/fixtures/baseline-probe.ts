import type { BrowserContext, Frame, Page, TestInfo } from "@playwright/test";
import { writeFile } from "node:fs/promises";
import { NOTES_ORIGIN } from "./notes-environment";

interface RequestSample {
	path: string;
	method: string;
	start: number;
	end?: number;
	parsed?: number;
	status?: number;
	error?: string;
	bytes: number;
}

interface AvatarSample {
	id: string;
	phase: string;
	dom: number;
	load?: number;
	paint?: number;
}

interface BaselineProbe {
	phase: string;
	requests: RequestSample[];
	storage: { bytes: number; error?: string }[];
	broadcasts: number;
	quotaSeedCodeUnits: number;
	inputs: number[];
	blurs: number[];
	saveFeedback: { label: string; at: number }[];
	avatars: AvatarSample[];
	itemRenders: { phase: string; count: number; at: number }[];
	longTasks: number[];
	elementTimingSupported: boolean;
}

export type BaselineStorageFault = "none" | "quota" | "blocked" | "inaccessible";
export type BaselineBroadcastFault = "none" | "unavailable" | "constructor" | "send";

declare global {
	interface Window {
		notesBaseline: BaselineProbe;
	}
}

export async function installBaselineProbe(
	context: BrowserContext,
	storageFault: BaselineStorageFault = "none",
	broadcastFault: BaselineBroadcastFault = "none",
) {
	await context.addInitScript(({ origin, storageFault, broadcastFault }) => {
		if (location.origin !== origin) return;
		const probe: BaselineProbe = window.notesBaseline = {
			phase: "startup",
			requests: [], storage: [], broadcasts: 0, quotaSeedCodeUnits: 0,
			inputs: [], blurs: [], saveFeedback: [], avatars: [], itemRenders: [], longTasks: [],
			elementTimingSupported: PerformanceObserver.supportedEntryTypes.includes("element"),
		};
		const originalSetItem = Storage.prototype.setItem;
		if (storageFault === "quota") {
			// Fill this isolated origin's real quota, leaving less than 16 code units free.
			for (let size = 1_048_576; size >= 16; size = Math.floor(size / 2)) {
				while (probe.quotaSeedCodeUnits + size <= 8_388_608) {
					try {
						const length = probe.quotaSeedCodeUnits + size;
						originalSetItem.call(localStorage, "notes.e2e.padding", "q".repeat(length));
						probe.quotaSeedCodeUnits = length;
					} catch (error) {
						if (!(error instanceof DOMException) || error.name !== "QuotaExceededError") throw error;
						break;
					}
				}
				if (probe.quotaSeedCodeUnits >= 8_388_608 - 16) throw new Error("Browser quota exceeded the bounded baseline seed.");
			}
		}
		Storage.prototype.setItem = function(key, value) {
			if (key !== "notes.canvas.tab-sync-event") return originalSetItem.call(this, key, value);
			const sample: BaselineProbe["storage"][number] = { bytes: new TextEncoder().encode(value).byteLength };
			probe.storage.push(sample);
			try {
				if (storageFault === "blocked") throw new DOMException("Synthetic blocked storage.", "SecurityError");
				return originalSetItem.call(this, key, value);
			} catch (error) {
				sample.error = error instanceof Error ? error.name : "UnknownError";
				throw error;
			}
		};
		if (typeof BroadcastChannel !== "undefined") {
			const originalPostMessage = BroadcastChannel.prototype.postMessage;
			BroadcastChannel.prototype.postMessage = function(message) {
				if (this.name === "notes.canvas.tab-sync") probe.broadcasts += 1;
				if (broadcastFault === "send") throw new DOMException("Synthetic broadcast failure.", "InvalidStateError");
				return originalPostMessage.call(this, message);
			};
		}
		if (broadcastFault === "unavailable" || broadcastFault === "constructor") {
			Object.defineProperty(window, "BroadcastChannel", {
				configurable: true,
				value: broadcastFault === "unavailable" ? undefined : function() {
					throw new DOMException("Synthetic broadcast denial.", "SecurityError");
				},
			});
		}
		if (storageFault === "inaccessible") {
			Object.defineProperty(window, "localStorage", {
				configurable: true,
				get: () => { throw new DOMException("Synthetic storage access denial.", "SecurityError"); },
			});
		}
		const originalFetch = window.fetch.bind(window);
		window.fetch = async (input, init) => {
			const url = new URL(input instanceof Request ? input.url : input.toString(), location.href);
			if (url.hostname !== "api.darketomaly.com") return originalFetch(input, init);
			const sample: RequestSample = {
				path: url.pathname, method: init?.method ?? "GET", start: performance.now(),
				bytes: typeof init?.body === "string" ? new TextEncoder().encode(init.body).byteLength : 0,
			};
			probe.requests.push(sample);
			try {
				const response = await originalFetch(input, init);
				sample.status = response.status;
				const originalJson = response.json.bind(response);
				response.json = async () => {
					try {
						return await originalJson();
					} finally {
						sample.parsed = performance.now();
					}
				};
				return response;
			} catch (error) {
				sample.error = error instanceof Error ? error.name : "UnknownError";
				throw error;
			} finally {
				sample.end = performance.now();
			}
		};
		document.addEventListener("input", (event) => {
			if (event.target instanceof Element && event.target.matches(".note-editor")) probe.inputs.push(performance.now());
		}, true);
		document.addEventListener("blur", (event) => {
			if (event.target instanceof Element && event.target.matches(".note-editor")) probe.blurs.push(performance.now());
		}, true);
		if (PerformanceObserver.supportedEntryTypes.includes("longtask")) {
			new PerformanceObserver((list) => {
				probe.longTasks.push(...list.getEntries().map((entry) => entry.duration));
			}).observe({ type: "longtask", buffered: true });
		}
		if (probe.elementTimingSupported) {
			new PerformanceObserver((list) => {
				for (const entry of list.getEntries()) {
					const id: unknown = Reflect.get(entry, "identifier");
					const renderTime: unknown = Reflect.get(entry, "renderTime");
					const sample = probe.avatars.find((avatar) => avatar.id === id);
					if (sample && typeof renderTime === "number" && renderTime > 0) sample.paint = renderTime;
				}
			}).observe({ type: "element", buffered: true });
		}
		const observeAvatars = () => {
			const container = document.getElementById("share-collaborators");
			const items = document.getElementById("canvas-items-layer");
			const saveLabel = document.querySelector(".canvas-save-status-label");
			if (!container || !items || !saveLabel) throw new Error("Missing baseline probe containers.");
			new MutationObserver(() => {
				const label = saveLabel.textContent?.trim() ?? "";
				if (probe.saveFeedback.at(-1)?.label !== label) {
					probe.saveFeedback.push({ label, at: performance.now() });
				}
			}).observe(saveLabel, { childList: true, subtree: true, characterData: true });
			new MutationObserver(() => {
				probe.itemRenders.push({ phase: probe.phase, count: items.children.length, at: performance.now() });
			}).observe(items, { childList: true });
			new MutationObserver(() => {
				for (const image of container.querySelectorAll<HTMLImageElement>("img.share-collaborators-avatar")) {
					if (image.hasAttribute("elementtiming")) continue;
					const id = `baseline-avatar-${probe.avatars.length}`;
					const sample: AvatarSample = { id, phase: probe.phase, dom: performance.now() };
					probe.avatars.push(sample);
					image.setAttribute("elementtiming", id);
					image.addEventListener("load", () => { sample.load = performance.now(); }, { once: true });
				}
			}).observe(container, { childList: true, subtree: true });
		};
		document.addEventListener("DOMContentLoaded", observeAvatars, { once: true });
	}, { origin: NOTES_ORIGIN, storageFault, broadcastFault });
}

export async function readBaselineProbe(page: Page | Frame) {
	return page.evaluate(() => window.notesBaseline);
}

export async function markBaselinePhase(page: Page | Frame, phase: string) {
	return page.evaluate((phase) => {
		window.notesBaseline.phase = phase;
		return performance.now();
	}, phase);
}

export function distribution(values: number[]) {
	if (!values.length) throw new Error("Cannot summarize an empty baseline sample.");
	const sorted = [...values].sort((a, b) => a - b);
	const round = (value: number) => Math.round(value * 10) / 10;
	return {
		count: sorted.length,
		p50: round(sorted[Math.ceil(sorted.length * 0.5) - 1]),
		p95: round(sorted[Math.ceil(sorted.length * 0.95) - 1]),
		max: round(sorted[sorted.length - 1]),
	};
}

export async function attachBaseline(testInfo: TestInfo, value: unknown) {
	const path = testInfo.outputPath("notes-baseline.json");
	await writeFile(path, JSON.stringify(value, null, 2));
	await testInfo.attach("notes-baseline", {
		path,
		contentType: "application/json",
	});
}
