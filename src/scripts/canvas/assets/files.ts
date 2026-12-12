export function pickCanvasImageFile(signal: AbortSignal, privateAssets: boolean): Promise<File | null> {
	return new Promise((resolve, reject) => {
		signal.throwIfAborted();
		const picker = document.createElement("input");
		picker.type = "file";
		picker.accept = privateAssets ? "image/png,image/jpeg,image/webp,image/gif" : "image/*";
		picker.hidden = true;
		document.body.appendChild(picker);
		const cleanup = () => {
			picker.remove();
			signal.removeEventListener("abort", abort);
		};
		const abort = () => { cleanup(); reject(signal.reason); };
		signal.addEventListener("abort", abort, { once: true });
		picker.addEventListener("change", () => { const file = picker.files?.[0] ?? null; cleanup(); resolve(file); });
		picker.addEventListener("cancel", () => { cleanup(); resolve(null); });
		picker.click();
	});
}

export async function readLegacyCanvasImage(file: File, signal: AbortSignal): Promise<{ src: string; width: number; height: number }> {
	if (!file.type.startsWith("image/")) throw new Error("Choose an image file.");
	const src = await new Promise<string>((resolve, reject) => {
		const reader = new FileReader();
		const abort = () => reader.abort();
		const cleanup = () => signal.removeEventListener("abort", abort);
		signal.throwIfAborted();
		signal.addEventListener("abort", abort, { once: true });
		reader.onload = () => {
			cleanup();
			if (typeof reader.result === "string") resolve(reader.result);
			else reject(new Error("Could not read the image file."));
		};
		reader.onerror = () => { cleanup(); reject(reader.error ?? new Error("Could not read the image file.")); };
		reader.onabort = () => { cleanup(); reject(signal.reason); };
		reader.readAsDataURL(file);
	});
	const image = new Image();
	image.src = src;
	await image.decode();
	signal.throwIfAborted();
	return { src, ...initialImageSize(image.naturalWidth, image.naturalHeight) };
}

export function initialImageSize(width: number, height: number): { width: number; height: number } {
	const ratio = Math.min(1, 360 / width, 260 / height);
	return { width: Math.max(100, Math.round(width * ratio)), height: Math.max(80, Math.round(height * ratio)) };
}
