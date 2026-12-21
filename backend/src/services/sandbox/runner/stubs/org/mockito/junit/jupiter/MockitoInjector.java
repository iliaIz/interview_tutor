package org.mockito.junit.jupiter;

import org.mockito.ArgumentCaptor;
import org.mockito.Captor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Mockito;
import org.mockito.Spy;
import org.mockito.quality.Strictness;
import java.lang.annotation.Annotation;
import java.lang.reflect.Constructor;
import java.lang.reflect.Field;
import java.lang.reflect.Modifier;
import java.lang.reflect.ParameterizedType;
import java.lang.reflect.Type;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * Deterministic field initializer for @Mock, @Spy, @Captor and @InjectMocks
 * (constructor injection with deterministic resolved-constructor selection + field injection).
 */
final class MockitoInjector {

    private MockitoInjector() {
    }

    private static final class Dependency {
        final String name;
        final Object value;

        Dependency(String name, Object value) {
            this.name = name;
            this.value = value;
        }
    }

    static void inject(Object testInstance) {
        if (testInstance == null) return;
        List<Field> fields = collectFields(testInstance.getClass());
        List<Dependency> dependencies = new ArrayList<>();
        for (Field f : fields) {
            try {
                if (f.isAnnotationPresent(InjectMocks.class)) continue;
                Mock mockAnnotation = f.getAnnotation(Mock.class);
                boolean isMock = mockAnnotation != null || hasBeanMockAnnotation(f);
                if (isMock) {
                    Object mock;
                    if (mockAnnotation != null && mockAnnotation.strictness() != Mock.Strictness.WARN) {
                        mock = Mockito.mock(f.getType(), Mockito.withSettings()
                            .strictness(toQuality(mockAnnotation.strictness())));
                    } else {
                        mock = Mockito.mock(f.getType());
                    }
                    f.set(testInstance, mock);
                    dependencies.add(new Dependency(f.getName(), mock));
                } else if (f.isAnnotationPresent(Captor.class)) {
                    if (f.getType().equals(ArgumentCaptor.class)) {
                        f.set(testInstance, createCaptor(f));
                    }
                } else if (f.isAnnotationPresent(Spy.class)) {
                    Object val = f.get(testInstance);
                    if (val == null) {
                        val = Mockito.mock(f.getType());
                    } else {
                        val = Mockito.spy(val);
                    }
                    f.set(testInstance, val);
                    dependencies.add(new Dependency(f.getName(), val));
                }
            } catch (Exception ignored) {}
        }
        for (Field f : fields) {
            if (!f.isAnnotationPresent(InjectMocks.class)) continue;
            try {
                Object target = instantiate(f.getType(), dependencies);
                if (target == null) continue;
                injectFields(target, dependencies);
                f.set(testInstance, target);
            } catch (Exception ignored) {}
        }
    }

    private static List<Field> collectFields(Class<?> clazz) {
        List<Class<?>> hierarchy = new ArrayList<>();
        for (Class<?> c = clazz; c != null && c != Object.class; c = c.getSuperclass()) {
            hierarchy.add(c);
        }
        List<Field> fields = new ArrayList<>();
        for (int i = hierarchy.size() - 1; i >= 0; i--) {
            for (Field f : hierarchy.get(i).getDeclaredFields()) {
                if (Modifier.isStatic(f.getModifiers())) continue;
                f.setAccessible(true);
                fields.add(f);
            }
        }
        return fields;
    }

    private static boolean hasBeanMockAnnotation(Field f) {
        for (Annotation a : f.getAnnotations()) {
            String name = a.annotationType().getSimpleName();
            if (name.equals("MockitoBean") || name.equals("MockBean")) return true;
        }
        return false;
    }

    private static Strictness toQuality(Mock.Strictness strictness) {
        if (strictness == null) return Strictness.WARN;
        switch (strictness) {
            case STRICT_STUBS:
                return Strictness.STRICT_STUBS;
            case LENIENT:
                return Strictness.LENIENT;
            default:
                return Strictness.WARN;
        }
    }

