package com.tngtech.archunit.core.importer;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/**
 * Immutable bytecode-backed metadata for one compiled class. This is the sole
 * classification input for the ArchUnit domain model; source text is never
 * consulted.
 */
public final class ParsedClass {
    public record MethodCall(String owner, String name, String descriptor, int lineNumber) {
        public MethodCall(String owner, String name, String descriptor) {
            this(owner, name, descriptor, 0);
        }
    }

    public record FieldAccess(String owner, String name, String descriptor, int lineNumber) {
        public FieldAccess(String owner, String name, String descriptor) {
            this(owner, name, descriptor, 0);
        }
    }

    public static final class ParsedField {
        private final String name;
        private final String descriptor;
        private final int accessFlags;
        private final Set<String> annotationNames;
        private final Set<String> referencedClassNames;

        public ParsedField(
            String name,
            String descriptor,
            int accessFlags,
            Set<String> annotationNames,
            Set<String> referencedClassNames
        ) {
            this.name = name;
            this.descriptor = descriptor;
            this.accessFlags = accessFlags;
            this.annotationNames = immutableCopy(annotationNames);
            this.referencedClassNames = immutableCopy(referencedClassNames);
        }

        public String getName() { return name; }
        public String getDescriptor() { return descriptor; }
        public int getAccessFlags() { return accessFlags; }
        public Set<String> getAnnotationNames() { return annotationNames; }
        public Set<String> getReferencedClassNames() { return referencedClassNames; }
    }

    public static final class ParsedMethod {
        private final String name;
        private final String descriptor;
        private final int accessFlags;
        private final Set<String> annotationNames;
        private final Set<String> thrownExceptionNames;
        private final Set<String> referencedClassNames;
        private final Set<MethodCall> methodCalls;
        private final Set<FieldAccess> fieldAccesses;

        public ParsedMethod(
            String name,
            String descriptor,
            int accessFlags,
            Set<String> annotationNames,
            Set<String> thrownExceptionNames,
            Set<String> referencedClassNames,
            Set<MethodCall> methodCalls,
            Set<FieldAccess> fieldAccesses
        ) {
            this.name = name;
            this.descriptor = descriptor;
            this.accessFlags = accessFlags;
            this.annotationNames = immutableCopy(annotationNames);
            this.thrownExceptionNames = immutableCopy(thrownExceptionNames);
            this.referencedClassNames = immutableCopy(referencedClassNames);
            this.methodCalls = immutableSetCopy(methodCalls);
            this.fieldAccesses = immutableSetCopy(fieldAccesses);
        }

        public String getName() { return name; }
        public String getDescriptor() { return descriptor; }
        public int getAccessFlags() { return accessFlags; }
        public Set<String> getAnnotationNames() { return annotationNames; }
        public Set<String> getThrownExceptionNames() { return thrownExceptionNames; }
        public Set<String> getReferencedClassNames() { return referencedClassNames; }
        public Set<MethodCall> getMethodCalls() { return methodCalls; }
        public Set<FieldAccess> getFieldAccesses() { return fieldAccesses; }

        public boolean isConstructor() {
            return "<init>".equals(name);
        }

        public boolean isStaticInitializer() {
            return "<clinit>".equals(name);
        }
    }

    private final String name;
    private final String superName;
    private final List<String> interfaceNames;
    private final int accessFlags;
    private final Set<String> annotationNames;
    private final List<ParsedField> fields;
    private final List<ParsedMethod> methods;
    private final Set<MethodCall> methodCalls;
    private final Set<FieldAccess> fieldAccesses;
    private final Set<String> referencedClassNames;

    public ParsedClass(
        String name,
        String superName,
        List<String> interfaceNames,
        int accessFlags,
        Set<String> annotationNames,
        List<ParsedField> fields,
        List<ParsedMethod> methods,
        Set<String> referencedClassNames
    ) {
        this.name = name;
        this.superName = superName;
        this.interfaceNames = Collections.unmodifiableList(new ArrayList<>(interfaceNames));
        this.accessFlags = accessFlags;
        this.annotationNames = immutableCopy(annotationNames);
        this.fields = Collections.unmodifiableList(new ArrayList<>(fields));
        this.methods = Collections.unmodifiableList(new ArrayList<>(methods));
        Set<MethodCall> calls = new LinkedHashSet<>();
        Set<FieldAccess> accesses = new LinkedHashSet<>();
        for (ParsedMethod method : this.methods) {
            calls.addAll(method.getMethodCalls());
            accesses.addAll(method.getFieldAccesses());
        }
        this.methodCalls = immutableSetCopy(calls);
        this.fieldAccesses = immutableSetCopy(accesses);
        this.referencedClassNames = immutableCopy(referencedClassNames);
    }

    public String getName() { return name; }
    public String getSuperName() { return superName; }
    public List<String> getInterfaceNames() { return interfaceNames; }
    public int getAccessFlags() { return accessFlags; }
    public Set<String> getAnnotationNames() { return annotationNames; }
    public List<ParsedField> getFields() { return fields; }
    public List<ParsedMethod> getMethods() { return methods; }
    public Set<MethodCall> getMethodCalls() { return methodCalls; }
    public Set<FieldAccess> getFieldAccesses() { return fieldAccesses; }
    public Set<String> getReferencedClassNames() { return referencedClassNames; }

    private static Set<String> immutableCopy(Set<String> source) {
        if (source == null || source.isEmpty()) {
            return Collections.emptySet();
        }
        return Collections.unmodifiableSet(new LinkedHashSet<>(source));
    }

    private static <T> Set<T> immutableSetCopy(Set<T> source) {
        if (source == null || source.isEmpty()) {
            return Collections.emptySet();
        }
        return Collections.unmodifiableSet(new LinkedHashSet<>(source));
    }
}
