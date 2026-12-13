import type { NotesAssetsClient } from "./client";
import { NotesAssetRequestError } from "./client";
import { assetScopeKey, type NotesAssetScope } from "./contracts";

interface Binding {
	element: HTMLElement;
	image: HTMLImageElement | null;
	feedback: HTMLElement;
}
interface Entry {
	id: string;
	bindings: Set<Binding>;
	url: string | null;
	state: "queued" | "loading" | "ready" | "failed";
	controller: AbortController | null;
	previewRevision: number | null;
}

export function createCanvasAssetRendering({
	client, onAuthError, maxConcurrentReads = 4,
}: { client: NotesAssetsClient; onAuthError: () => void; maxConcurrentReads?: number }) {
	let scope: NotesAssetScope | null = null;
	let generation = 0;
	let activeReads = 0;
	const entries = new Map<string, Entry>();
	const bindings = new WeakMap<HTMLElement, { entry: Entry; binding: Binding }>();
	const clearUrl = (entry: Entry) => {
		if (entry.url) URL.revokeObjectURL(entry.url);
		entry.url = null;
	};
	const update = (entry: Entry) => {
		for (const binding of entry.bindings) {
			binding.element.dataset.assetState = entry.state;
			binding.feedback.hidden = entry.state === "ready";
			binding.feedback.firstChild!.textContent = entry.state === "failed" ? "Image unavailable. " : "Loading image... ";
			const button = binding.feedback.querySelector("button");
			if (button) button.hidden = entry.state !== "failed";
			if (binding.image) {
				if (entry.url) {
					if (binding.image.getAttribute("src") !== entry.url) binding.image.src = entry.url;
				} else binding.image.removeAttribute("src");
			} else if (entry.url) {
				binding.element.style.setProperty("--group-item-bg-image", `url("${entry.url}")`);
			} else {
				binding.element.style.removeProperty("--group-item-bg-image");
			}
		}
	};
	const reset = () => {
		generation++;
		for (const entry of entries.values()) {
			entry.controller?.abort();
			clearUrl(entry);
			entry.state = "failed";
			update(entry);
		}
		entries.clear();
		activeReads = 0;
		scope = null;
	};
	const pump = () => {
		if (!scope) return;
		for (const entry of entries.values()) {
			if (activeReads >= maxConcurrentReads) break;
			if (entry.state !== "queued" || !entry.bindings.size) continue;
			const requestScope = scope;
			const requestGeneration = generation;
			const controller = new AbortController();
			entry.controller = controller;
			entry.state = "loading";
			activeReads++;
			update(entry);
			void client.read(entry.id, requestScope, controller.signal).then(async blob => {
				if (controller.signal.aborted || requestGeneration !== generation || entries.get(entry.id) !== entry) return;
				const url = URL.createObjectURL(blob);
				const image = new Image();
				image.src = url;
				try { await image.decode(); }
				catch (error) { URL.revokeObjectURL(url); throw error; }
				if (controller.signal.aborted || requestGeneration !== generation || entries.get(entry.id) !== entry) {
					URL.revokeObjectURL(url);
					return;
				}
				clearUrl(entry);
				entry.url = url;
				entry.state = "ready";
				update(entry);
			}).catch(error => {
				if (controller.signal.aborted || requestGeneration !== generation || entries.get(entry.id) !== entry) return;
				console.error("Failed to read a private canvas image.", error);
				clearUrl(entry);
				entry.state = "failed";
				update(entry);
				if (error instanceof NotesAssetRequestError && error.status === 401) onAuthError();
			}).finally(() => {
				if (requestGeneration !== generation) return;
				activeReads--;
				entry.controller = null;
				pump();
			});
		}
	};
	const getEntry = (id: string): Entry => {
		let entry = entries.get(id);
		if (!entry) {
			entry = { id, bindings: new Set(), url: null, state: "queued", controller: null, previewRevision: null };
			entries.set(id, entry);
		}
		return entry;
	};
	return {
		beginRender: (nextScope: NotesAssetScope | null) => {
			if (!nextScope || !scope || assetScopeKey(nextScope) !== assetScopeKey(scope)) reset();
			scope = nextScope;
			for (const entry of entries.values()) entry.bindings.clear();
		},
		endRender: () => {
			for (const [id, entry] of entries) {
				if (entry.bindings.size) continue;
				entry.controller?.abort();
				clearUrl(entry);
				entries.delete(id);
			}
			pump();
		},
		bind: (id: string, element: HTMLElement) => {
			const previous = bindings.get(element);
			if (previous && previous.entry === entries.get(id)) {
				previous.entry.bindings.add(previous.binding);
				update(previous.entry);
				return;
			}
			element.querySelector(".asset-read-feedback")?.remove();
			if (!scope) {
				const feedback = document.createElement("span");
				feedback.className = "asset-read-feedback";
				feedback.textContent = "Private image unavailable in this environment.";
				element.appendChild(feedback);
				element.dataset.assetState = "failed";
				return;
			}
			const entry = getEntry(id);
			const feedback = document.createElement("span");
			feedback.className = "asset-read-feedback";
			feedback.setAttribute("role", "status");
			feedback.appendChild(document.createTextNode(""));
			const retry = document.createElement("button");
			retry.type = "button";
			retry.textContent = "Retry";
			retry.addEventListener("click", () => {
				if (entries.get(id) !== entry || entry.state !== "failed") return;
				entry.state = "queued";
				pump();
			});
			for (const name of ["pointerdown", "click", "dblclick", "keydown"] as const) {
				feedback.addEventListener(name, event => event.stopPropagation());
			}
			feedback.appendChild(retry);
			element.appendChild(feedback);
			const binding = { element, feedback, image: element.querySelector("img") };
			entry.bindings.add(binding);
			bindings.set(element, { entry, binding });
			update(entry);
			pump();
		},
		preview: (id: string, file: File, revision: number) => {
			const entry = getEntry(id);
			entry.controller?.abort();
			clearUrl(entry);
			entry.url = URL.createObjectURL(file);
			entry.state = "ready";
			entry.previewRevision = revision;
			update(entry);
		},
		acknowledge: (revision: number | null) => {
			if (revision === null) return;
			for (const entry of entries.values()) {
				if (entry.previewRevision !== null && entry.previewRevision <= revision) {
					entry.previewRevision = null;
					clearUrl(entry);
					entry.state = "queued";
				} else if (entry.state === "failed") entry.state = "queued";
			}
			pump();
		},
		reset,
	};
}
