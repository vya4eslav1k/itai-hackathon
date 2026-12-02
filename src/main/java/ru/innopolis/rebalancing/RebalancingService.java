package ru.innopolis.rebalancing;

import ru.innopolis.rebalancing.model.Scenario;
import ru.innopolis.rebalancing.model.Scenario.Closure;
import ru.innopolis.rebalancing.model.Scenario.Station;
import ru.innopolis.rebalancing.model.Scenario.Truck;
import ru.innopolis.rebalancing.planning.TransferPlanner;
import ru.innopolis.rebalancing.routing.RoadGraph;
import ru.innopolis.rebalancing.simulation.Simulation;
import ru.innopolis.rebalancing.simulation.SimulationResult;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

public final class RebalancingService {
    public SimulationResult simulate(Scenario scenario, List<Closure> interventions) {
        RoadGraph graph = new RoadGraph(scenario);
        List<Closure> closures = new ArrayList<>(scenario.events());
        closures.addAll(interventions);
        validate(scenario, graph, closures);

        var plan = new TransferPlanner(scenario, graph).plan();
        return new Simulation(scenario, graph, plan, closures).run();
    }

    private static void validate(Scenario scenario, RoadGraph graph, List<Closure> closures) {
        if (scenario.trucks().isEmpty() || !Double.isFinite(scenario.deadlineMinutes()) || scenario.deadlineMinutes() <= 0) {
            throw new IllegalArgumentException("Expected at least one van and a positive deadline");
        }
        Set<String> stationIds = new HashSet<>();
        long available = 0;
        long target = 0;
        for (Station station : scenario.stations()) {
            graph.requireNode(station.nodeId());
            if (!stationIds.add(station.id()) || station.available() < 0 || station.target() < 0) {
                throw new IllegalArgumentException("Invalid or duplicate station " + station.id());
            }
            available += station.available();
            target += station.target();
        }
        if (available != target) {
            throw new IllegalArgumentException("Total available scooters must equal the total target");
        }

        Set<String> truckIds = new HashSet<>();
        for (Truck truck : scenario.trucks()) {
            graph.requireNode(truck.startNodeId());
            if (!truckIds.add(truck.id()) || truck.capacity() < 1 || truck.initialLoad() != 0) {
                throw new IllegalArgumentException("Expected a unique, empty van with positive capacity: " + truck.id());
            }
        }
        for (Closure closure : closures) {
            if (!Double.isFinite(closure.atMinute()) || closure.atMinute() < 0
                    || closure.atMinute() >= scenario.deadlineMinutes() || closure.edgeIds().isEmpty()) {
                throw new IllegalArgumentException("Expected a road closure before the deadline");
            }
            closure.edgeIds().forEach(graph::link);
        }
    }
}