    @SuppressWarnings("unchecked")
    private static ArgumentCaptor<?> createCaptor(Field f) {
        Class<Object> type = (Class<Object>) (Class<?>) captorType(f);
        return ArgumentCaptor.forClass(type);
    }

    private static Class<?> captorType(Field f) {
        Type generic = f.getGenericType();
        if (generic instanceof ParameterizedType) {
            Type[] typeArgs = ((ParameterizedType) generic).getActualTypeArguments();
            if (typeArgs.length == 1 && typeArgs[0] instanceof Class<?>) {
                return (Class<?>) typeArgs[0];
            }
        }
        return Object.class;
    }

    /** Deterministic selection: biggest fully resolvable constructor, then no-arg, then biggest with nulls. */
    static Object instantiate(Class<?> targetClass, List<Dependency> dependencies) {
        List<Constructor<?>> constructors = new ArrayList<>();
        for (Constructor<?> c : targetClass.getDeclaredConstructors()) {
            if (!c.isSynthetic()) constructors.add(c);
        }
        constructors.sort(Comparator
            .comparingInt((Constructor<?> c) -> c.getParameterCount()).reversed()
            .thenComparing(MockitoInjector::signature));
        for (Constructor<?> candidate : constructors) {
            Object[] args = resolveArgs(candidate.getParameterTypes(), dependencies, false);
            if (args != null) return instantiate(candidate, args);
        }
        for (Constructor<?> candidate : constructors) {
            if (candidate.getParameterCount() == 0) return instantiate(candidate, new Object[0]);
        }
        if (!constructors.isEmpty()) {
            Constructor<?> biggest = constructors.get(0);
            Object[] args = resolveArgs(biggest.getParameterTypes(), dependencies, true);
            return instantiate(biggest, args != null ? args : new Object[biggest.getParameterCount()]);
        }
        return null;
    }

    private static String signature(Constructor<?> c) {
        StringBuilder sb = new StringBuilder();
        for (Class<?> p : c.getParameterTypes()) sb.append(p.getName()).append(',');
        return sb.toString();
    }

    private static Object[] resolveArgs(Class<?>[] paramTypes, List<Dependency> dependencies, boolean allowMissing) {
        Object[] args = new Object[paramTypes.length];
        boolean[] used = new boolean[dependencies.size()];
        for (int i = 0; i < paramTypes.length; i++) {
            Class<?> param = paramTypes[i];
            int exact = -1;
            int assignable = -1;
            for (int d = 0; d < dependencies.size(); d++) {
                if (used[d]) continue;
                Object dep = dependencies.get(d).value;
                if (dep == null) continue;
                if (dep.getClass().equals(param)) {
                    exact = d;
                    break;
                }
                if (assignable < 0 && param.isAssignableFrom(dep.getClass())) assignable = d;
            }
            int pick = exact >= 0 ? exact : assignable;
            if (pick >= 0) {
                used[pick] = true;
                args[i] = dependencies.get(pick).value;
            } else if (allowMissing) {
                args[i] = null;
            } else {
                return null;
            }
        }
        return args;
    }

    private static Object instantiate(Constructor<?> ctor, Object[] args) {
        try {
            ctor.setAccessible(true);
            return ctor.newInstance(args);
        } catch (Exception e) {
            return null;
        }
    }

    static void injectFields(Object target, List<Dependency> dependencies) {
        for (Field f : collectFields(target.getClass())) {
            if (Modifier.isFinal(f.getModifiers())) continue;
            Class<?> fieldType = f.getType();
            Object sameName = null;
            Object assignable = null;
            for (Dependency dep : dependencies) {
                if (dep.value == null || !fieldType.isAssignableFrom(dep.value.getClass())) continue;
                if (sameName == null && f.getName().equals(dep.name)) sameName = dep.value;
                if (assignable == null) assignable = dep.value;
            }
            Object pick = sameName != null ? sameName : assignable;
            if (pick == null) continue;
            try {
                f.set(target, pick);
            } catch (Exception ignored) {}
        }
    }
}
