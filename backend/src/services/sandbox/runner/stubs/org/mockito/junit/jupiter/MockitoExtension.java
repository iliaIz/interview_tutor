package org.mockito.junit.jupiter;

import org.junit.jupiter.api.extension.*;
import org.mockito.Mockito;

public class MockitoExtension implements Extension, BeforeEachCallback, AfterEachCallback {

    @Override
    public void beforeEach(ExtensionContext context) throws Exception {
        initMocks(context.getRequiredTestInstance());
    }

    @Override
    public void afterEach(ExtensionContext context) throws Exception {
        Mockito.validateMockitoUsage();
        Mockito.reset();
    }

    public static void initMocks(Object testInstance) {
        if (testInstance == null) return;
        MockitoSettings settings = findSettings(testInstance.getClass());
        if (settings != null) {
            Mockito.beginSession(settings.strictness());
        } else {
            Mockito.ensureSession();
        }
        MockitoInjector.inject(testInstance);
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
