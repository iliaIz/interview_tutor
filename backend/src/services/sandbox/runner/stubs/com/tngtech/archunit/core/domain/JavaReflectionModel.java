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
import java.util.Set;

/**
 * Reflection helpers extracted from {@link JavaClass} to keep the bytecode
 * model file focused and within the cognitive size bound.
 */
final class JavaReflectionModel {
    private JavaReflectionModel() {}

    static ParsedClass parseOrReflect(Class<?> clazz) {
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

    static ParsedClass reflectModel(Class<?> clazz) {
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

    static Set<String> annotationNames(Annotation[] annotations) {
        Set<String> names = new LinkedHashSet<>();
        if (annotations != null) {
            for (Annotation annotation : annotations) {
                names.add(annotation.annotationType().getName());
            }
        }
        return names;
    }

    static String descriptorFor(Class<?> type) {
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

    static byte[] readClassBytes(Class<?> clazz) {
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
}
