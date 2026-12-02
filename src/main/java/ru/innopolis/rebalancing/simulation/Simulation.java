package ru.innopolis.rebalancing.simulation;

import ru.innopolis.rebalancing.model.Scenario;
import ru.innopolis.rebalancing.model.Scenario.Closure;
import ru.innopolis.rebalancing.model.Scenario.Station;
import ru.innopolis.rebalancing.model.Scenario.Truck;
import ru.innopolis.rebalancing.model.Solution;
import ru.innopolis.rebalancing.model.Solution.Route;
import ru.innopolis.rebalancing.model.Solution.Stop;
import ru.innopolis.rebalancing.planning.Transfer;
import ru.innopolis.rebalancing.routing.RoadGraph;
import ru.innopolis.rebalancing.routing.RoadGraph.Link;
import ru.innopolis.rebalancing.routing.RoadGraph.Path;
import ru.innopolis.rebalancing.simulation.SimulationResult.Movement;
import ru.innopolis.rebalancing.simulation.SimulationResult.Reassignment;
import ru.innopolis.rebalancing.simulation.SimulationResult.Reroute;
import ru.innopolis.rebalancing.simulation.SimulationResult.TruckTrace;
import ru.innopolis.rebalancing.simulation.SimulationResult.Visit;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.Deque;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.PriorityQueue;
import java.util.Set;

import static ru.innopolis.rebalancing.model.Scenario.MINUTE_TOLERANCE;

public final class Simulation {
    private final Scenario scenario;
    private final RoadGraph graph;
    private final List<Closure> closures;
    private final Set<String> closed = new HashSet<>();
    private final List<Reroute> reroutes = new ArrayList<>();
    private final List<Reassignment> reassignments = new ArrayList<>();
    private final List<TruckState> trucks = new ArrayList<>();
    private final Map<String, Integer> stock = new LinkedHashMap<>();
    private final PriorityQueue<Arrival> arrivals = new PriorityQueue<>(Comparator.comparingDouble(Arrival::minute)
            .thenComparing(arrival -> arrival.truck().truck.id()));

    public Simulation(Scenario scenario, RoadGraph graph, List<List<Transfer>> routes, List<Closure> closures) {
        this.scenario = scenario;
        this.graph = graph;
        this.closures = closures.stream().sorted(Comparator.comparingDouble(Closure::atMinute)).toList();
        scenario.stations().forEach(station -> stock.put(station.id(), station.available()));

        List<Truck> orderedTrucks = scenario.trucks().stream().sorted(Comparator.comparing(Truck::id)).toList();
        for (int index = 0; index < orderedTrucks.size(); index++) {
            TruckState truck = new TruckState(orderedTrucks.get(index), routes.get(index));
            trucks.add(truck);
            arrivals.add(new Arrival(truck, 0));
        }
    }

    public SimulationResult run() {
        int nextClosure = 0;
        while (!arrivals.isEmpty()) {
            Arrival arrival = arrivals.peek();
            if (nextClosure < closures.size() && closures.get(nextClosure).atMinute() <= arrival.minute() + MINUTE_TOLERANCE) {
                Closure closure = closures.get(nextClosure++);
                closeRoads(closure);
            } else {
                arrivals.remove();
                advance(arrival.truck(), arrival.minute());
            }
        }
        return result();
    }

    private void closeRoads(Closure closure) {
        closed.addAll(closure.edgeIds());
        for (TruckState truck : trucks) {
            if (truck.remainingPath.stream().anyMatch(link -> closed.contains(link.edge().id()))) {
                List<String> previous = edgeIds(truck.remainingPath);
                Path replacement = findPath(truck);
                truck.remainingPath.clear();
                if (replacement != null) {
                    truck.remainingPath.addAll(replacement.links());
                }
                reroutes.add(new Reroute(truck.truck.id(), truck.node, closure.atMinute(), previous, edgeIds(truck.remainingPath)));
            }
        }
    }

    private void advance(TruckState truck, double minute) {
        truck.minute = minute;
        while (!truck.stops.isEmpty()) {
            PlannedStop stop = truck.stops.getFirst();
            if (truck.node.equals(stop.station().nodeId())) {
                visit(truck, stop);
                continue;
            }
            if (truck.remainingPath.isEmpty()) {
                Path path = findPath(truck);
                if (path == null) {
                    if (!closed.isEmpty() && reassignPickup(truck, stop, minute)) {
                        continue;
                    }
                    truck.failure = "No open route to " + stop.station().id();
                    return;
                }
                truck.remainingPath.addAll(path.links());
            }
            Link link = truck.remainingPath.removeFirst();
            double arrival = minute + link.minutes();
            if (!scenario.withinDeadline(arrival)) {
                truck.failure = "Deadline before reaching " + stop.station().id();
                return;
            }
            truck.movements.add(new Movement(link.edge().id(), minute, arrival));
            truck.leg.add(link.edge().id());
            truck.distance += link.edge().distanceKm();
            truck.node = link.edge().to();
            truck.minute = arrival;
            arrivals.add(new Arrival(truck, arrival));
            return;
        }
    }

