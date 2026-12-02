package ru.innopolis.rebalancing.simulation;

import ru.innopolis.rebalancing.model.Scenario.Closure;
import ru.innopolis.rebalancing.model.Solution;

import java.util.List;
import java.util.Map;

public record SimulationResult(Solution solution,
                               boolean complete,
                               int unmetTarget,
                               double distanceKm,
                               double makespanMinutes,
                               Map<String, Integer> finalStock,
                               List<TruckTrace> trucks,
                               List<Closure> closures,
                               List<Reroute> reroutes,
                               List<Reassignment> reassignments) {
    public record TruckTrace(String truckId, List<Movement> movements, List<Visit> visits, String failure) {
    }

    public record Movement(String edgeId, double departMinute, double arriveMinute) {
    }

    public record Visit(String stationId, double atMinute, int pickup, int drop, int loadAfter) {
    }

    public record Reroute(String truckId, String nodeId, double atMinute, List<String> previousEdgeIds, List<String> newEdgeIds) {
    }

    public record Reassignment(String fromTruckId, String toTruckId, String stationId, double atMinute) {
    }
}
