package com.tngtech.archunit.core.domain;

import com.tngtech.archunit.core.importer.ClassFileAnalysisException;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.DescriptorTypes;
import com.tngtech.archunit.core.importer.ParsedClass;
import java.lang.annotation.Annotation;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Bytecode-backed ArchUnit class model. Classification evidence comes from the
 * compiled class file; reflection is loaded lazily only for annotation
 * instances and reflected method/field lookups.
 */
public class JavaClass {
    private static final int ACC_INTERFACE = 0x0200;
    private static final int ACC_ANNOTATION = 0x2000;
    private static final int ACC_ENUM = 0x4000;
    private static final int ACC_RECORD = 0x10000;
    private static final ConcurrentHashMap<String, JavaClass> EXTERNAL_CACHE = new ConcurrentHashMap<>();

    private final ParsedClass parsed;
    private final ClassLoader classLoader;
    private final Set<JavaMethod> methods = new LinkedHashSet<>();
    private final Set<JavaField> fields = new LinkedHashSet<>();
    private final Set<String> directDependencies;
    private String sourceCode = "";
    private volatile Class<?> reflectedClass;
    private volatile Set<JavaMethodCall> methodCallsFromSelf;

    public JavaClass(Class<?> clazz) {
        if (clazz == null) {
            throw new ClassFileAnalysisException("Cannot model null class");
        }
        this.parsed = JavaReflectionModel.parseOrReflect(clazz);
        this.classLoader = clazz.getClassLoader();
        this.directDependencies = computeDirectDependencies();
        populateMembers();
    }

    public JavaClass(ParsedClass parsed, ClassLoader classLoader) {
        if (parsed == null) {
            throw new ClassFileAnalysisException("Cannot model null parsed class");
        }
        this.parsed = parsed;
        this.classLoader = classLoader;
        this.directDependencies = computeDirectDependencies();
        populateMembers();
    }

    public static JavaClass ofName(String name, ClassLoader loader) {
        if (name == null || name.isEmpty()) {
            throw new ClassFileAnalysisException("Class name is empty");
        }
        JavaClass registered = ClassFileImporter.findRegisteredClass(name);
        if (registered != null) {
            return registered;
        }
        ClassLoader effective = loader != null ? loader
            : Thread.currentThread().getContextClassLoader();
        if (effective == null) {
            effective = JavaClass.class.getClassLoader();
        }
        final ClassLoader lookupLoader = effective;
        return EXTERNAL_CACHE.computeIfAbsent(name, key -> {
            try {
                Class<?> clazz = Class.forName(key, false, lookupLoader);
                return new JavaClass(clazz);
            } catch (ClassNotFoundException | LinkageError | RuntimeException e) {
                ParsedClass stub = new ParsedClass(key, null, Collections.emptyList(), 0,
                    Collections.emptySet(), Collections.emptyList(), Collections.emptyList(),
                    Collections.emptySet());
                return new JavaClass(stub, lookupLoader);
            }
        });
    }

    public static JavaClass ofName(String name) {
        return ofName(name, Thread.currentThread().getContextClassLoader());
    }

    private void populateMembers() {
        for (ParsedClass.ParsedMethod method : parsed.getMethods()) {
            if (method.isConstructor() || method.isStaticInitializer()) {
                continue;
            }
            JavaMethod jm = new JavaMethod(method, this);
            if (jm.isSynthetic() || jm.isBridge() || jm.isAccessor()) {
                continue;
            }
            methods.add(jm);
        }
        for (ParsedClass.ParsedField field : parsed.getFields()) {
            JavaField jf = new JavaField(field, this);
            if (jf.isSynthetic()) {
                continue;
            }
            fields.add(jf);
        }
    }

    private Set<String> computeDirectDependencies() {
        Set<String> deps = new LinkedHashSet<>();
        addDependency(deps, parsed.getSuperName());
        for (String interfaceName : parsed.getInterfaceNames()) {
            addDependency(deps, interfaceName);
        }
        for (String reference : parsed.getReferencedClassNames()) {
            addDependency(deps, reference);
        }
        return Collections.unmodifiableSet(deps);
    }

