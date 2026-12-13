export function isCanvasDevelopmentHostname(hostname: string): boolean {
	const host = hostname.trim().toLowerCase();
	if (host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1") {
		return true;
	}
	const parts = host.split(".");
	return parts.length === 4 && parts[0] === "192" && parts[1] === "168" &&
		parts.slice(2).every((part) => /^(0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255);
}

export function isCanvasDevelopmentEnvironment(): boolean {
	const location = (globalThis as { location?: { hostname?: unknown } }).location;
	return typeof location?.hostname === "string" && isCanvasDevelopmentHostname(location.hostname);
}
