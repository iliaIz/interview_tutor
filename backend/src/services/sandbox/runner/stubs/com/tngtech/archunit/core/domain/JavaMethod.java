package com.tngtech.archunit.core.domain;

import com.tngtech.archunit.core.importer.ClassFileAnalysisException;
import com.tngtech.archunit.core.importer.ParsedClass;
import java.lang.annotation.Annotation;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.util.Collections;
import java.util.HashSet;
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

    public JavaMethod(ParsedClass.ParsedMethod parsed, JavaClass owner) {
        this.parsed = parsed;
        this.legacyMethod = null;
        this.owner = owner;
    }

    public JavaMethod(Method method, JavaClass owner) {
        this.parsed = null;
        this.legacyMethod = method;
        this.owner = owner;
    }

    public String getName() {
        return parsed != null ? parsed.getName() : legacyMethod.getName();
    }

    public String getDescriptor() {
        if (parsed != null) {
            return parsed.getDescriptor();
        }
        StringBuilder descriptor = new StringBuilder("(");
        for (Class<?> parameter : legacyMethod.getParameterTypes()) {
            descriptor.append(descriptorFor(parameter));
        }
        descriptor.append(')').append(descriptorFor(legacyMethod.getReturnType()));
        return descriptor.toString();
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

    public String getFullName() {
        return owner.getName() + "." + getName() + "()";
    }

    public JavaClass getOwner() {
        return owner;
    }

    public Set<JavaModifier> getModifiers() {
        Set<JavaModifier> mods = new HashSet<>();
        int flags = parsed != null ? parsed.getAccessFlags() : legacyMethod.getModifiers();
        if (Modifier.isPublic(flags)) mods.add(JavaModifier.PUBLIC);
        if (Modifier.isProtected(flags)) mods.add(JavaModifier.PROTECTED);
        if (Modifier.isPrivate(flags)) mods.add(JavaModifier.PRIVATE);
        if (Modifier.isStatic(flags)) mods.add(JavaModifier.STATIC);
        if (Modifier.isFinal(flags)) mods.add(JavaModifier.FINAL);
        if (Modifier.isAbstract(flags)) mods.add(JavaModifier.ABSTRACT);
        if (Modifier.isSynchronized(flags)) mods.add(JavaModifier.SYNCHRONIZED);
        if (Modifier.isNative(flags)) mods.add(JavaModifier.NATIVE);
        return Collections.unmodifiableSet(mods);
    }

    public boolean isAnnotatedWith(Class<? extends Annotation> annotationType) {
        if (parsed != null) {
            return parsed.getAnnotationNames().contains(annotationType.getName());
        }
        return legacyMethod.isAnnotationPresent(annotationType);
    }

    public <A extends Annotation> Optional<A> tryGetAnnotationOfType(Class<A> annotationType) {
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
        return parsed != null ? parsed.getThrownExceptionNames() : Collections.emptySet();
    }

    public Set<ParsedClass.MethodCall> getMethodCalls() {
        return parsed != null ? parsed.getMethodCalls() : Collections.emptySet();
    }

    @Override
    public String toString() {
        return "JavaMethod<" + getFullName() + ">";
    }
}