    private void addDependency(Set<String> target, String rawName) {
        String normalized = normalizeReference(rawName);
        if (normalized == null || normalized.equals(parsed.getName())
            || normalized.equals("java.lang.Object")) {
            return;
        }
        target.add(normalized);
    }

    private static String normalizeReference(String rawName) {
        if (rawName == null || rawName.isEmpty()) {
            return null;
        }
        String name = rawName;
        if (name.charAt(0) == '[') {
            int i = 0;
            while (i < name.length() && name.charAt(i) == '[') {
                i++;
            }
            if (i >= name.length() || name.charAt(i) != 'L' || !name.endsWith(";")) {
                return null;
            }
            name = name.substring(i + 1, name.length() - 1).replace('/', '.');
        } else if (name.charAt(0) == 'L' && name.endsWith(";") && name.length() > 2) {
            name = name.substring(1, name.length() - 1).replace('/', '.');
        } else {
            name = name.replace('/', '.');
        }
        switch (name) {
            case "byte", "char", "double", "float", "int", "long", "short", "boolean", "void":
                return null;
            default:
                return name;
        }
    }

    public void setSourceCode(String sourceCode) {
        this.sourceCode = sourceCode != null ? sourceCode : "";
    }

    /** Retained for API compatibility only; rules never consult source text. */
    public String getSourceCode() {
        return sourceCode;
    }

    public String getName() {
        return parsed.getName();
    }

    public String getSimpleName() {
        String name = parsed.getName();
        int dot = name.lastIndexOf('.');
        String simple = dot >= 0 ? name.substring(dot + 1) : name;
        int dollar = simple.lastIndexOf('$');
        return dollar >= 0 ? simple.substring(dollar + 1) : simple;
    }

    public String getPackageName() {
        int dot = parsed.getName().lastIndexOf('.');
        return dot >= 0 ? parsed.getName().substring(0, dot) : "";
    }

    public String getSourceFileName() {
        return getSimpleName() + ".java";
    }

    ClassLoader getClassLoader() {
        return classLoader;
    }

    public Set<JavaMethod> getMethods() {
        return Collections.unmodifiableSet(methods);
    }

    public Set<JavaField> getFields() {
        return Collections.unmodifiableSet(fields);
    }

    public Set<JavaModifier> getModifiers() {
        return ModifierFlags.forClass(parsed.getAccessFlags());
    }

    public boolean isSynthetic() {
        return getModifiers().contains(JavaModifier.SYNTHETIC);
    }

    public boolean isRecord() {
        return (parsed.getAccessFlags() & ACC_RECORD) != 0
            || "java.lang.Record".equals(parsed.getSuperName());
    }

    public boolean isInterface() {
        return (parsed.getAccessFlags() & ACC_INTERFACE) != 0;
    }

    public boolean isEnum() {
        return (parsed.getAccessFlags() & ACC_ENUM) != 0;
    }

    public boolean isAnnotation() {
        return (parsed.getAccessFlags() & ACC_ANNOTATION) != 0;
    }

    public Set<String> getAnnotationNames() {
        return parsed.getAnnotationNames();
    }

    public boolean isAnnotatedWith(String annotationName) {
        return annotationName != null && parsed.getAnnotationNames().contains(annotationName);
    }

    public boolean isAnnotatedWith(Class<? extends Annotation> annotationType) {
        return annotationType != null && isAnnotatedWith(annotationType.getName());
    }

    public <A extends Annotation> Optional<A> tryGetAnnotationOfType(Class<A> annotationType) {
        return Optional.ofNullable(loadReflectedClass().getAnnotation(annotationType));
    }

    public Set<String> getDirectDependencyNames() {
        return directDependencies;
    }

    public Set<String> getReferencedClassNames() {
        Set<String> names = new LinkedHashSet<>();
        for (String reference : parsed.getReferencedClassNames()) {
            String normalized = normalizeReference(reference);
            if (normalized != null && !normalized.equals(parsed.getName())) {
                names.add(normalized);
            }
        }
        return Collections.unmodifiableSet(names);
    }

