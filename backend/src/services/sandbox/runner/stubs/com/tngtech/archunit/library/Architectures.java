package com.tngtech.archunit.library;

import com.tngtech.archunit.base.PackageMatcher;
import com.tngtech.archunit.core.domain.*;
import com.tngtech.archunit.lang.ArchRule;
import java.util.*;

public class Architectures {

    public static LayeredArchitecture layeredArchitecture() {
        return new LayeredArchitecture();
    }

    public static class LayeredArchitecture implements ArchRule {
        private final Map<String, String> layers = new LinkedHashMap<>();
        private final Map<String, Set<String>> allowedAccessors = new HashMap<>();
        private final Set<String> mayNotBeAccessedLayers = new HashSet<>();
        private String becauseReason;
        private String description;
        private String currentLayerForAccess;

        public LayeredArchitecture consideringAllDependencies() {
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
                allowedAccessors.computeIfAbsent(currentLayerForAccess, k -> new HashSet<>())
                    .addAll(Arrays.asList(layerNames));
            }
            return this;
        }

        public LayeredArchitecture because(String reason) {
            this.becauseReason = reason;
            return this;
        }

        public LayeredArchitecture as(String description) {
            this.description = description;
            return this;
        }

        @Override
        public void check(JavaClasses classes) {
            Map<String, PackageMatcher> matchers = new LinkedHashMap<>();
            for (Map.Entry<String, String> entry : layers.entrySet()) {
                matchers.put(entry.getKey(), PackageMatcher.of(entry.getValue()));
            }

            for (JavaClass jc : classes) {
                String sourceLayer = layerOf(matchers, jc.getPackageName());
                if (sourceLayer == null) continue;

                for (String dependency : jc.getDirectDependencyNames()) {
                    String targetLayer = layerOf(matchers, packageOf(dependency));
                    if (targetLayer == null || targetLayer.equals(sourceLayer)) continue;

                    if (mayNotBeAccessedLayers.contains(targetLayer)) {
                        throw violation(sourceLayer, targetLayer, jc.getName(), dependency);
                    }
                    Set<String> allowed = allowedAccessors.get(targetLayer);
                    if (allowed != null && !allowed.contains(sourceLayer)) {
                        throw violation(sourceLayer, targetLayer, jc.getName(), dependency);
                    }
                }
            }
        }

        private AssertionError violation(String sourceLayer, String targetLayer, String sourceClass, String dependency) {
            return new AssertionError("Architecture violation: " + sourceLayer + " <" + sourceClass
                + "> accesses " + targetLayer + " <" + dependency + ">"
                + (becauseReason != null ? " (" + becauseReason + ")" : "")
                + (description != null ? " [" + description + "]" : ""));
        }

        private static String layerOf(Map<String, PackageMatcher> matchers, String packageName) {
            for (Map.Entry<String, PackageMatcher> entry : matchers.entrySet()) {
                if (entry.getValue().matches(packageName)) {
                    return entry.getKey();
                }
            }
            return null;
        }

        private static String packageOf(String className) {
            int dot = className.lastIndexOf('.');
            return dot > 0 ? className.substring(0, dot) : "";
        }
    }
}
