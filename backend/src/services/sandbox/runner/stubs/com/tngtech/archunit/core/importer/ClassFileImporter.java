package com.tngtech.archunit.core.importer;

import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import java.util.*;

public class ClassFileImporter {
    /**
     * Thread-scoped registry: concurrent mutant evaluations must never observe
     * each other's imported classes (KATA-TEST-31 non-flaky invariant).
     * InheritableThreadLocal is required because @Test methods execute on virtual
     * threads that do not inherit plain ThreadLocal values.
     */
    private static final InheritableThreadLocal<Map<String, JavaClass>> REGISTERED_CLASSES =
        new InheritableThreadLocal<>() {
            @Override
            protected Map<String, JavaClass> initialValue() {
                return new HashMap<>();
            }

            @Override
            protected Map<String, JavaClass> childValue(Map<String, JavaClass> parent) {
                return parent != null ? new HashMap<>(parent) : new HashMap<>();
            }
        };

    public static void registerClass(Class<?> clazz, String sourceCode) {
        JavaClass jc = new JavaClass(clazz);
        jc.setSourceCode(sourceCode);
        REGISTERED_CLASSES.get().put(clazz.getName(), jc);
    }

    public static void clear() {
        REGISTERED_CLASSES.remove();
    }

    public JavaClasses importPackages(String... packages) {
        Map<String, JavaClass> registered = REGISTERED_CLASSES.get();
        List<JavaClass> matched = new ArrayList<>();
        for (JavaClass jc : registered.values()) {
            for (String pkg : packages) {
                if (jc.getPackageName().startsWith(pkg)) {
                    matched.add(jc);
                    break;
                }
            }
        }
        return new JavaClasses(matched);
    }
}
