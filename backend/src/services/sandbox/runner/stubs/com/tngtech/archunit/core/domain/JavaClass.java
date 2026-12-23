package com.tngtech.archunit.core.domain;

import com.tngtech.archunit.core.importer.ClassFileAnalysisException;
import com.tngtech.archunit.core.importer.ClassFileParser;
import com.tngtech.archunit.core.importer.DescriptorTypes;
import com.tngtech.archunit.core.importer.ParsedClass;
import java.lang.annotation.Annotation;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;

/**
 * Bytecode-backed ArchUnit class model. Classification evidence comes from the
 * compiled class file; reflection is loaded lazily only for annotation
 * instances and reflected method/field lookups.
 */
public class JavaClass {
    private final ParsedClass parsed;
    private final ClassLoader classLoader;
    private final Set<JavaMethod> methods = new LinkedHashSet<>();
    private final Set<JavaField> fields = new LinkedHashSet<>();
    private final Set<String> directDependencies;
    private String sourceCode = "";
    private volatile Class<?> reflectedClass;

    public JavaClass(Class<?> clazz) {
        if (clazz == null) {
            throw new ClassFileAnalysisException("Cannot model null class");
        }
        this.parsed = parseOrReflect(clazz);
        this.classLoader = clazz.getClassLoader();
        this.directDependencies = computeDirectDependencies();
        populateMembers();
    }

    private static ParsedClass parseOrReflect(Class<?> clazz) {
        byte[] bytes = readClassBytes(clazz);
        if (bytes != null) {
            ParsedClass parsedBytes = ClassFileParser.parse(bytes);
            if (!parsedBytes.getName().equals(clazz.getName())) {
                throw new ClassFileAnalysisException("Class-file name " + parsedBytes.getName()
                    + " does not match " + clazz.getName());
            }
            return parsedBytes;
        }
        return reflectModel(clazz);
    }

    private static ParsedClass reflectModel(Class<?> clazz) {
        Set<String> classAnnotations = annotationNames(clazz.getDeclaredAnnotations());
        String superName = clazz.getSuperclass() != null ? clazz.getSuperclass().getName() : null;
        List<String> interfaces = new ArrayList<>();
        for (Class<?> iface : clazz.getInterfaces()) {
            interfaces.add(iface.getName());
        }
        Set<String> references = new LinkedHashSet<>();
        references.addAll(classAnnotations);
        if (superName != null) references.add(superName);
        references.addAll(interfaces);

        List<ParsedClass.ParsedField> fields = new ArrayList<>();
        for (java.lang.reflect.Field field : clazz.getDeclaredFields()) {
            String descriptor = descriptorFor(field.getType());
            Set<String> annotations = annotationNames(field.getDeclaredAnnotations());
            Set<String> fieldRefs = new LinkedHashSet<>(annotations);
            fieldRefs.addAll(DescriptorTypes.referencedClassNames(descriptor));
            fields.add(new ParsedClass.ParsedField(
                field.getName(), descriptor, field.getModifiers(), annotations, fieldRefs));
            references.addAll(fieldRefs);
        }

        List<ParsedClass.ParsedMethod> methods = new ArrayList<>();
        for (Method method : clazz.getDeclaredMethods()) {
            StringBuilder descriptor = new StringBuilder("(");
            for (Class<?> parameter : method.getParameterTypes()) {
                descriptor.append(descriptorFor(parameter));
            }
            descriptor.append(')').append(descriptorFor(method.getReturnType()));
            Set<String> annotations = annotationNames(method.getDeclaredAnnotations());
            Set<String> thrown = new LinkedHashSet<>();
            for (Class<?> exception : method.getExceptionTypes()) {
                thrown.add(exception.getName());
            }
            Set<String> methodRefs = new LinkedHashSet<>(annotations);
            methodRefs.addAll(DescriptorTypes.referencedClassNames(descriptor.toString()));
            methodRefs.addAll(thrown);
            methods.add(new ParsedClass.ParsedMethod(
                method.getName(), descriptor.toString(), method.getModifiers(),
                annotations, thrown, methodRefs, Collections.emptySet(), Collections.emptySet()));
            references.addAll(methodRefs);
        }
        return new ParsedClass(
            clazz.getName(), superName, interfaces, clazz.getModifiers(),
            classAnnotations, fields, methods, references);
    }

    private static Set<String> annotationNames(Annotation[] annotations) {
        Set<String> names = new LinkedHashSet<>();
        if (annotations != null) {
            for (Annotation annotation : annotations) {
                names.add(annotation.annotationType().getName());
            }
        }
        return names;
    }

    private static String descriptorFor(Class<?> type) {
        if (type.isPrimitive()) {
            if (type == byte.class) return "B";
            if (type == char.class) return "C";
            if (type == double.class) return "D";
            if (type == float.class) return "F";
            if (type == int.class) return "I";
            if (type == long.class) return "J";
            if (type == short.class) return "S";
            if (type == boolean.class) return "Z";
            if (type == void.class) return "V";
        }
        if (type.isArray()) {
            return type.getName().replace('.', '/');
        }
        return "L" + type.getName().replace('.', '/') + ";";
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

    private static byte[] readClassBytes(Class<?> clazz) {
        String resource = "/" + clazz.getName().replace('.', '/') + ".class";
        try (java.io.InputStream in = clazz.getResourceAsStream(resource)) {
            if (in == null) {
                return null;
            }
            return in.readAllBytes();
        } catch (java.io.IOException e) {
            throw new ClassFileAnalysisException("Unable to read class bytes for " + clazz.getName(), e);
        }
    }

    private void populateMembers() {
        for (ParsedClass.ParsedMethod method : parsed.getMethods()) {
            if (!method.isConstructor() && !method.isStaticInitializer()) {
                methods.add(new JavaMethod(method, this));
            }
        }
        for (ParsedClass.ParsedField field : parsed.getFields()) {
            fields.add(new JavaField(field, this));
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

    public Set<JavaMethod> getMethods() {
        return Collections.unmodifiableSet(methods);
    }

    public Set<JavaField> getFields() {
        return Collections.unmodifiableSet(fields);
    }

    public boolean isAnnotatedWith(Class<? extends Annotation> annotationType) {
        return parsed.getAnnotationNames().contains(annotationType.getName());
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
        return Objects.equals(parsed.getName(), other.parsed.getName());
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
