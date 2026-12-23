package com.tngtech.archunit.core.importer;

import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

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
                return new LinkedHashMap<>();
            }

            @Override
            protected Map<String, JavaClass> childValue(Map<String, JavaClass> parent) {
                return parent != null ? new LinkedHashMap<>(parent) : new LinkedHashMap<>();
            }
        };

    private final List<ImportOption> importOptions;

    public ClassFileImporter() {
        this.importOptions = new ArrayList<>();
    }

    private ClassFileImporter(List<ImportOption> importOptions) {
        this.importOptions = new ArrayList<>(importOptions);
    }

    public ClassFileImporter withImportOption(ImportOption... options) {
        List<ImportOption> combined = new ArrayList<>(this.importOptions);
        if (options != null) {
            combined.addAll(Arrays.asList(options));
        }
        return new ClassFileImporter(combined);
    }

    /**
     * Source-compatible registration entry point. The class file bytes are read
     * from the defining classloader and parsed; the source text is retained only
     * for API compatibility and is never consulted by ArchUnit rules.
     */
    public static void registerClass(Class<?> clazz, String sourceCode) {
        if (clazz == null) {
            throw new ClassFileAnalysisException("Cannot register null class");
        }
        JavaClass jc = new JavaClass(clazz);
        jc.setSourceCode(sourceCode);
        REGISTERED_CLASSES.get().put(jc.getName(), jc);
    }

    public static void registerClassBytes(String className, byte[] bytes) {
        ClassLoader callerLoader = null;
        try {
            callerLoader = StackWalker.getInstance(StackWalker.Option.RETAIN_CLASS_REFERENCE)
                .walk(frames -> frames.skip(1).findFirst()
                    .map(frame -> frame.getDeclaringClass().getClassLoader())
                    .orElse(null));
        } catch (RuntimeException ignored) {
            // Fall back to the context classloader below.
        }
        if (callerLoader == null) {
            callerLoader = Thread.currentThread().getContextClassLoader();
        }
        registerClassBytes(className, bytes, callerLoader);
    }

    public static void registerClassBytes(String className, byte[] bytes, ClassLoader classLoader) {
        ParsedClass parsed = ClassFileParser.parse(bytes);
        if (className != null && !className.equals(parsed.getName())) {
            throw new ClassFileAnalysisException("Registered class name " + className
                + " does not match class-file name " + parsed.getName());
        }
        JavaClass jc = new JavaClass(parsed, classLoader);
        REGISTERED_CLASSES.get().put(jc.getName(), jc);
    }

    public static JavaClass findRegisteredClass(String name) {
        if (name == null) {
            return null;
        }
        return REGISTERED_CLASSES.get().get(name);
    }

    public static void clear() {
        REGISTERED_CLASSES.remove();
    }

    public JavaClasses importPackages(String... packages) {
        Map<String, JavaClass> registered = REGISTERED_CLASSES.get();
        List<JavaClass> candidates = new ArrayList<>(registered.values());
        candidates.sort(Comparator.comparing(JavaClass::getName));
        List<JavaClass> matched = new ArrayList<>();
        for (JavaClass jc : candidates) {
            if (jc.isSynthetic() || !inPackages(jc.getPackageName(), packages)) {
                continue;
            }
            Location location = new Location(jc.getName());
            boolean included = true;
            for (ImportOption option : importOptions) {
                if (option != null && !option.includes(location)) {
                    included = false;
                    break;
                }
            }
            if (included) {
                matched.add(jc);
            }
        }
        return new JavaClasses(matched);
    }

    private static boolean inPackages(String packageName, String[] packages) {
        if (packages == null || packages.length == 0) {
            return false;
        }
        for (String pkg : packages) {
            if (pkg == null) continue;
            if (packageName.equals(pkg) || (pkg.length() > 0 && packageName.startsWith(pkg + "."))) {
                return true;
            }
        }
        return false;
    }
}
