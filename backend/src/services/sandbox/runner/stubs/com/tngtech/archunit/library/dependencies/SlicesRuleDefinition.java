package com.tngtech.archunit.library.dependencies;

import com.tngtech.archunit.base.PackageMatcher;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.lang.ArchRule;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.SortedSet;
import java.util.TreeMap;
import java.util.TreeSet;

/** Bytecode slice dependency rules with deterministic cycle path evidence. */
public class SlicesRuleDefinition {

    public static SliceRuleBuilder slices() {
        return new SliceRuleBuilder();
    }

    public static class SliceRuleBuilder {
        private String pattern;

        public SliceRuleBuilder matching(String pattern) {
            this.pattern = pattern;
            return this;
        }

        public SlicesRule should() {
            return new SlicesRule(pattern);
        }
    }

    public static class SlicesRule implements ArchRule {
        private final String pattern;
        private boolean checkFreeOfCycles = false;
        private boolean checkNotDependOnEachOther = false;
        private String becauseReason;
        private String description;

        public SlicesRule(String pattern) {
            this.pattern = pattern;
        }

        public SlicesRule beFreeOfCycles() {
            this.checkFreeOfCycles = true;
            return this;
        }

        public SlicesRule notDependOnEachOther() {
            this.checkNotDependOnEachOther = true;
            return this;
        }

        public SlicesRule because(String reason) {
            this.becauseReason = reason;
            return this;
        }

        public SlicesRule as(String sentence) {
            this.description = sentence;
            return this;
        }

        @Override
        public void check(JavaClasses classes) {
            if (!checkFreeOfCycles && !checkNotDependOnEachOther) return;
            PackageMatcher matcher = PackageMatcher.of(pattern);
            Map<String, SortedSet<String>> sliceEdges = new TreeMap<>();
            Map<String, SortedSet<String>> classEvidence = new TreeMap<>();
            for (JavaClass jc : classes) {
                String currentSlice = matcher.sliceName(jc.getPackageName());
                if (currentSlice == null) continue;
                sliceEdges.computeIfAbsent(currentSlice, k -> new TreeSet<>());
                for (String depClass : jc.getDirectDependencyNames()) {
                    String depSlice = matcher.sliceName(packageOf(depClass));
                    if (depSlice != null && !depSlice.equals(currentSlice)) {
                        sliceEdges.computeIfAbsent(currentSlice, k -> new TreeSet<>()).add(depSlice);
                        sliceEdges.computeIfAbsent(depSlice, k -> new TreeSet<>());
                        String key = currentSlice + "->" + depSlice;
                        classEvidence.computeIfAbsent(key, k -> new TreeSet<>())
                            .add(jc.getName() + " -> " + depClass);
                    }
                }
            }

            List<String> violations = new ArrayList<>();
            if (checkNotDependOnEachOther) {
                for (Map.Entry<String, SortedSet<String>> entry : sliceEdges.entrySet()) {
                    for (String target : entry.getValue()) {
                        String key = entry.getKey() + "->" + target;
                        violations.add("Slice <" + entry.getKey() + "> depends on slice <" + target
                            + "> via " + joinedEvidence(classEvidence.get(key)));
                    }
                }
            }
            if (checkFreeOfCycles) {
                for (List<String> component : findStronglyConnectedComponents(sliceEdges)) {
                    if (component.size() <= 1) continue;
                    Collections.sort(component);
                    List<String> cycle = smallestCycle(component, sliceEdges);
                    if (cycle.isEmpty()) continue;
                    violations.add("Circular dependency detected: " + String.join(" -> ", cycle)
                        + " via " + cycleEvidence(cycle, classEvidence));
                }
            }
            if (violations.isEmpty()) return;
            Collections.sort(violations);
            StringBuilder message = new StringBuilder("Slice rule violated");
            if (becauseReason != null) message.append(" because ").append(becauseReason);
            if (description != null) message.append(" [").append(description).append(']');
            message.append(": ").append(violations.size()).append(" violation(s)");
            for (String violation : violations) {
                message.append("\n  - ").append(violation);
            }
            throw new AssertionError(message.toString());
        }

        private static String joinedEvidence(SortedSet<String> evidence) {
            if (evidence == null || evidence.isEmpty()) return "<unknown>";
            return String.join(", ", evidence);
        }

        private static String cycleEvidence(List<String> cycle, Map<String, SortedSet<String>> evidence) {
            List<String> parts = new ArrayList<>();
            for (int i = 0; i < cycle.size() - 1; i++) {
                SortedSet<String> found = evidence.get(cycle.get(i) + "->" + cycle.get(i + 1));
                if (found != null && !found.isEmpty()) {
                    parts.add(found.first());
                }
            }
            return String.join(", ", parts);
        }

        private static String packageOf(String className) {
            int dot = className.lastIndexOf('.');
            return dot > 0 ? className.substring(0, dot) : "";
        }

        private static List<String> smallestCycle(List<String> component,
                                                  Map<String, SortedSet<String>> graph) {
            for (String start : component) {
                List<String> path = new ArrayList<>();
                if (dfsCycle(start, start, component, graph, new HashSet<>(), path)) {
                    List<String> cycle = new ArrayList<>(path);
                    cycle.add(start);
                    return cycle;
                }
            }
            return Collections.emptyList();
        }

        private static boolean dfsCycle(String start, String current, List<String> component,
                                        Map<String, SortedSet<String>> graph,
                                        Set<String> onPath, List<String> path) {
            path.add(current);
            onPath.add(current);
            for (String next : graph.getOrDefault(current, Collections.emptySortedSet())) {
                if (!component.contains(next)) continue;
                if (next.equals(start) && path.size() >= 2) {
                    return true;
                }
                if (!onPath.contains(next)
                    && dfsCycle(start, next, component, graph, onPath, path)) {
                    return true;
                }
            }
            path.remove(path.size() - 1);
            onPath.remove(current);
            return false;
        }

        private static List<List<String>> findStronglyConnectedComponents(
            Map<String, SortedSet<String>> graph) {
            Map<String, Integer> index = new HashMap<>();
            Map<String, Integer> low = new HashMap<>();
            Deque<String> stack = new ArrayDeque<>();
            Set<String> onStack = new HashSet<>();
            List<List<String>> result = new ArrayList<>();
            int[] counter = {0};
            for (String node : graph.keySet()) {
                if (!index.containsKey(node)) {
                    strongConnect(node, graph, index, low, stack, onStack, result, counter);
                }
            }
            return result;
        }

        private static void strongConnect(String node, Map<String, SortedSet<String>> graph,
                                          Map<String, Integer> index, Map<String, Integer> low,
                                          Deque<String> stack, Set<String> onStack,
                                          List<List<String>> result, int[] counter) {
            index.put(node, counter[0]);
            low.put(node, counter[0]);
            counter[0]++;
            stack.push(node);
            onStack.add(node);
            for (String dep : graph.getOrDefault(node, Collections.emptySortedSet())) {
                if (!index.containsKey(dep)) {
                    strongConnect(dep, graph, index, low, stack, onStack, result, counter);
                    low.put(node, Math.min(low.get(node), low.get(dep)));
                } else if (onStack.contains(dep)) {
                    low.put(node, Math.min(low.get(node), index.get(dep)));
                }
            }
            if (low.get(node).equals(index.get(node))) {
                List<String> component = new ArrayList<>();
                String member;
                do {
                    member = stack.pop();
                    onStack.remove(member);
                    component.add(member);
                } while (!member.equals(node));
                result.add(component);
            }
        }
    }
}
