package com.tngtech.archunit.core.domain;

import com.tngtech.archunit.core.importer.ClassFileAnalysisException;
import com.tngtech.archunit.core.importer.DescriptorTypes;
import com.tngtech.archunit.core.importer.ParsedClass;
import java.lang.annotation.Annotation;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import java.util.Set;

/**
 * Bytecode-backed method metadata. Annotations and reflected method lookups
 * are resolved lazily through the classloader supplied at import time.
 */
public class JavaMethod {
    private final ParsedClass.ParsedMethod parsed;
    private final Method legacyMethod;
    private final JavaClass owner;
    private final String referenceName;
    private final String referenceDescriptor;

    public JavaMethod(ParsedClass.ParsedMethod parsed, JavaClass owner) {
        this.parsed = parsed;
        this.legacyMethod = null;
        this.owner = owner;
        this.referenceName = null;
        this.referenceDescriptor = null;
    }

    public JavaMethod(Method method, JavaClass owner) {
        this.parsed = null;
        this.legacyMethod = method;
        this.owner = owner;
        this.referenceName = null;
        this.referenceDescriptor = null;
    }

    /** Lightweight call-target reference (may point at a class outside the import). */
    public JavaMethod(String name, String descriptor, JavaClass owner) {
        this.parsed = null;
        this.legacyMethod = null;
        this.owner = owner;
        this.referenceName = name;
        this.referenceDescriptor = descriptor;
    }

    public String getName() {
        if (parsed != null) return parsed.getName();
        if (legacyMethod != null) return legacyMethod.getName();
        return referenceName;
    }

    public String getDescriptor() {
        if (parsed != null) {
            return parsed.getDescriptor();
        }
        if (legacyMethod != null) {
            StringBuilder descriptor = new StringBuilder("(");
            for (Class<?> parameter : legacyMethod.getParameterTypes()) {
                descriptor.append(JavaReflectionModel.descriptorFor(parameter));
            }
            descriptor.append(')').append(JavaReflectionModel.descriptorFor(legacyMethod.getReturnType()));
            return descriptor.toString();
        }
        return referenceDescriptor;
    }

    public String getFullName() {
        return owner.getName() + "." + getName() + "()";
    }

    public JavaClass getOwner() {
        return owner;
    }

    public Set<JavaModifier> getModifiers() {
        if (parsed != null) {
            return ModifierFlags.forMethod(parsed.getAccessFlags());
        }
        if (legacyMethod != null) {
            return ModifierFlags.forMethod(legacyMethod.getModifiers());
        }
        return Collections.emptySet();
    }

    public boolean isSynthetic() {
        String name = getName();
        return getModifiers().contains(JavaModifier.SYNTHETIC)
            || (name != null && (name.startsWith("lambda$") || name.startsWith("access$")
                || name.startsWith("$deserializeLambda$")));
    }

    public boolean isBridge() {
        return getModifiers().contains(JavaModifier.BRIDGE);
    }

    public boolean isAccessor() {
        String name = getName();
        return name != null && (name.startsWith("access$") || name.startsWith("lambda$")
            || name.startsWith("$deserializeLambda$"));
    }

    public Set<String> getAnnotationNames() {
        if (parsed != null) {
            return parsed.getAnnotationNames();
        }
        if (legacyMethod != null) {
            return JavaReflectionModel.annotationNames(legacyMethod.getDeclaredAnnotations());
        }
        return Collections.emptySet();
    }

    public boolean isAnnotatedWith(String annotationName) {
        return annotationName != null && getAnnotationNames().contains(annotationName);
    }

    public boolean isAnnotatedWith(Class<? extends Annotation> annotationType) {
        if (annotationType == null) return false;
        if (parsed != null || legacyMethod != null) {
            return isAnnotatedWith(annotationType.getName());
        }
        return false;
    }

    public List<String> getParameterTypeNames() {
        String descriptor = getDescriptor();
        if (descriptor == null || !descriptor.startsWith("(")) {
            return Collections.emptyList();
        }
        List<String> names = new ArrayList<>();
        for (String param : DescriptorTypes.parameterDescriptors(descriptor)) {
            names.add(DescriptorTypes.classNameFromDescriptor(param));
        }
        return Collections.unmodifiableList(names);
    }

    public List<Class<?>> getParameterTypes() {
        String descriptor = getDescriptor();
        if (descriptor == null || !descriptor.startsWith("(")) {
            return Collections.emptyList();
        }
        ClassLoader loader = owner != null ? owner.getClassLoader() : null;
        if (loader == null) {
            loader = Thread.currentThread().getContextClassLoader();
        }
        try {
            Class<?>[] types = DescriptorTypes.resolveParameterTypes(descriptor, loader);
            List<Class<?>> out = new ArrayList<>();
            Collections.addAll(out, types);
            return Collections.unmodifiableList(out);
        } catch (ClassNotFoundException e) {
            throw new ClassFileAnalysisException(
                "Unable to resolve parameter types for " + getFullName() + ": " + e.getMessage(), e);
        }
    }

    public <A extends Annotation> Optional<A> tryGetAnnotationOfType(Class<A> annotationType) {
        if (parsed == null && legacyMethod == null) {
            return Optional.empty();
        }
        return Optional.ofNullable(getReflectedMethod().getAnnotation(annotationType));
    }

    public Method getReflectedMethod() {
        if (legacyMethod != null) {
            return legacyMethod;
        }
        if (parsed == null) {
            throw new ClassFileAnalysisException("Method metadata is missing for " + getFullName());
        }
        return owner.resolveReflectedMethod(parsed);
    }

    public Set<String> getThrownExceptionNames() {
        if (parsed != null) return parsed.getThrownExceptionNames();
        if (legacyMethod != null) {
            Set<String> names = new java.util.LinkedHashSet<>();
            for (Class<?> exception : legacyMethod.getExceptionTypes()) {
                names.add(exception.getName());
            }
            return Collections.unmodifiableSet(names);
        }
        return Collections.emptySet();
    }

    public Set<ParsedClass.MethodCall> getMethodCalls() {
        return parsed != null ? parsed.getMethodCalls() : Collections.emptySet();
    }

    @Override
    public String toString() {
        return "JavaMethod<" + getFullName() + ">";
    }
}
