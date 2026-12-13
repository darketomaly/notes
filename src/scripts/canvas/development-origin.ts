const configuredLanHosts = parseCanvasDevelopmentLanHosts(
	import.meta.env.PUBLIC_NOTES_DEVELOPMENT_HOSTS,
);

export function parseCanvasDevelopmentLanHosts(value: string | undefined): readonly string[] {
	if (!value?.trim()) return [];
	const hosts = value.split(",").map((host) => host.trim());
	if (hosts.some((host) => !isPrivateIpv4Hostname(host))) {
		console.error(
			"Invalid PUBLIC_NOTES_DEVELOPMENT_HOSTS. Use a comma-separated list of exact private IPv4 addresses, without URLs, ports or wildcards. LAN development mode is disabled.",
		);
		return [];
	}
	return hosts;
}

export function isCanvasDevelopmentHostname(
	hostname: string,
	lanHosts: readonly string[] = configuredLanHosts,
): boolean {
	const host = hostname.trim().toLowerCase();
	if (host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1") {
		return true;
	}
	return isPrivateIpv4Hostname(host) && lanHosts.includes(host);
}

export function isCanvasDevelopmentEnvironment(): boolean {
	const location = (globalThis as { location?: { hostname?: unknown } }).location;
	return typeof location?.hostname === "string" && isCanvasDevelopmentHostname(location.hostname);
}

function isPrivateIpv4Hostname(hostname: string): boolean {
	const parts = hostname.split(".");
	if (parts.length !== 4 || parts.some((part) => !/^(0|[1-9]\d{0,2})$/.test(part))) return false;
	const octets = parts.map(Number);
	if (octets.some((octet) => octet > 255)) return false;
	const [first, second] = octets;
	return first === 10 || (first === 172 && second >= 16 && second <= 31) ||
		(first === 192 && second === 168);
}
