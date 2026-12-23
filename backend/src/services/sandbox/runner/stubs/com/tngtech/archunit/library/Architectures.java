package com.tngtech.archunit.library;

import com.tngtech.archunit.base.PackageMatcher;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.domain.JavaMethodCall;
import com.tngtech.archunit.lang.ArchRule;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Predefined architecture rules implemented with bytecode dependency evidence. */
public class Architectures {

    public static LayeredArchitecture layeredArchitecture() {
        return new LayeredArchitecture();
    }

    public static OnionArchitecture onionArchitecture() {
        return new OnionArchitecture();
    }

    static String evidenceFor(JavaClass jc, String dependency) {
        List<String> calls = new ArrayList<>();
        for (JavaMethodCall call : jc.getMethodCallsFromSelf()) {
            if (dependency.equals(call.getTargetOwnerName())) {
                calls.add(call.describe());
            }
        }
        Collections.sort(calls);
        if (!calls.isEmpty()) {
            return " via " + calls.get(0);
        }
        return "";
    }

    static void throwIfAny(String header, List<String> violations, String because, String description) {
        if (violations.isEmpty()) return;
        List<String> sorted = new ArrayList<>(violations);
        Collections.sort(sorted);
        StringBuilder message = new StringBuilder(header)
            .append(because != null ? " because " + because : "")
            .append(description != null ? " [" + description + "]" : "")
            .append(": ").append(sorted.size()).append(" violation(s)");
        for (String violation : sorted) {
            message.append("\n  - ").append(violation);
        }
        throw new AssertionError(message.toString());
    }

    static String packageOf(String className) {
        int dot = className.lastIndexOf('.');
        return dot > 0 ? className.substring(0, dot) : "";
    }

    public static class LayeredArchitecture implements ArchRule {
        private final Map<String, String> layers = new LinkedHashMap<>();
        private final Map<String, Set<String>> allowedAccessors = new HashMap<>();
        private final Map<String, Set<String>> allowedTargets = new HashMap<>();
        private final Set<String> mayNotBeAccessedLayers = new HashSet<>();
        private final Set<String> mayNotAccessLayers = new HashSet<>();
        private final List<PackageMatcher> dependencyPackageFilters = new ArrayList<>();
        private boolean considerAllDependencies = true;
        private String becauseReason;
        private String description;
        private String currentLayerForAccess;

        public LayeredArchitecture consideringAllDependencies() {
            this.considerAllDependencies = true;
            return this;
        }

        public LayeredArchitecture consideringOnlyDependenciesInLayers() {
            this.considerAllDependencies = false;
            return this;
        }

        public LayeredArchitecture consideringOnlyDependenciesInAnyPackage(String... packageIdentifiers) {
            this.considerAllDependencies = false;
            if (packageIdentifiers != null) {
                for (String id : packageIdentifiers) {
                    dependencyPackageFilters.add(PackageMatcher.of(id));
                }
            }
            return this;
        }

        public LayerDefinition layer(String name) {
            return new LayerDefinition(this, name);
        }

        public static class LayerDefinition {
            private final LayeredArchitecture parent;
            private final String layerName;

            public LayerDefinition(LayeredArchitecture parent, String layerName) {
                this.parent = parent;
                this.layerName = layerName;
            }

            public LayeredArchitecture definedBy(String packageIdentifier) {
                parent.layers.put(layerName, packageIdentifier);
                return parent;
            }
        }

        public LayeredArchitecture whereLayer(String layerName) {
            currentLayerForAccess = layerName;
            return this;
        }

        public LayeredArchitecture mayNotBeAccessedByAnyLayer() {
            if (currentLayerForAccess != null) {
                mayNotBeAccessedLayers.add(currentLayerForAccess);
            }
            return this;
        }

        public LayeredArchitecture mayOnlyBeAccessedByLayers(String... layerNames) {
            if (currentLayerForAccess != null) {
                Set<String> allowed = allowedAccessors.computeIfAbsent(
                    currentLayerForAccess, k -> new HashSet<>());
                if (layerNames != null) allowed.addAll(Arrays.asList(layerNames));
            }
            return this;
        }

        public LayeredArchitecture mayNotAccessAnyLayer() {
            if (currentLayerForAccess != null) {
                mayNotAccessLayers.add(currentLayerForAccess);
            }
            return this;
        }

        public LayeredArchitecture mayOnlyAccessLayers(String... layerNames) {
            if (currentLayerForAccess != null) {
                Set<String> allowed = allowedTargets.computeIfAbsent(
                    currentLayerForAccess, k -> new HashSet<>());
                if (layerNames != null) allowed.addAll(Arrays.asList(layerNames));
            }
            return this;
        }

        public LayeredArchitecture because(String reason) {
            this.becauseReason = reason;
            return this;
        }

        public LayeredArchitecture as(String sentence) {
            this.description = sentence;
            return this;
        }

        @Override
        public void check(JavaClasses classes) {
            Map<String, PackageMatcher> matchers = new LinkedHashMap<>();
            for (Map.Entry<String, String> entry : layers.entrySet()) {
                matchers.put(entry.getKey(), PackageMatcher.of(entry.getValue()));
            }
            List<String> violations = new ArrayList<>();
            for (JavaClass jc : classes) {
                String sourceLayer = layerOf(matchers, jc.getPackageName());
                if (sourceLayer == null) continue;
                for (String dependency : jc.getDirectDependencyNames()) {
                    String depPackage = packageOf(dependency);
                    if (!considerAllDependencies && !dependencyPackageAllowed(depPackage)) {
                        continue;
                    }
                    String targetLayer = layerOf(matchers, depPackage);
                    if (targetLayer == null || targetLayer.equals(sourceLayer)) continue;

                    boolean forbidden = mayNotBeAccessedLayers.contains(targetLayer);
                    Set<String> allowedSources = allowedAccessors.get(targetLayer);
                    if (allowedSources != null && !allowedSources.contains(sourceLayer)) {
                        forbidden = true;
                    }
                    if (mayNotAccessLayers.contains(sourceLayer)) {
                        forbidden = true;
                    }
                    Set<String> allowedTargetsForSource = allowedTargets.get(sourceLayer);
                    if (allowedTargetsForSource != null && !allowedTargetsForSource.contains(targetLayer)) {
                        forbidden = true;
                    }
                    if (forbidden) {
                        violations.add("Layer " + sourceLayer + " class <" + jc.getName()
                            + "> accesses layer " + targetLayer + " class <" + dependency + ">"
                            + evidenceFor(jc, dependency));
                    }
                }
            }
            throwIfAny("Architecture violation", violations, becauseReason, description);
        }

        private boolean dependencyPackageAllowed(String depPackage) {
            if (dependencyPackageFilters.isEmpty()) return true;
            for (PackageMatcher matcher : dependencyPackageFilters) {
                if (matcher.matches(depPackage)) return true;
            }
            return false;
        }

        private static String layerOf(Map<String, PackageMatcher> matchers, String packageName) {
            for (Map.Entry<String, PackageMatcher> entry : matchers.entrySet()) {
                if (entry.getValue().matches(packageName)) {
                    return entry.getKey();
                }
            }
            return null;
        }
    }
}
