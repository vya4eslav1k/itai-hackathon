package ru.innopolis.rebalancing.model;

import java.util.List;
import java.util.Map;

public record Scenario(String id,
                       String difficulty,
                       String period,
                       double deadlineMinutes,
                       List<Node> nodes,
                       List<Edge> edges,
                       List<Station> stations,
                       List<Truck> trucks,
                       List<Closure> events) {
    public static final double MINUTE_TOLERANCE = 1e-9;

    public boolean withinDeadline(double minute) {
        return minute <= deadlineMinutes + MINUTE_TOLERANCE;
    }

    public record Node(String id, Double xKm, Double yKm) {
        public double distanceTo(Node other) {
            if (xKm == null || yKm == null || other.xKm == null || other.yKm == null) {
                return 0;
            }
            return Math.hypot(xKm - other.xKm, yKm - other.yKm);
        }
    }

    public record Edge(String id, String from, String to, double distanceKm, Map<String, Double> travelMinutes) {
        public double minutes(String travelPeriod) {
            Double minutes = travelMinutes.get(travelPeriod);
            if (minutes == null || !Double.isFinite(minutes) || minutes <= 0) {
                throw new IllegalArgumentException("Invalid travel time for edge " + id + " in period " + travelPeriod);
            }
            return minutes;
        }
    }

    public record Station(String id, String nodeId, int available, int target) {
    }

    public record Truck(String id, String startNodeId, int capacity, int initialLoad) {
    }

    public record Closure(double atMinute, List<String> edgeIds) {
    }
}
