package com.tngtech.archunit.library;

import com.tngtech.archunit.base.PackageMatcher;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.lang.ArchRule;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Onion architecture rule: inner layers never depend on outer layers and
 * adapters never depend on each other. Evidence is deterministic and includes
 * the offending bytecode call site when available.
 */
public class OnionArchitecture implements ArchRule {
    private static final String DOMAIN_MODEL = "domain model";
    private static final String DOMAIN_SERVICE = "domain service";
    private static final String APPLICATION_SERVICE = "application service";
    private static final String ADAPTER_PREFIX = "adapter:";

    private final Map<String, List<PackageMatcher>> layers = new LinkedHashMap<>();
    private boolean optionalLayers = false;
    private String becauseReason;
    private String description;

    public OnionArchitecture domainModels(String... packageIdentifiers) {
        addMatchers(DOMAIN_MODEL, packageIdentifiers);
        return this;
    }

    public OnionArchitecture domainServices(String... packageIdentifiers) {
        addMatchers(DOMAIN_SERVICE, packageIdentifiers);
        return this;
    }

    public OnionArchitecture applicationServices(String... packageIdentifiers) {
        addMatchers(APPLICATION_SERVICE, packageIdentifiers);
        return this;
    }

    public OnionArchitecture adapter(String name, String... packageIdentifiers) {
        addMatchers(ADAPTER_PREFIX + name, packageIdentifiers);
        return this;
    }

    public OnionArchitecture withOptionalLayers(boolean optionalLayers) {
        this.optionalLayers = optionalLayers;
        return this;
    }

    public OnionArchitecture because(String reason) {
        this.becauseReason = reason;
        return this;
    }

    public OnionArchitecture as(String sentence) {
        this.description = sentence;
        return this;
    }

    private void addMatchers(String layerName, String[] packageIdentifiers) {
        List<PackageMatcher> matchers = layers.computeIfAbsent(layerName, k -> new ArrayList<>());
        if (packageIdentifiers != null) {
            for (String id : packageIdentifiers) {
                matchers.add(PackageMatcher.of(id));
            }
        }
    }

    @Override
    public void check(JavaClasses classes) {
        List<String> violations = new ArrayList<>();
        for (JavaClass jc : classes) {
            String sourceLayer = layerOf(jc.getPackageName());
            if (sourceLayer == null) continue;
            for (String dependency : jc.getDirectDependencyNames()) {
                String targetLayer = layerOf(Architectures.packageOf(dependency));
                if (targetLayer == null || targetLayer.equals(sourceLayer)) continue;
                if (violatesOnion(sourceLayer, targetLayer)) {
                    violations.add("Layer <" + display(sourceLayer) + "> class <" + jc.getName()
                        + "> accesses outer layer <" + display(targetLayer) + "> class <"
                        + dependency + ">" + Architectures.evidenceFor(jc, dependency));
                }
            }
        }
        Architectures.throwIfAny("Onion architecture violation", violations, becauseReason, description);
    }

    private boolean violatesOnion(String sourceLayer, String targetLayer) {
        int sourceRank = rank(sourceLayer);
        int targetRank = rank(targetLayer);
        if (targetRank > sourceRank) {
            return true;
        }
        return sourceRank == 3 && targetRank == 3;
    }

    private String layerOf(String packageName) {
        for (Map.Entry<String, List<PackageMatcher>> entry : layers.entrySet()) {
            for (PackageMatcher matcher : entry.getValue()) {
                if (matcher.matches(packageName)) {
                    return entry.getKey();
                }
            }
        }
        return null;
    }

    private static int rank(String layer) {
        if (DOMAIN_MODEL.equals(layer)) return 0;
        if (DOMAIN_SERVICE.equals(layer)) return 1;
        if (APPLICATION_SERVICE.equals(layer)) return 2;
        if (layer.startsWith(ADAPTER_PREFIX)) return 3;
        return 4;
    }

    private static String display(String layer) {
        if (layer.startsWith(ADAPTER_PREFIX)) {
            return "adapter:" + layer.substring(ADAPTER_PREFIX.length());
        }
        return layer;
    }
}
