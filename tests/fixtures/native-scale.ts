import { test as base } from "@playwright/test";

export { expect } from "@playwright/test";

export const test = base.extend({
	context: async ({
		playwright, browserName, channel, headless, launchOptions, contextOptions,
		acceptDownloads, baseURL, bypassCSP, clientCertificates, colorScheme, extraHTTPHeaders,
		forcedColors, geolocation, hasTouch, httpCredentials, ignoreHTTPSErrors, isMobile,
		javaScriptEnabled, locale, offline, permissions, proxy, reducedMotion, screen,
		serviceWorkers, storageState, timezoneId, userAgent, viewport, deviceScaleFactor,
		actionTimeout, navigationTimeout,
	}, use) => {
		// OOPIF viewport sizes require native renderer DPI to match emulated DPI.
		const args = [...(launchOptions.args ?? [])];
		if (browserName === "chromium") {
			args.push(`--force-device-scale-factor=${contextOptions.deviceScaleFactor ?? deviceScaleFactor ?? 1}`);
		}
		const browser = await playwright[browserName].launch({
			...launchOptions,
			channel,
			headless,
			args,
		});
		try {
			const context = await browser.newContext({
				acceptDownloads, baseURL, bypassCSP, clientCertificates, colorScheme, extraHTTPHeaders,
				forcedColors, geolocation, hasTouch, httpCredentials, ignoreHTTPSErrors, isMobile,
				javaScriptEnabled, locale, offline, permissions, proxy, reducedMotion, screen,
				serviceWorkers, storageState, timezoneId, userAgent, viewport, deviceScaleFactor,
				...contextOptions,
			});
			context.setDefaultTimeout(actionTimeout);
			context.setDefaultNavigationTimeout(navigationTimeout);
			await use(context);
		} finally {
			await browser.close();
		}
	},
});
