package ru.innopolis.rebalancing;

import ru.innopolis.rebalancing.model.Scenario;
import ru.innopolis.rebalancing.simulation.SimulationResult;
import ru.innopolis.rebalancing.web.DemoServer;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.List;

public final class Main {
    private static final int DEFAULT_PORT = 8080;
    private static final int ARGUMENTS_WITH_OUTPUT = 3;

    private Main() {
    }

    public static void main(String[] args) throws IOException {
        if (args.length == 0) {
            usage();
            return;
        }

        switch (args[0]) {
            case "serve" -> new DemoServer(args.length > 1 ? Integer.parseInt(args[1]) : DEFAULT_PORT).start();
            case "solve", "simulate" -> {
                if (args.length < 2 || args.length > ARGUMENTS_WITH_OUTPUT) {
                    throw new IllegalArgumentException("Expected a scenario file and optional output file");
                }
                Path input = Path.of(args[1]);
                Path destination = args.length == ARGUMENTS_WITH_OUTPUT ? Path.of(args[2]) : null;
                if (destination != null && Files.exists(destination) && Files.isSameFile(input, destination)) {
                    throw new IllegalArgumentException("The output file must differ from the input scenario");
                }
                SimulationResult result = run(input);
                boolean solve = args[0].equals("solve");
                String issue = solve ? benchmarkIssue(result) : null;
                if (issue != null) {
                    System.err.println(issue);
                    System.exit(1);
                }
                Object output = solve ? result.solution() : result;
                if (destination != null) {
                    Json.MAPPER.writerWithDefaultPrettyPrinter().writeValue(destination.toFile(), output);
                } else {
                    System.out.println(Json.MAPPER.writerWithDefaultPrettyPrinter().writeValueAsString(output));
                }
            }
            case "batch" -> {
                if (args.length != ARGUMENTS_WITH_OUTPUT) {
                    throw new IllegalArgumentException("Expected a scenario directory and an output directory");
                }
                if (!batch(Path.of(args[1]), Path.of(args[2]))) {
                    System.exit(1);
                }
            }
            default -> usage();
        }
    }

    private static SimulationResult run(Path path) throws IOException {
        Scenario scenario = Json.MAPPER.readValue(path.toFile(), Scenario.class);
        return new RebalancingService().simulate(scenario, List.of());
    }

    private static boolean batch(Path input, Path output) throws IOException {
        Files.createDirectories(output);
        if (Files.isSameFile(input, output)) {
            throw new IllegalArgumentException("Use a separate output directory for batch solutions");
        }
        List<Path> scenarios;
        try (var files = Files.list(input)) {
            scenarios = files.filter(Files::isRegularFile).filter(file -> file.getFileName().toString().endsWith(".json")).sorted().toList();
        }
        for (Path path : scenarios) {
            if (Files.exists(output.resolve(path.getFileName()), LinkOption.NOFOLLOW_LINKS)) {
                throw new IllegalArgumentException("Use an output directory without previous solutions: " + path.getFileName());
            }
        }
        int complete = 0;
        int incomplete = 0;
        for (Path path : scenarios) {
            SimulationResult result = run(path);
            String issue = benchmarkIssue(result);
            if (issue == null) {
                try (var stream = Files.newOutputStream(output.resolve(path.getFileName()), StandardOpenOption.CREATE_NEW, StandardOpenOption.WRITE)) {
                    Json.MAPPER.writeValue(stream, result.solution());
                }
                complete++;
            } else {
                incomplete++;
                System.err.println(path.getFileName() + ": " + issue);
            }
        }
        System.err.println("Complete: " + complete + ", incomplete: " + incomplete);
        return incomplete == 0;
    }

    private static String benchmarkIssue(SimulationResult result) {
        if (!result.complete()) {
            return "Incomplete route: " + result.unmetTarget() + " scooters undelivered";
        }
        if (!result.reassignments().isEmpty()) {
            return "Use simulate for a reassignment. Benchmark routes cannot encode the delayed dispatch.";
        }
        return null;
    }

    private static void usage() {
        System.out.println("""
                Usage:
                  java -jar target/rebalancing.jar solve <case.json> [solution.json]
                  java -jar target/rebalancing.jar simulate <case.json> [trace.json]
                  java -jar target/rebalancing.jar batch <case-directory> <output-directory>
                  java -jar target/rebalancing.jar serve [port]
                """);
    }
}
