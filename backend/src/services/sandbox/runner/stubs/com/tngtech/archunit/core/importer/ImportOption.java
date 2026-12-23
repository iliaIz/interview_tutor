package com.tngtech.archunit.core.importer;

/**
 * Filters imported class locations. All predefined options operate only on
 * the class name/location; they never read source text or the filesystem.
 */
@FunctionalInterface
public interface ImportOption {
    boolean includes(Location location);

    enum Predefined implements ImportOption {
        DO_NOT_INCLUDE_TESTS {
            @Override
            public boolean includes(Location location) {
                return new DoNotIncludeTests().includes(location);
            }
        },
        ONLY_INCLUDE_TESTS {
            @Override
            public boolean includes(Location location) {
                return !new DoNotIncludeTests().includes(location);
            }
        },
        DO_NOT_INCLUDE_ARCHIVES {
            @Override
            public boolean includes(Location location) {
                return true;
            }
        },
        DO_NOT_INCLUDE_JARS {
            @Override
            public boolean includes(Location location) {
                return true;
            }
        },
        DO_NOT_INCLUDE_PACKAGE_INFOS {
            @Override
            public boolean includes(Location location) {
                if (location == null || location.getClassName() == null) return true;
                return !location.getClassName().equals("package-info")
                    && !location.getClassName().endsWith(".package-info");
            }
        }
    }

    class DoNotIncludeTests implements ImportOption {
        @Override
        public boolean includes(Location location) {
            if (location == null || location.getClassName() == null) {
                return true;
            }
            String name = location.getClassName();
            int lastDot = name.lastIndexOf('.');
            String packageName = lastDot > 0 ? name.substring(0, lastDot) : "";
            for (String segment : packageName.split("\\.")) {
                if ("test".equals(segment) || "tests".equals(segment)) {
                    return false;
                }
            }
            String simple = lastDot >= 0 ? name.substring(lastDot + 1) : name;
            int dollar = simple.indexOf('$');
            if (dollar >= 0) {
                simple = simple.substring(0, dollar);
            }
            return !(simple.endsWith("Test") || simple.endsWith("Tests")
                || simple.endsWith("IT") || simple.endsWith("TestCase"));
        }
    }
}
