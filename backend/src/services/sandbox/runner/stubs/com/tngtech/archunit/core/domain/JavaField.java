package com.tngtech.archunit.core.domain;

import com.tngtech.archunit.core.importer.ClassFileAnalysisException;
import com.tngtech.archunit.core.importer.DescriptorTypes;
import com.tngtech.archunit.core.importer.ParsedClass;
import java.lang.annotation.Annotation;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.util.Collections;
import java.util.HashSet;
import java.util.Optional;
import java.util.Set;

/**
 * Bytecode-backed field metadata. Reflection is consulted only when a caller
 * asks for real annotation instances or the reflected field.
 */
public class JavaField {
    private final ParsedClass.ParsedField field;
    private final JavaClass owner;

    public JavaField(ParsedClass.ParsedField field, JavaClass owner) {
        this.field = field;
        this.owner = owner;
    }

    public String getName() {
        return field.getName();
    }

    public String getFullName() {
        return owner.getName() + "." + field.getName();
    }

    public JavaClass getOwner() {
        return owner;
    }

    public String getDescriptor() {
        return field.getDescriptor();
    }

    public String getTypeName() {
        return DescriptorTypes.classNameFromDescriptor(field.getDescriptor());
    }

    public Set<JavaModifier> getModifiers() {
        Set<JavaModifier> mods = new HashSet<>();
        int flags = field.getAccessFlags();
        if (Modifier.isPublic(flags)) mods.add(JavaModifier.PUBLIC);
        if (Modifier.isProtected(flags)) mods.add(JavaModifier.PROTECTED);
        if (Modifier.isPrivate(flags)) mods.add(JavaModifier.PRIVATE);
        if (Modifier.isStatic(flags)) mods.add(JavaModifier.STATIC);
        if (Modifier.isFinal(flags)) mods.add(JavaModifier.FINAL);
        if (Modifier.isTransient(flags)) mods.add(JavaModifier.TRANSIENT);
        if (Modifier.isVolatile(flags)) mods.add(JavaModifier.VOLATILE);
        return Collections.unmodifiableSet(mods);
    }

    public Set<String> getDirectDependencyNames() {
        return field.getReferencedClassNames();
    }

    public boolean isAnnotatedWith(Class<? extends Annotation> annotationType) {
        return field.getAnnotationNames().contains(annotationType.getName());
    }

    public <A extends Annotation> Optional<A> tryGetAnnotationOfType(Class<A> annotationType) {
        return Optional.ofNullable(getReflectedField().getAnnotation(annotationType));
    }

    public Field getReflectedField() {
        try {
            return owner.loadReflectedClass().getDeclaredField(field.getName());
        } catch (NoSuchFieldException | RuntimeException e) {
            throw new ClassFileAnalysisException(
                "Unable to resolve reflected field " + getFullName() + ": " + e.getMessage(), e);
        }
    }

    @Override
    public String toString() {
        return "JavaField<" + getFullName() + ">";
    }
}
