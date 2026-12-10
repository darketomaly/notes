import { expect, test } from "@playwright/test";
import { createShareCollaboratorPopoverControls } from "../src/scripts/canvas/share-collaborator-popover-controls";

for (const mode of ["sync", "async", "throw", "reject"] as const) {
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
				<span id="username"></span>
				<button id="remove">Remove access</button>
			</div>
		`);
		const options = await page.evaluateHandle((mode) => {
			const shareToolbar = document.querySelector<HTMLElement>("#toolbar");
			const popover = document.querySelector<HTMLElement>("#popover");
			const profileAvatar = document.querySelector<HTMLImageElement>("#avatar");
			const profileUsername = document.querySelector<HTMLElement>("#username");
			const removeAccessAction = document.querySelector<HTMLButtonElement>("#remove");
			if (!shareToolbar || !popover || !profileAvatar || !profileUsername || !removeAccessAction) {
				throw new Error("Missing collaborator popover fixture.");
			}
			const calls: string[] = [];
			return {
				shareToolbar, popover, profileAvatar, profileUsername, removeAccessAction, calls,
				onRemoveAccess: (collaborator: { login: string }) => {
					calls.push(collaborator.login);
					if (calls.length === 1 && mode === "throw") throw new Error("Synthetic synchronous failure.");
					if (calls.length === 1 && mode === "reject") return Promise.reject(new Error("Synthetic async failure."));
					if (mode === "async") return Promise.resolve();
				},
			};
		}, mode);
		const controls = await page.evaluateHandle(createShareCollaboratorPopoverControls, options);
		await controls.evaluate((controller) => controller.open({
			grantId: "grant-1", login: "octocat", profileUrl: "",
			avatarUrl: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E",
		}));
		await page.getByRole("button", { name: "Remove access" }).click();
		if (mode === "throw" || mode === "reject") {
			await expect(page.locator("#popover")).toBeVisible();
			await expect(page.locator("#remove")).toBeEnabled();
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
