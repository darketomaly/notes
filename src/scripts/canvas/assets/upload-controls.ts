import { CanvasCloudRetryExhaustedError } from "../cloud-requests";
import { NotesAssetRequestError, type AssetUploadAttempt, type AssetUploadPhase, type NotesAssetsClient } from "./client";
import { assetScopeKey, type NotesAsset, type NotesAssetScope } from "./contracts";
import { pickCanvasImageFile, readLegacyCanvasImage } from "./files";

export interface CanvasImageSource {
	asset?: NotesAsset;
	src?: string;
	width: number;
	height: number;
	file: File;
}

interface UploadTarget {
	label: string;
	isCurrent: () => boolean;
	commit: (source: CanvasImageSource, scope: NotesAssetScope) => void;
}

interface UploadJob {
	scope: NotesAssetScope;
	target: UploadTarget;
	controller: AbortController;
	file: File | null;
	attempt: AssetUploadAttempt | null;
	failed: boolean;
}

export function createCanvasAssetUploadControls({
	element, client, getScope, privateAssets, onAuthError,
}: {
	element: HTMLElement;
	client: NotesAssetsClient;
	getScope: () => NotesAssetScope | null;
	privateAssets: boolean;
	onAuthError: () => void;
}) {
	const label = element.querySelector("[data-asset-upload-label]");
	const retry = element.querySelector("[data-asset-upload-retry]");
	const cancel = element.querySelector("[data-asset-upload-cancel]");
	const progress = element.querySelector("progress");
	if (!(label instanceof HTMLElement) || !(retry instanceof HTMLButtonElement) ||
		!(cancel instanceof HTMLButtonElement) || !(progress instanceof HTMLProgressElement)) {
		throw new Error("Asset upload controls are missing.");
	}
	const events = new AbortController();
	let job: UploadJob | null = null;
	const isCurrent = (candidate: UploadJob): boolean => {
		const scope = getScope();
		return job === candidate && !candidate.controller.signal.aborted && scope !== null &&
			assetScopeKey(scope) === assetScopeKey(candidate.scope) && candidate.target.isCurrent();
	};
	const reset = () => {
		job?.controller.abort();
		job = null;
		element.hidden = true;
	};
	const sync = () => {
		if (job && !isCurrent(job)) reset();
		retry.disabled = !navigator.onLine;
	};
	const showPhase = (candidate: UploadJob, phase: AssetUploadPhase) => {
		if (!isCurrent(candidate)) return;
		const messages: Record<AssetUploadPhase, string> = {
			preparing: "Preparing", reserving: "Reserving", uploading: "Uploading", finalizing: "Finalizing", retrying: "Retrying",
		};
		label.textContent = `${messages[phase]} ${candidate.target.label}...`;
		element.hidden = false;
		element.dataset.state = "working";
		progress.hidden = false;
		retry.hidden = true;
	};
	const run = async (candidate: UploadJob) => {
		if (!isCurrent(candidate)) return;
		candidate.failed = false;
		showPhase(candidate, "preparing");
		try {
			const file = candidate.file ?? await pickCanvasImageFile(candidate.controller.signal, privateAssets);
			if (!isCurrent(candidate)) return;
			if (!file) { reset(); return; }
			candidate.file = file;
			let source: CanvasImageSource;
			if (privateAssets) {
				candidate.attempt ??= await client.prepare(file, candidate.scope, candidate.controller.signal);
				const asset = await client.upload(candidate.attempt, candidate.scope, candidate.controller.signal,
					phase => showPhase(candidate, phase));
				if (asset.width === null || asset.height === null) throw new Error("Finalized image dimensions are missing.");
				source = { asset, file, width: asset.width, height: asset.height };
			} else {
				source = { file, ...await readLegacyCanvasImage(file, candidate.controller.signal) };
			}
			if (!isCurrent(candidate)) return;
			candidate.target.commit(source, candidate.scope);
			reset();
		} catch (error) {
			if (candidate.controller.signal.aborted || !isCurrent(candidate)) return;
			console.error("Canvas image upload failed.", error);
			const cause = error instanceof CanvasCloudRetryExhaustedError ? error.lastError : error;
			if (cause instanceof NotesAssetRequestError && cause.status === 401) {
				reset();
				onAuthError();
				return;
			}
			candidate.failed = true;
			element.dataset.state = "failed";
			progress.hidden = true;
			const terminal = cause instanceof NotesAssetRequestError && [400, 401, 403, 410, 413, 415].includes(cause.status);
			retry.hidden = terminal || candidate.file === null;
			retry.disabled = !navigator.onLine;
			label.textContent = `${candidate.target.label} failed: ${cause instanceof Error ? cause.message : "Could not upload the image."}`;
		}
	};
	retry.addEventListener("click", () => { if (job?.failed && navigator.onLine) void run(job); }, { signal: events.signal });
	cancel.addEventListener("click", reset, { signal: events.signal });
	for (const name of ["pointerdown", "click", "dblclick", "keydown"] as const) {
		element.addEventListener(name, event => event.stopPropagation(), { signal: events.signal });
	}
	window.addEventListener("online", sync, { signal: events.signal });
	window.addEventListener("offline", sync, { signal: events.signal });
	return {
		start: (target: UploadTarget) => {
			const scope = getScope();
			if (!scope) return;
			if (job) {
				element.hidden = false;
				label.textContent = "Finish or cancel the current image upload first.";
				return;
			}
			job = { target, scope, controller: new AbortController(), file: null, attempt: null, failed: false };
			void run(job);
		},
		sync, reset,
		dispose: () => { reset(); events.abort(); },
	};
}
