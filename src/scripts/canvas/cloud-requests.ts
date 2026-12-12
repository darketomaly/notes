export type CanvasFetch = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
export type CanvasCloudRequestPhase = "requesting" | "retrying";

export const CLOUD_REQUEST_DEADLINE_MS = 15_000;
export const CLOUD_REQUEST_MAX_ATTEMPTS = 8;
const BASE_UPLOAD_BYTES = 1024 * 1024;
const UPLOAD_BYTES_PER_SECOND = 256 * 1024;
const MAX_UPLOAD_DEADLINE_MS = 120_000;
const RETRY_DELAY_BASE_MS = 1_000;
const RETRY_DELAY_MAX_MS = 30_000;
const MAX_TIMER_MS = 2_147_483_647;

export function getCanvasCloudJsonUploadDeadlineMs(body: string): number {
	const extraBytes = Math.max(0, new Blob([body]).size - BASE_UPLOAD_BYTES);
	return Math.min(MAX_UPLOAD_DEADLINE_MS,
		CLOUD_REQUEST_DEADLINE_MS + Math.ceil(extraBytes / UPLOAD_BYTES_PER_SECOND * 1_000));
}

export class CanvasCloudRequestError extends Error {
	constructor(public readonly status: number, message: string, public readonly retryAfterMs = 0) {
		super(message);
		this.name = "CanvasCloudRequestError";
	}
}

export class CanvasCloudTimeoutError extends Error {
	constructor(deadlineMs = CLOUD_REQUEST_DEADLINE_MS) {
		super(`Cloud request exceeded its ${deadlineMs / 1_000}-second deadline.`);
		this.name = "CanvasCloudTimeoutError";
	}
}

export class CanvasCloudRetryExhaustedError extends Error {
	public readonly retryNotBefore: number;
	constructor(public readonly lastError: unknown, public readonly attempts: number) {
		super(`Cloud request failed after ${attempts} attempts. Pending edits have not been confirmed saved.`);
		this.name = "CanvasCloudRetryExhaustedError";
		this.retryNotBefore = Date.now() + (lastError instanceof CanvasCloudRequestError ? lastError.retryAfterMs : 0);
	}
}

export function isTransientCloudError(error: unknown): boolean {
	return error instanceof CanvasCloudTimeoutError || error instanceof TypeError ||
		(error instanceof CanvasCloudRequestError && [408, 429, 500, 502, 503, 504].includes(error.status));
}

export function parseCloudRetryAfter(value: string | null, now = Date.now()): number {
	if (!value) return 0;
	if (/^\d+$/.test(value.trim())) {
		const milliseconds = Number(value) * 1_000;
		return Number.isFinite(milliseconds) ? milliseconds : 0;
	}
	const date = Date.parse(value);
	return Number.isFinite(date) ? Math.max(0, date - now) : 0;
}

function waitForRetry(delay: number, signal: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		signal.throwIfAborted();
		const until = Date.now() + delay;
		let timer: ReturnType<typeof setTimeout>;
		const abort = () => {
			clearTimeout(timer);
			reject(signal.reason);
		};
		const tick = () => {
			const remaining = until - Date.now();
			if (remaining > 0) {
				timer = setTimeout(tick, Math.min(remaining, MAX_TIMER_MS));
			} else {
				signal.removeEventListener("abort", abort);
				resolve();
			}
		};
		signal.addEventListener("abort", abort, { once: true });
		tick();
	});
}

async function requestWithDeadline<T>(
	operation: (signal: AbortSignal) => Promise<T>,
	signal: AbortSignal,
	deadlineMs = CLOUD_REQUEST_DEADLINE_MS,
): Promise<T> {
	signal.throwIfAborted();
	const controller = new AbortController();
	const abort = () => controller.abort(signal.reason);
	signal.addEventListener("abort", abort, { once: true });
	const timer = setTimeout(() => controller.abort(new CanvasCloudTimeoutError(deadlineMs)), deadlineMs);
	let stopListening = () => {};
	const interrupted = new Promise<never>((_resolve, reject) => {
		const onAbort = () => reject(controller.signal.reason);
		controller.signal.addEventListener("abort", onAbort, { once: true });
		stopListening = () => controller.signal.removeEventListener("abort", onAbort);
	});
	try {
		return await Promise.race([operation(controller.signal), interrupted]);
	} finally {
		clearTimeout(timer);
		stopListening();
		signal.removeEventListener("abort", abort);
		controller.abort();
	}
}

export async function requestCanvasCloudJson(
	fetchImpl: CanvasFetch,
	url: string,
	init: RequestInit,
	signal: AbortSignal = new AbortController().signal,
	retryNotBefore = 0,
	onProgress?: (phase: CanvasCloudRequestPhase) => void,
	deadlineMs = CLOUD_REQUEST_DEADLINE_MS,
): Promise<{ response: Response; payload: unknown }> {
	return requestCanvasCloudOperation(async requestSignal => {
		const response = await fetchImpl(url, { ...init, signal: requestSignal });
		if (!response.ok && response.status !== 401 && response.status !== 409) {
			throw new CanvasCloudRequestError(response.status,
				`Cloud request failed with status ${response.status}.`,
				parseCloudRetryAfter(response.headers.get("Retry-After")));
		}
		const payload: unknown = response.status === 401 ? null : await response.json();
		return { response, payload };
	}, signal, onProgress, deadlineMs, retryNotBefore);
}

export async function requestCanvasCloudOperation<T>(
	operation: (signal: AbortSignal) => Promise<T>,
	signal: AbortSignal,
	onProgress?: (phase: CanvasCloudRequestPhase) => void,
	deadlineMs = CLOUD_REQUEST_DEADLINE_MS,
	retryNotBefore = 0,
): Promise<T> {
	if (retryNotBefore > Date.now()) {
		onProgress?.("retrying");
		await waitForRetry(retryNotBefore - Date.now(), signal);
	}
	for (let attempt = 0; ; attempt += 1) {
		signal.throwIfAborted();
		onProgress?.("requesting");
		try {
			return await requestWithDeadline(operation, signal, deadlineMs);
		} catch (error) {
			signal.throwIfAborted();
			if (!isTransientCloudError(error)) throw error;
			if (attempt + 1 >= CLOUD_REQUEST_MAX_ATTEMPTS) {
				throw new CanvasCloudRetryExhaustedError(error, attempt + 1);
			}
			const jitter = Math.floor(Math.random() * Math.min(RETRY_DELAY_MAX_MS, RETRY_DELAY_BASE_MS * 2 ** attempt));
			onProgress?.("retrying");
			await waitForRetry(Math.max(jitter, error instanceof CanvasCloudRequestError ? error.retryAfterMs : 0), signal);
		}
	}
}
