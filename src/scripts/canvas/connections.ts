import { type Connection, type Point, type SVG_NS } from "./model";

export function getElementCenter(element: HTMLElement): Point {
	return {
		x: element.offsetLeft + element.offsetWidth / 2,
		y: element.offsetTop + element.offsetHeight / 2,
	};
}

export function getClosestEdgeAnchor(element: HTMLElement, targetPoint: Point): Point {
	const center = getElementCenter(element);
	const dx = targetPoint.x - center.x;
	const dy = targetPoint.y - center.y;

	if (Math.abs(dx) >= Math.abs(dy)) {
		return {
			x: dx >= 0 ? element.offsetLeft + element.offsetWidth : element.offsetLeft,
			y: center.y,
		};
	}

	return {
		x: center.x,
		y: dy >= 0 ? element.offsetTop + element.offsetHeight : element.offsetTop,
	};
}

interface RenderConnectionsLayerOptions {
	connections: Connection[];
	itemElements: Map<string, HTMLElement>;
	connectionsPermanent: SVGGElement;
	svgNs: typeof SVG_NS;
	markerEnd: string;
}

export function renderConnectionsLayer({
	connections,
	itemElements,
	connectionsPermanent,
	svgNs,
	markerEnd,
}: RenderConnectionsLayerOptions): Connection[] {
	const existingLines = new Map(Array.from(connectionsPermanent.querySelectorAll("line"), line => [
		JSON.stringify([line.dataset.connectionId, line.classList.contains("connection-hit-area")]), line,
	]));
	const retained = new Set<SVGLineElement>();

	const filteredConnections = connections.filter(
		(connection) =>
			itemElements.has(connection.fromItemId) && itemElements.has(connection.toItemId),
	);

	for (const connection of filteredConnections) {
		const fromElement = itemElements.get(connection.fromItemId);
		const toElement = itemElements.get(connection.toItemId);
		if (!fromElement || !toElement) {
			continue;
		}

		const fromCenter = getElementCenter(fromElement);
		const toCenter = getElementCenter(toElement);
		const from = getClosestEdgeAnchor(fromElement, toCenter);
		const to = getClosestEdgeAnchor(toElement, fromCenter);

		for (const hitArea of [true, false]) {
			const line = existingLines.get(JSON.stringify([connection.id, hitArea])) ?? document.createElementNS(svgNs, "line");
			const attributes = { x1: String(from.x), y1: String(from.y), x2: String(to.x), y2: String(to.y) };
			for (const [name, value] of Object.entries(attributes)) {
				if (line.getAttribute(name) !== value) line.setAttribute(name, value);
			}
			line.classList.add(hitArea ? "connection-hit-area" : "connection-line");
			line.dataset.connectionId = connection.id;
			if (!hitArea && line.getAttribute("marker-end") !== markerEnd) line.setAttribute("marker-end", markerEnd);
			retained.add(line);
			if (!line.isConnected) connectionsPermanent.appendChild(line);
		}
	}
	for (const line of existingLines.values()) if (!retained.has(line)) line.remove();

	return filteredConnections;
}