    private Path findPath(TruckState truck) {
        String target = truck.stops.getFirst().station().nodeId();
        return graph.fastestPath(truck.node, target, closed);
    }

    private boolean reassignPickup(TruckState truck, PlannedStop pickup, double minute) {
        if (truck.load != 0 || pickup.pickup() == 0) {
            return false;
        }
        PlannedStop delivery = truck.stops.stream().skip(1).findFirst().orElseThrow();
        Path onward = graph.fastestPath(pickup.station().nodeId(), delivery.station().nodeId(), closed);
        if (onward == null) {
            return false;
        }

        TruckState replacement = null;
        double earliest = Double.POSITIVE_INFINITY;
        for (TruckState idle : trucks) {
            if (!idle.stops.isEmpty() || idle.load != 0 || idle.truck.capacity() < pickup.pickup()) {
                continue;
            }
            Path approach = graph.fastestPath(idle.node, pickup.station().nodeId(), closed);
            if (approach == null) {
                continue;
            }
            double finish = minute + approach.minutes() + onward.minutes();
            if (scenario.withinDeadline(finish) && finish < earliest) {
                replacement = idle;
                earliest = finish;
            }
        }
        if (replacement == null) {
            return false;
        }

        replacement.stops.add(truck.stops.removeFirst());
        replacement.stops.add(truck.stops.removeFirst());
        TruckState assigned = replacement;
        if (arrivals.stream().noneMatch(arrival -> arrival.truck() == assigned)) {
            arrivals.add(new Arrival(assigned, minute));
        }
        reassignments.add(new Reassignment(truck.truck.id(), assigned.truck.id(), pickup.station().id(), minute));
        return true;
    }

    private void visit(TruckState truck, PlannedStop stop) {
        String id = stop.station().id();
        int loadAfter = truck.load - stop.drop() + stop.pickup();
        int stockAfter = stock.get(id) + stop.drop() - stop.pickup();
        if (loadAfter < 0 || loadAfter > truck.truck.capacity() || stockAfter < 0) {
            throw new IllegalStateException("Invalid load at " + id + " for " + truck.truck.id());
        }
        stock.put(id, stockAfter);
        truck.load = loadAfter;
        truck.visits.add(new Visit(id, truck.minute, stop.pickup(), stop.drop(), truck.load));
        truck.served.add(new Stop(id, stop.pickup(), stop.drop(), List.copyOf(truck.leg)));
        truck.stops.removeFirst();
        truck.leg.clear();
        truck.remainingPath.clear();
    }

    private SimulationResult result() {
        int unmet = scenario.stations().stream()
                .mapToInt(station -> Math.max(0, station.target() - stock.get(station.id())))
                .sum();
        boolean complete = unmet == 0 && trucks.stream().allMatch(truck -> truck.stops.isEmpty() && truck.load == 0);
        double distance = trucks.stream().mapToDouble(truck -> truck.distance).sum();
        double makespan = trucks.stream().mapToDouble(truck -> truck.minute).max().orElse(0);
        List<Route> routes = trucks.stream()
                .map(truck -> new Route(truck.truck.id(), List.copyOf(truck.served)))
                .toList();
        List<TruckTrace> traces = trucks.stream()
                .map(truck -> new TruckTrace(truck.truck.id(), List.copyOf(truck.movements), List.copyOf(truck.visits), truck.failure))
                .toList();
        return new SimulationResult(new Solution(routes), complete, unmet, distance, makespan, stock, traces, closures, reroutes, reassignments);
    }

    private static List<String> edgeIds(Deque<Link> path) {
        return path.stream().map(link -> link.edge().id()).toList();
    }

    private static class TruckState {
        private final Truck truck;
        private final Deque<PlannedStop> stops = new ArrayDeque<>();
        private final Deque<Link> remainingPath = new ArrayDeque<>();
        private final List<String> leg = new ArrayList<>();
        private final List<Movement> movements = new ArrayList<>();
        private final List<Visit> visits = new ArrayList<>();
        private final List<Stop> served = new ArrayList<>();
        private String node;
        private int load;
        private double minute;
        private double distance;
        private String failure;

        TruckState(Truck truck, List<Transfer> route) {
            this.truck = truck;
            this.node = truck.startNodeId();
            this.load = truck.initialLoad();
            for (Transfer transfer : route) {
                stops.add(new PlannedStop(transfer.source(), transfer.count(), 0));
                stops.add(new PlannedStop(transfer.destination(), 0, transfer.count()));
            }
        }
    }

    private record PlannedStop(Station station, int pickup, int drop) {
    }

    private record Arrival(TruckState truck, double minute) {
    }
}
