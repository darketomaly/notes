import { describe, expect, it, vi } from "vitest";
import { isCanvasDevelopmentHostname, parseCanvasDevelopmentLanHosts } from "./development-origin";

describe("canvas development origins", () => {
	it("preserves loopback development without a LAN opt-in", () => {
		for (const host of ["localhost", " LOCALHOST ", "127.0.0.1", "[::1]", "::1"]) {
			expect(isCanvasDevelopmentHostname(host, [])).toBe(true);
		}
		expect(isCanvasDevelopmentHostname("192.168.50.10", [])).toBe(false);
	});

	it("enables only the exact configured private IPv4 addresses", () => {
		const hosts = parseCanvasDevelopmentLanHosts(" 192.168.50.10,10.0.0.2,172.16.0.1,172.31.255.254 ");
		for (const host of hosts) expect(isCanvasDevelopmentHostname(` ${host} `, hosts)).toBe(true);
		for (const host of ["192.168.50.11", "10.0.0.3", "172.15.0.1", "172.32.0.1"]) {
			expect(isCanvasDevelopmentHostname(host, hosts)).toBe(false);
		}
	});

	it("cannot enable public addresses, domains, aliases or URL-shaped inputs", () => {
		for (const host of [
			"notes.darketomaly.com", "8.8.8.8", "0.0.0.0", "169.254.1.2", "192.168.050.10",
			"192.168.50.256", "192.168.50.10.", "http://192.168.50.10", "192.168.50.10:4321", "*.test",
		]) {
			expect(isCanvasDevelopmentHostname(host, [host])).toBe(false);
		}
	});

	it("logs invalid configuration and disables the entire LAN allowlist", () => {
		const error = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			for (const invalid of ["8.8.8.8", "*.test", "http://192.168.50.10", "192.168.50.10:4321", ""]) {
				const hosts = parseCanvasDevelopmentLanHosts(`192.168.50.10,${invalid}`);
				expect(isCanvasDevelopmentHostname("192.168.50.10", hosts)).toBe(false);
			}
			expect(error).toHaveBeenCalledTimes(5);
			expect(error).toHaveBeenCalledWith(expect.stringContaining("LAN development mode is disabled."));
		} finally {
			error.mockRestore();
		}
	});
});
