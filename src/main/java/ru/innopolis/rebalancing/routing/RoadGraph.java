package ru.innopolis.rebalancing.routing;

import ru.innopolis.rebalancing.model.Scenario;
import ru.innopolis.rebalancing.model.Scenario.Edge;
import ru.innopolis.rebalancing.model.Scenario.Node;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.PriorityQueue;
import java.util.Set;

import static ru.innopolis.rebalancing.model.Scenario.MINUTE_TOLERANCE;

public final class RoadGraph {
    private final Map<String, Integer> nodeIndexes = new HashMap<>();
    private final Map<String, Link> links = new HashMap<>();
    private final List<Node> nodes;
    private final List<List<Link>> outgoing;
    private final Path[][] openPaths;
    private final boolean[][] openPathsComputed;
    private final double timeScale;

    public RoadGraph(Scenario scenario) {
        nodes = List.copyOf(scenario.nodes());
        outgoing = new ArrayList<>(nodes.size());
        for (int index = 0; index < nodes.size(); index++) {
            if (nodeIndexes.put(nodes.get(index).id(), index) != null) {
                throw new IllegalArgumentException("Duplicate node " + nodes.get(index).id());
            }
            outgoing.add(new ArrayList<>());
        }

        double minutesPerUnit = Double.POSITIVE_INFINITY;
        for (Edge edge : scenario.edges()) {
            int from = nodeIndex(edge.from());
            int to = nodeIndex(edge.to());
            double minutes = edge.minutes(scenario.period());
            if (!Double.isFinite(edge.distanceKm()) || edge.distanceKm() <= 0 || from == to) {
                throw new IllegalArgumentException("Invalid road " + edge.id());
            }
            Link link = new Link(edge, from, to, minutes);
            if (links.put(edge.id(), link) != null) {
                throw new IllegalArgumentException("Duplicate road " + edge.id());
            }
            outgoing.get(from).add(link);
            double separation = nodes.get(from).distanceTo(nodes.get(to));
            minutesPerUnit = separation > 0 ? Math.min(minutesPerUnit, minutes / separation) : minutesPerUnit;
        }

        boolean hasCoordinates = nodes.stream().allMatch(node -> node.xKm() != null && node.yKm() != null);
        timeScale = hasCoordinates && Double.isFinite(minutesPerUnit) ? minutesPerUnit : 0;
        openPaths = new Path[nodes.size()][nodes.size()];
        openPathsComputed = new boolean[nodes.size()][nodes.size()];
    }

    public Path fastestPath(String source, String target) {
        int from = nodeIndex(source);
        int to = nodeIndex(target);
        if (!openPathsComputed[from][to]) {
            openPaths[from][to] = search(from, to, Set.of());
            openPathsComputed[from][to] = true;
        }
        return openPaths[from][to];
    }

    public Path fastestPath(String source, String target, Set<String> blocked) {
        if (blocked.isEmpty()) {
            return fastestPath(source, target);
        }
        return search(nodeIndex(source), nodeIndex(target), blocked);
    }

    public Link link(String id) {
        Link link = links.get(id);
        if (link == null) {
            throw new IllegalArgumentException("Unknown road " + id);
        }
        return link;
    }

    public void requireNode(String id) {
        nodeIndex(id);
    }

    private Path search(int source, int target, Set<String> blocked) {
        double[] distances = new double[nodes.size()];
        double[] minutes = new double[nodes.size()];
        Arrays.fill(distances, Double.POSITIVE_INFINITY);
        Arrays.fill(minutes, Double.POSITIVE_INFINITY);
        distances[source] = 0;
        minutes[source] = 0;

        Link[] parents = new Link[nodes.size()];
        boolean[] closed = new boolean[nodes.size()];
        var open = new PriorityQueue<>(Comparator.comparingDouble(SearchEntry::priority)
                .thenComparingDouble(SearchEntry::distance)
                .thenComparingInt(SearchEntry::node));
        open.add(new SearchEntry(source, 0, 0, estimate(source, target)));

        while (!open.isEmpty()) {
            SearchEntry candidate = open.remove();
            int node = candidate.node();
            if (closed[node] || candidate.minutes() != minutes[node] || candidate.distance() != distances[node]) {
                continue;
            }
            if (node == target) {
                return reconstruct(source, target, parents, distances[target], minutes[target]);
            }
            closed[node] = true;
            for (Link link : outgoing.get(node)) {
                if (!closed[link.to()] && !blocked.contains(link.edge().id())) {
                    relax(link, target, distances, minutes, parents, open);
                }
            }
        }
        return null;
    }

    private void relax(Link link,
                       int target,
                       double[] distances,
                       double[] minutes,
                       Link[] parents,
                       PriorityQueue<SearchEntry> open) {
        int next = link.to();
        double distance = distances[link.from()] + link.edge().distanceKm();
        double time = minutes[link.from()] + link.minutes();
        if (time < minutes[next] - MINUTE_TOLERANCE
                || Math.abs(time - minutes[next]) <= MINUTE_TOLERANCE && distance < distances[next]) {
            distances[next] = distance;
            minutes[next] = time;
            parents[next] = link;
            open.add(new SearchEntry(next, time, distance, time + estimate(next, target)));
        }
    }

    private double estimate(int node, int target) {
        return timeScale * nodes.get(node).distanceTo(nodes.get(target));
    }

    private int nodeIndex(String id) {
        Integer index = nodeIndexes.get(id);
        if (index == null) {
            throw new IllegalArgumentException("Unknown node " + id);
        }
        return index;
    }

    private static Path reconstruct(int source, int target, Link[] parents, double distance, double minutes) {
        List<Link> edges = new ArrayList<>();
        for (int node = target; node != source; node = parents[node].from()) {
            edges.add(parents[node]);
        }
        Collections.reverse(edges);
        return new Path(List.copyOf(edges), distance, minutes);
    }

    public record Link(Edge edge, int from, int to, double minutes) {
    }

    public record Path(List<Link> links, double distance, double minutes) {
    }

    private record SearchEntry(int node, double minutes, double distance, double priority) {
    }
}