    public Set<JavaMethodCall> getMethodCallsFromSelf() {
        Set<JavaMethodCall> cached = methodCallsFromSelf;
        if (cached != null) {
            return cached;
        }
        synchronized (this) {
            if (methodCallsFromSelf == null) {
                Set<JavaMethodCall> calls = new LinkedHashSet<>();
                for (ParsedClass.ParsedMethod pm : parsed.getMethods()) {
                    if (isIgnoredSyntheticCallSource(pm)) {
                        continue;
                    }
                    List<ParsedClass.MethodCall> ordered = new ArrayList<>(pm.getMethodCalls());
                    ordered.sort(Comparator.comparingInt(ParsedClass.MethodCall::lineNumber)
                        .thenComparing(ParsedClass.MethodCall::owner)
                        .thenComparing(ParsedClass.MethodCall::name)
                        .thenComparing(ParsedClass.MethodCall::descriptor));
                    for (ParsedClass.MethodCall call : ordered) {
                        calls.add(new JavaMethodCall(this, pm, call));
                    }
                }
                methodCallsFromSelf = Collections.unmodifiableSet(calls);
            }
            return methodCallsFromSelf;
        }
    }

    /**
     * Lambda bodies live in synthetic {@code lambda$...} methods and must be
     * analysed; compiler bridges and field/private accessors are noise.
     */
    private static boolean isIgnoredSyntheticCallSource(ParsedClass.ParsedMethod method) {
        String name = method.getName();
        if ((method.getAccessFlags() & ModifierFlags.ACC_BRIDGE) != 0) {
            return true;
        }
        return name.startsWith("access$") || name.startsWith("$deserializeLambda$");
    }

    public Set<ParsedClass.MethodCall> getAllMethodCalls() {
        return parsed.getMethodCalls();
    }

    public Set<ParsedClass.FieldAccess> getAllFieldAccesses() {
        return parsed.getFieldAccesses();
    }

    public Class<?> getReflectedClass() {
        return loadReflectedClass();
    }

    Class<?> loadReflectedClass() {
        Class<?> loaded = reflectedClass;
        if (loaded != null) {
            return loaded;
        }
        synchronized (this) {
            if (reflectedClass != null) {
                return reflectedClass;
            }
            try {
                Class<?> resolved;
                if (classLoader != null) {
                    resolved = Class.forName(parsed.getName(), false, classLoader);
                } else {
                    resolved = loadWithoutExplicitLoader();
                }
                reflectedClass = resolved;
                return resolved;
            } catch (ClassNotFoundException | LinkageError e) {
                throw new ClassFileAnalysisException(
                    "Unable to load reflected class " + parsed.getName() + ": " + e.getMessage(), e);
            }
        }
    }

    private Class<?> loadWithoutExplicitLoader() throws ClassNotFoundException {
        ClassLoader context = Thread.currentThread().getContextClassLoader();
        try {
            return Class.forName(parsed.getName(), false, context);
        } catch (ClassNotFoundException ignored) {
            return Class.forName(parsed.getName(), false, JavaClass.class.getClassLoader());
        }
    }

    Method resolveReflectedMethod(ParsedClass.ParsedMethod method) {
        if (method.isConstructor() || method.isStaticInitializer()) {
            throw new ClassFileAnalysisException(
                "Reflected Method is unavailable for " + method.getName() + " in " + parsed.getName());
        }
        Class<?> ownerClass = loadReflectedClass();
        ClassLoader loader = ownerClass.getClassLoader() != null ? ownerClass.getClassLoader() : classLoader;
        try {
            Class<?>[] parameterTypes = DescriptorTypes.resolveParameterTypes(method.getDescriptor(), loader);
            return ownerClass.getDeclaredMethod(method.getName(), parameterTypes);
        } catch (ReflectiveOperationException e) {
            throw new ClassFileAnalysisException(
                "Unable to resolve reflected method " + parsed.getName() + "." + method.getName()
                    + method.getDescriptor() + ": " + e.getMessage(), e);
        }
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof JavaClass other)) return false;
        return java.util.Objects.equals(parsed.getName(), other.parsed.getName());
    }

    @Override
    public int hashCode() {
        return parsed.getName().hashCode();
    }

    @Override
    public String toString() {
        return "JavaClass<" + parsed.getName() + ">";
    }
}
