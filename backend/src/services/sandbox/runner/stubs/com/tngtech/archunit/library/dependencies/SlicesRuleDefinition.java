package com.tngtech.archunit.library.dependencies;

import com.tngtech.archunit.base.PackageMatcher;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.lang.ArchRule;
import java.util.*;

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
        private String becauseReason;
        private String description;

        public SlicesRule(String pattern) {
            this.pattern = pattern;
        }

        public SlicesRule beFreeOfCycles() {
            this.checkFreeOfCycles = true;
            return this;
        }

        public SlicesRule because(String reason) {
            this.becauseReason = reason;
            return this;
        }

        public SlicesRule as(String description) {
            this.description = description;
            return this;
        }

        @Override
        public void check(JavaClasses classes) {
            if (!checkFreeOfCycles) return;

            PackageMatcher matcher = PackageMatcher.of(pattern);
            Map<String, Set<String>> sliceDeps = new LinkedHashMap<>();

            for (JavaClass jc : classes) {
                String currentSlice = matcher.sliceName(jc.getPackageName());
                if (currentSlice == null) continue;

                Set<String> deps = sliceDeps.computeIfAbsent(currentSlice, k -> new LinkedHashSet<>());
                for (String depClass : jc.getDirectDependencyNames()) {
                    String depSlice = matcher.sliceName(packageOf(depClass));
                    if (depSlice != null && !depSlice.equals(currentSlice)) {
                        deps.add(depSlice);
                        sliceDeps.computeIfAbsent(depSlice, k -> new LinkedHashSet<>());
                    }
                }
            }

            for (List<String> cycle : findStronglyConnectedComponents(sliceDeps)) {
                if (cycle.size() > 1) {
                    throw new AssertionError("Circular dependency detected between slices " + cycle
                        + ": " + (becauseReason != null ? becauseReason : "Cycles forbidden")
                        + (description != null ? " (" + description + ")" : ""));
                }
            }
        }

        private static String packageOf(String className) {
            int dot = className.lastIndexOf('.');
            return dot > 0 ? className.substring(0, dot) : "";
        }

        private static List<List<String>> findStronglyConnectedComponents(Map<String, Set<String>> graph) {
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

        private static void strongConnect(String node, Map<String, Set<String>> graph,
                                          Map<String, Integer> index, Map<String, Integer> low,
                                          Deque<String> stack, Set<String> onStack,
                                          List<List<String>> result, int[] counter) {
            index.put(node, counter[0]);
            low.put(node, counter[0]);
            counter[0]++;
            stack.push(node);
            onStack.add(node);

            for (String dep : graph.getOrDefault(node, Collections.emptySet())) {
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
