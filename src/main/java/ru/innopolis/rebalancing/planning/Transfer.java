package ru.innopolis.rebalancing.planning;

import ru.innopolis.rebalancing.model.Scenario.Station;

public record Transfer(Station source, Station destination, int count) {
}
