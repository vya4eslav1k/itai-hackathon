package ru.innopolis.rebalancing.model;

import java.util.List;

public record Solution(List<Route> routes) {
    public record Route(String truckId, List<Stop> stops) {
    }

    public record Stop(String stationId, int pickup, int drop, List<String> edgeIds) {
    }
}
