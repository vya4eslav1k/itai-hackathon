import { useEffect, useRef, useState } from "react";

export const truckColors = ["#294fbb", "#0f785d", "#8e42a8", "#ad5b11", "#a42e51"];

const fixtureCoordinates = {
    A: [0, 0.4],
    B: [0.16, 1],
    C: [1.32, 0],
    D: [2.16, 0.65],
    X: [0.91, 0.55],
};

function fitNodes(nodes, width, height) {
    const coordinates = nodes.map((node, index) => {
        if (node.x_km != null && node.y_km != null) {
            return [node.x_km, node.y_km];
        }
        const angle = 2 * Math.PI * index / nodes.length;
        return fixtureCoordinates[node.id] ?? [Math.cos(angle), Math.sin(angle)];
    });
    const xs = coordinates.map(([x]) => x);
    const ys = coordinates.map(([, y]) => y);
    const spanX = Math.max(...xs) - Math.min(...xs);
    const spanY = Math.max(...ys) - Math.min(...ys);
    const padding = Math.min(64, width * 0.15, height * 0.17);
    const scale = Math.min((width - padding * 2) / Math.max(spanX, 1), (height - padding * 2) / Math.max(spanY, 1));
    const offsetX = (width - spanX * scale) / 2 - Math.min(...xs) * scale;
    const offsetY = (height - spanY * scale) / 2 - Math.min(...ys) * scale;
    return new Map(nodes.map((node, index) => {
        const [x, y] = coordinates[index];
        return [node.id, { x: x * scale + offsetX, y: y * scale + offsetY }];
    }));
}

function drawLine(context, from, to, color, width, dashed = false) {
    context.beginPath();
    context.strokeStyle = color;
    context.lineWidth = width;
    context.lineCap = "round";
    context.setLineDash(dashed ? [7, 5] : []);
    context.moveTo(from.x, from.y);
    context.lineTo(to.x, to.y);
    context.stroke();
    context.setLineDash([]);
}

function drawCircle(context, point, radius, fill, border = null) {
    context.beginPath();
    context.arc(point.x, point.y, radius, 0, Math.PI * 2);
    context.fillStyle = fill;
    context.fill();
    if (border) {
        context.lineWidth = 2;
        context.strokeStyle = border;
        context.stroke();
    }
}

export function ScenarioMap({ scenario, result, minute, stock, closed, selection }) {
    const canvas = useRef(null);
    const [viewport, setViewport] = useState({ width: 0, height: 0 });

    useEffect(() => {
        const observer = new ResizeObserver(([entry]) => {
            setViewport({ width: entry.contentRect.width, height: entry.contentRect.height });
        });
        observer.observe(canvas.current);
        return () => observer.disconnect();
    }, []);

    useEffect(() => {
        const { width, height } = viewport;
        if (!width || !height) {
            return;
        }

        const scale = window.devicePixelRatio || 1;
        const element = canvas.current;
        if (element.width !== Math.round(width * scale) || element.height !== Math.round(height * scale)) {
            element.width = Math.round(width * scale);
            element.height = Math.round(height * scale);
        }
        const context = element.getContext("2d");
        context.setTransform(scale, 0, 0, scale, 0, 0);
        context.clearRect(0, 0, width, height);

        const points = fitNodes(scenario.nodes, width, height);
        const edges = new Map(scenario.edges.map((edge) => [edge.id, edge]));
        const drawn = new Set();

        for (const edge of scenario.edges) {
            const key = [edge.from, edge.to].sort().join("/");
            if (drawn.has(key)) {
                continue;
            }
            drawn.add(key);
            drawLine(context, points.get(edge.from), points.get(edge.to), "#b0bfd0", 2);
        }

        result.trucks.forEach((truck, index) => {
            for (const movement of truck.movements) {
                if (movement.depart_minute > minute) {
                    break;
                }
                const edge = edges.get(movement.edge_id);
                drawLine(context, points.get(edge.from), points.get(edge.to), truckColors[index], 3);
            }
        });

        const selected = edges.get(selection);
        if (selected) {
            drawLine(context, points.get(selected.from), points.get(selected.to), "#4d65ac", 6);
        }
        for (const id of closed) {
            const edge = edges.get(id);
            if (edge) {
                drawLine(context, points.get(edge.from), points.get(edge.to), "#ae3d35", 4, true);
            }
        }

        for (const point of points.values()) {
            drawCircle(context, point, 2.4, "#7790a9");
        }
        const showLabels = scenario.stations.length <= 12;
        for (const station of scenario.stations) {
            const point = points.get(station.node_id);
            const balance = stock[station.id] - station.target;
            const color = balance === 0 ? "#426481" : balance > 0 ? "#087653" : "#b33d36";
            drawCircle(context, point, showLabels ? 7 : 5, "#f7fbff", color);
            if (showLabels) {
                context.fillStyle = "#29425c";
                context.font = "600 12px system-ui";
                const label = station.id + " · " + stock[station.id] + "/" + station.target;
                const fitsOnRight = point.x + 11 + context.measureText(label).width < width - 6;
                context.textAlign = fitsOnRight ? "left" : "right";
                context.fillText(label, point.x + (fitsOnRight ? 11 : -11), point.y - 9);
            }
        }

        result.trucks.forEach((trace, index) => {
            const truck = scenario.trucks.find((candidate) => candidate.id === trace.truck_id);
            let position = points.get(truck.start_node_id);
            for (const movement of trace.movements) {
                if (movement.depart_minute > minute) {
                    break;
                }
                const edge = edges.get(movement.edge_id);
                const from = points.get(edge.from);
                const to = points.get(edge.to);
                const ratio = Math.min(1, (minute - movement.depart_minute) / (movement.arrive_minute - movement.depart_minute));
                position = { x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio };
            }
            drawCircle(context, position, 8, truckColors[index], "#fff");
        });
    }, [viewport, scenario, result, minute, stock, closed, selection]);

    return <canvas ref={canvas} className="network" role="img" aria-label="Граф дорог, парковок и фургонов" />;
}
