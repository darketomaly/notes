import { describe, expect, it } from "vitest";
import { isCanvasDevelopmentHostname } from "./development-origin";

describe("canvas development origins", () => {
	it("preserves loopback development", () => {
		for (const host of ["localhost", " LOCALHOST ", "127.0.0.1", "[::1]", "::1"]) {
			expect(isCanvasDevelopmentHostname(host)).toBe(true);
		}
	});

	it("enables the entire 192.168 subnet without configuration", () => {
		for (const host of ["192.168.0.0", "192.168.50.10", "192.168.68.50", "192.168.68.51", "192.168.255.255"]) {
			expect(isCanvasDevelopmentHostname(` ${host} `)).toBe(true);
		}
	});

	it("rejects other networks, domains, malformed addresses and URL-shaped inputs", () => {
		for (const host of [
			"notes.darketomaly.com", "8.8.8.8", "0.0.0.0", "169.254.1.2", "10.0.0.2", "172.16.0.1",
			"192.167.50.10", "192.169.50.10", "192.168.050.10", "192.168.50.256", "192.168.256.10",
			"192.168.50", "192.168.50.10.", "192.168.50.10.example.com", "http://192.168.50.10",
			"192.168.50.10:4321", "*.test",
		]) {
			expect(isCanvasDevelopmentHostname(host)).toBe(false);
		}
	});
});
