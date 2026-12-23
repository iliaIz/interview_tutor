package com.tngtech.archunit.core.domain;

import com.tngtech.archunit.core.importer.ClassFileAnalysisException;
import com.tngtech.archunit.core.importer.DescriptorTypes;
import com.tngtech.archunit.core.importer.ParsedClass;
import java.lang.annotation.Annotation;
import java.lang.reflect.Field;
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
        return ModifierFlags.forField(field.getAccessFlags());
    }

    public boolean isSynthetic() {
        return getModifiers().contains(JavaModifier.SYNTHETIC);
    }

    public Set<String> getDirectDependencyNames() {
        return field.getReferencedClassNames();
    }

    public Set<String> getAnnotationNames() {
        return field.getAnnotationNames();
    }

    public boolean isAnnotatedWith(String annotationName) {
        return annotationName != null && field.getAnnotationNames().contains(annotationName);
    }

    public boolean isAnnotatedWith(Class<? extends Annotation> annotationType) {
        return annotationType != null && isAnnotatedWith(annotationType.getName());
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
