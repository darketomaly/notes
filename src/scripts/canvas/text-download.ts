import type { Board } from "./model";

const BLOCK_TAGS = new Set(["DIV", "P", "LI", "UL", "OL", "BLOCKQUOTE", "PRE", "H1", "H2", "H3", "H4", "H5", "H6"]);
const OMITTED_TAGS = new Set(["SCRIPT", "STYLE", "TEMPLATE", "NOSCRIPT"]);

function noteText(html: string): string {
	const template = document.createElement("template");
	template.innerHTML = html;
	let text = "";
	let trailingBlockBreak = false;
	const visit = (node: Node): void => {
		if (node.nodeType === Node.TEXT_NODE) {
			const value = node.textContent ?? "";
			if (value) {
				text += value;
				trailingBlockBreak = false;
			}
			return;
		}
		if (!(node instanceof Element) || OMITTED_TAGS.has(node.tagName)) return;
		if (node.tagName === "BR") {
			text += "\n";
			trailingBlockBreak = false;
			return;
		}
		const block = BLOCK_TAGS.has(node.tagName);
		if (block && text && !text.endsWith("\n")) text += "\n";
		for (const child of node.childNodes) visit(child);
		if (block && text && !text.endsWith("\n")) {
			text += "\n";
			trailingBlockBreak = true;
		}
	};
	for (const node of template.content.childNodes) visit(node);
	if (trailingBlockBreak) text = text.slice(0, -1);
	return text.replace(/\u00a0/g, " ").replace(/\r\n?/g, "\n");
}

export function createCanvasTextExport(rootBoard: Board, canReadBoard: (id: string) => boolean): string {
	if (!canReadBoard(rootBoard.id)) throw new Error("Downloading notes requires readable document access.");
	const sections = ["Notes text export\nImages, backgrounds, formatting and layout are not included."];
	const visit = (board: Board, parents: string[]): void => {
		if (!canReadBoard(board.id)) return;
		const path = [...parents, board.title];
		const lines = [`# ${path.join(" / ")}`];
		let noteNumber = 0;
		for (const item of board.items) {
			if (item.type === "organizer") lines.push(`Organizer: ${item.title}`);
			if (item.type === "note") lines.push(`Note ${++noteNumber}\n${noteText(item.htmlContent)}`);
		}
		sections.push(lines.join("\n\n"));
		for (const item of board.items) {
			if (item.type === "group") visit(item.board, path);
		}
	};
	visit(rootBoard, []);
	return `${sections.join("\n\n")}\n`;
}

export function createCanvasTextDownloadController({
	button, canvas, canDownload, getRootBoard, canReadBoard, onError,
}: {
	button: HTMLButtonElement;
	canvas: HTMLElement;
	canDownload: () => boolean;
	getRootBoard: () => Board;
	canReadBoard: (id: string) => boolean;
	onError: (error: unknown) => void;
}) {
	let composing = false;
	const beginComposition = () => { composing = true; };
	const endComposition = () => { composing = false; };
	const stop = (event: Event) => {
		event.stopPropagation();
		if (event.type === "pointerdown") event.preventDefault();
	};
	const download = (event: Event) => {
		event.stopPropagation();
		try {
			if (!canDownload()) throw new Error("Downloading notes requires access to your own document.");
			if (composing) throw new Error("Finish composing your text before downloading notes.");
			const text = createCanvasTextExport(getRootBoard(), canReadBoard);
			const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
			const link = document.createElement("a");
			link.href = url;
			link.download = "notes-export.txt";
			try {
				document.body.appendChild(link);
				link.click();
			} finally {
				link.remove();
				setTimeout(() => URL.revokeObjectURL(url), 1_000);
			}
		} catch (error) {
			onError(error);
		}
	};
	canvas.addEventListener("compositionstart", beginComposition);
	canvas.addEventListener("compositionend", endComposition);
	canvas.addEventListener("focusout", endComposition);
	button.addEventListener("pointerdown", stop);
	button.addEventListener("dblclick", stop);
	button.addEventListener("wheel", stop);
	button.addEventListener("click", download);
	return {
		sync: () => {
			button.hidden = !canDownload();
			if (button.hidden) composing = false;
		},
		dispose: () => {
			canvas.removeEventListener("compositionstart", beginComposition);
			canvas.removeEventListener("compositionend", endComposition);
			canvas.removeEventListener("focusout", endComposition);
			button.removeEventListener("pointerdown", stop);
			button.removeEventListener("dblclick", stop);
			button.removeEventListener("wheel", stop);
			button.removeEventListener("click", download);
		},
	};
}
