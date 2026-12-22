package org.assertj.core.api;

import java.lang.reflect.Field;
import java.lang.reflect.Method;

/** Reflection helper for AssertJ-style property/field extraction from POJOs and records. */
final class PropertyExtractor {
    private PropertyExtractor() {
    }

    static Object extract(Object target, String propertyOrField) {
        if (target == null) {
            return null;
        }
        if (propertyOrField == null || propertyOrField.isEmpty()) {
            throw new IllegalArgumentException("propertyOrField must not be empty");
        }
        String capitalized = Character.toUpperCase(propertyOrField.charAt(0)) + propertyOrField.substring(1);
        String[] methodNames = {propertyOrField, "get" + capitalized, "is" + capitalized};
        for (String name : methodNames) {
            Method method = findMethod(target.getClass(), name);
            if (method != null) {
                try {
                    method.setAccessible(true);
                    return method.invoke(target);
                } catch (ReflectiveOperationException error) {
                    throw new IllegalStateException("Unable to invoke property method " + name, error);
                }
            }
        }
        Field field = findField(target.getClass(), propertyOrField);
        if (field != null) {
            try {
                field.setAccessible(true);
                return field.get(target);
            } catch (ReflectiveOperationException error) {
                throw new IllegalStateException("Unable to read property field " + propertyOrField, error);
            }
        }
        throw new IllegalArgumentException(
            "No getter or field found for property <" + propertyOrField + "> on " + target.getClass().getName());
    }

    private static Method findMethod(Class<?> type, String name) {
        Class<?> current = type;
        while (current != null && current != Object.class) {
            try {
                return current.getDeclaredMethod(name);
            } catch (NoSuchMethodException ignored) {
                current = current.getSuperclass();
            }
        }
        for (Class<?> iface : type.getInterfaces()) {
            try {
                return iface.getMethod(name);
            } catch (NoSuchMethodException ignored) {
                // continue searching interfaces
            }
        }
        try {
            return type.getMethod(name);
        } catch (NoSuchMethodException ignored) {
            return null;
        }
    }

    private static Field findField(Class<?> type, String name) {
        Class<?> current = type;
        while (current != null && current != Object.class) {
            try {
                return current.getDeclaredField(name);
            } catch (NoSuchFieldException ignored) {
                current = current.getSuperclass();
            }
        }
        return null;
    }
}
