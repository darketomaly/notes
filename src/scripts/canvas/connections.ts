import { type Connection, type Point, type SVG_NS } from "./model";
import { getClosestAnchor, layoutConnections } from "./connection-layout";

function getElementBounds(element: HTMLElement) {
	return {
		x: element.offsetLeft,
		y: element.offsetTop,
		width: element.offsetWidth,
		height: element.offsetHeight,
	};
}

export function getElementCenter(element: HTMLElement): Point {
	return {
		x: element.offsetLeft + element.offsetWidth / 2,
		y: element.offsetTop + element.offsetHeight / 2,
	};
}

export function getClosestEdgeAnchor(element: HTMLElement, targetPoint: Point): Point {
	return getClosestAnchor(getElementBounds(element), targetPoint);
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

	const connectedIds = new Set(connections.flatMap(connection => [connection.fromItemId, connection.toItemId]));
	const bounds = new Map(
		Array.from(connectedIds).flatMap(id => {
			const element = itemElements.get(id);
			return element ? [[id, getElementBounds(element)] as const] : [];
		}),
	);
	const layouts = layoutConnections(connections, bounds);

	for (const { connection, from, to } of layouts) {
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

	return layouts.map(layout => layout.connection);
}
