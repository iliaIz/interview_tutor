package org.mockito.junit.jupiter;

import org.junit.jupiter.api.extension.*;
import org.mockito.*;
import org.mockito.quality.Strictness;
import java.lang.reflect.Field;

public class MockitoExtension implements Extension, BeforeEachCallback, AfterEachCallback {

    @Override
    public void beforeEach(ExtensionContext context) throws Exception {
        Object testInstance = context.getRequiredTestInstance();
        initMocks(testInstance);
    }

    @Override
    public void afterEach(ExtensionContext context) throws Exception {
        Mockito.reset();
    }

    public static void initMocks(Object testInstance) {
        if (testInstance == null) return;
        Class<?> clazz = testInstance.getClass();
        MockitoSettings settings = findSettings(clazz);
        if (settings != null) {
            Mockito.beginSession(settings.strictness());
        } else {
            Mockito.ensureSession();
        }
        while (clazz != null && clazz != Object.class) {
            for (Field f : clazz.getDeclaredFields()) {
                f.setAccessible(true);
                try {
                    Mock mockAnnotation = f.getAnnotation(Mock.class);
                    boolean isMock = mockAnnotation != null;
                    if (!isMock) {
                        for (java.lang.annotation.Annotation a : f.getAnnotations()) {
                            String aName = a.annotationType().getSimpleName();
                            if (aName.equals("MockitoBean") || aName.equals("MockBean")) {
                                isMock = true;
                                break;
                            }
                        }
                    }
                    if (isMock) {
                        Object mock;
                        if (mockAnnotation != null && mockAnnotation.strictness() != Mock.Strictness.WARN) {
                            mock = Mockito.mock(f.getType(), Mockito.withSettings()
                                .strictness(toQuality(mockAnnotation.strictness())));
                        } else {
                            mock = Mockito.mock(f.getType());
                        }
                        f.set(testInstance, mock);
                    } else if (f.isAnnotationPresent(Captor.class)) {
                        if (f.getType().equals(ArgumentCaptor.class)) {
                            ArgumentCaptor<?> captor = ArgumentCaptor.forClass(Object.class);
                            f.set(testInstance, captor);
                        }
                    } else if (f.isAnnotationPresent(Spy.class)) {
                        Object val = f.get(testInstance);
                        if (val == null) {
                            val = Mockito.mock(f.getType());
                            f.set(testInstance, val);
                        } else {
                            f.set(testInstance, Mockito.spy(val));
                        }
                    }
                } catch (Exception ignored) {}
            }
            clazz = clazz.getSuperclass();
        }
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

    private static MockitoSettings findSettings(Class<?> clazz) {
        Class<?> current = clazz;
        while (current != null && current != Object.class) {
            MockitoSettings settings = current.getAnnotation(MockitoSettings.class);
            if (settings != null) return settings;
            current = current.getSuperclass();
        }
        Class<?> enclosing = clazz != null ? clazz.getEnclosingClass() : null;
        while (enclosing != null && enclosing != Object.class) {
            MockitoSettings settings = enclosing.getAnnotation(MockitoSettings.class);
            if (settings != null) return settings;
            Class<?> superEnclosing = enclosing.getSuperclass();
            while (superEnclosing != null && superEnclosing != Object.class) {
                MockitoSettings superSettings = superEnclosing.getAnnotation(MockitoSettings.class);
                if (superSettings != null) return superSettings;
                superEnclosing = superEnclosing.getSuperclass();
            }
            enclosing = enclosing.getEnclosingClass();
        }
        return null;
    }
}
