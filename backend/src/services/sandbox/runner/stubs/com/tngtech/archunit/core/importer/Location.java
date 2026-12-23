package com.tngtech.archunit.core.importer;

import java.net.URI;

/** Classpath location of a compiled class, used by {@link ImportOption}. */
public final class Location {
    private final String className;

    public Location(String className) {
        this.className = className;
    }

    public String getClassName() {
        return className;
    }

    public boolean contains(String name) {
        return className != null && className.equals(name);
    }

    public URI asURI() {
        String safe = className != null ? className : "";
        return URI.create("class:" + safe);
    }

    @Override
    public String toString() {
        return "class:" + className;
    }
}
