import { defineConfig } from "@playwright/test";

export default defineConfig({
	testDir: "./tests",
	testMatch: "**/*.e2e.ts",
	fullyParallel: true,
	use: {
		browserName: "chromium",
		channel: process.platform === "win32" ? "msedge" : undefined,
		trace: "retain-on-failure",
	},
	webServer: {
		command: "npm run start",
		url: "http://127.0.0.1:4387",
		env: { HOST: "127.0.0.1", PORT: "4387" },
	},
});
