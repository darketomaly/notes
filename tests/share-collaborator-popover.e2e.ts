import { expect, test } from "@playwright/test";
import { createShareCollaboratorPopoverControls } from "../src/scripts/canvas/share-collaborator-popover-controls";

for (const mode of ["sync", "async", "throw", "reject", "held-success", "held-reject"] as const) {
	test(`collaborator removal handles ${mode} callbacks`, async ({ page }) => {
		const pageErrors: string[] = [];
		const removalErrors: string[] = [];
		page.on("pageerror", (error) => pageErrors.push(error.message));
		page.on("console", (message) => {
			if (message.type() === "error" && message.text().startsWith("Failed to remove collaborator access.")) {
				removalErrors.push(message.text());
			}
		});
		await page.setContent(`
			<div id="toolbar"></div>
			<div id="popover" hidden>
				<img id="avatar" alt="">
				<span id="fallback" hidden>?</span>
				<span id="username"></span>
				<p id="summary"></p><ul id="sources"></ul><p id="feedback"></p>
			</div>
		`);
		const options = await page.evaluateHandle((mode) => {
			const shareToolbar = document.querySelector<HTMLElement>("#toolbar");
			const popover = document.querySelector<HTMLElement>("#popover");
			const profileAvatar = document.querySelector<HTMLImageElement>("#avatar");
			const profileUsername = document.querySelector<HTMLElement>("#username");
			const profileAvatarFallback = document.querySelector<HTMLElement>("#fallback");
			const accessSummary = document.querySelector<HTMLElement>("#summary");
			const accessSources = document.querySelector<HTMLElement>("#sources");
			const feedback = document.querySelector<HTMLElement>("#feedback");
			if (!shareToolbar || !popover || !profileAvatar || !profileUsername ||
				!profileAvatarFallback || !accessSummary || !accessSources || !feedback) {
				throw new Error("Missing collaborator popover fixture.");
			}
			const calls: string[] = [];
			const pending = Promise.withResolvers<void>();
			return {
				shareToolbar, popover, profileAvatar, profileUsername, profileAvatarFallback,
				accessSummary, accessSources, feedback, calls,
				settle: () => mode === "held-reject" ? pending.reject(new Error("Late failure.")) : pending.resolve(),
				onRemoveAccess: (collaborator: { displayName: string }) => {
					calls.push(collaborator.displayName);
					if (calls.length === 1 && mode === "throw") throw new Error("Synthetic synchronous failure.");
					if (calls.length === 1 && mode === "reject") return Promise.reject(new Error("Synthetic async failure."));
					if (mode === "async") return Promise.resolve();
					if (mode === "held-success" || mode === "held-reject") return pending.promise;
				},
			};
		}, mode);
		const controls = await page.evaluateHandle(createShareCollaboratorPopoverControls, options);
		await controls.evaluate((controller) => controller.open({
			principalUserId: 8, principalLogin: "octocat", principalAvatarUrl: null,
			displayName: "octocat", effectiveRole: "editor", grants: [{
				grantId: "1", role: "editor", isInherited: false, canManage: true,
				grantingScope: { boardId: "home", boardTitle: "Home" },
			}],
			avatarUrl: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E",
		}));
		await page.getByRole("button", { name: "Remove access" }).click();
		if (mode === "held-success" || mode === "held-reject") {
			await expect(page.getByRole("button", { name: "Remove access" })).toBeDisabled();
			await controls.evaluate((controller) => controller.close());
			await expect(page.locator("#popover")).toBeHidden();
			await controls.evaluate((controller) => controller.open({
				principalUserId: 9, principalLogin: "another-user", principalAvatarUrl: null,
				displayName: "another-user", avatarUrl: null, effectiveRole: "viewer",
				grants: [{ grantId: "2", role: "viewer", isInherited: false, canManage: true,
					grantingScope: { boardId: "other", boardTitle: "Other" } }],
			}));
			await options.evaluate(async (options) => { options.settle(); await Promise.resolve(); await Promise.resolve(); });
			await expect(page.locator("#popover")).toBeVisible();
			await expect(page.locator("#username")).toHaveText("another-user");
			await expect(page.getByRole("button", { name: "Remove access" })).toBeEnabled();
			await expect(page.locator("#feedback")).toBeEmpty();
			expect(pageErrors).toEqual([]);
			expect(removalErrors).toHaveLength(mode === "held-reject" ? 1 : 0);
			return;
		}
		if (mode === "throw" || mode === "reject") {
			await expect(page.locator("#popover")).toBeVisible();
			await expect(page.getByRole("button", { name: "Remove access" })).toBeEnabled();
			await expect.poll(() => removalErrors.length).toBe(1);
			await page.getByRole("button", { name: "Remove access" }).click();
		}
		await expect(page.locator("#popover")).toBeHidden();
		expect(await options.evaluate((options) => options.calls)).toEqual(
			mode === "throw" || mode === "reject" ? ["octocat", "octocat"] : ["octocat"],
		);
		expect(pageErrors).toEqual([]);
		expect(removalErrors).toHaveLength(mode === "throw" || mode === "reject" ? 1 : 0);
	});
}
