package spike;

import java.lang.reflect.Field;
import java.util.List;
import java.util.Map;

/** Reflection-only Mockito 5.25.0 cleanup and post-cleanup state verification. */
final class SpikeMockitoCleanup {

    private static final String DISABLED_HANDLER = "org.mockito.internal.framework.DisabledMockHandler";

    private SpikeMockitoCleanup() {
    }

    static void frameworkCleanup(Class<?> mockitoClass, List<String> failures) {
        try {
            Object framework = SpikeReflection.invokeStatic(mockitoClass, "framework");
            SpikeReflection.invoke(framework, "clearInlineMocks");
        } catch (Throwable t) {
            failures.add("Mockito.framework().clearInlineMocks(): " + t);
        }
        try {
            SpikeReflection.invokeStatic(mockitoClass, "clearAllCaches");
        } catch (Throwable t) {
            failures.add("Mockito.clearAllCaches(): " + t);
        }
        try {
            SpikeReflection.invokeStatic(mockitoClass, "validateMockitoUsage");
        } catch (Throwable t) {
            failures.add("Mockito.validateMockitoUsage(): " + t);
        }
    }

    static boolean resetProgressAndRemove(Class<?> progressClass, List<String> failures) {
        boolean ok = true;
        try {
            Object progress = SpikeReflection.invokeStatic(progressClass, "mockingProgress");
            SpikeReflection.invoke(progress, "reset");
            SpikeReflection.invoke(progress, "resetOngoingStubbing");
            SpikeReflection.invoke(progress, "clearListeners");
        } catch (Throwable t) {
            failures.add("ThreadSafeMockingProgress reset: " + t);
            ok = false;
        }
        try {
            Field provider = progressClass.getDeclaredField("MOCKING_PROGRESS_PROVIDER");
            provider.setAccessible(true);
            Object threadLocal = provider.get(null);
            if (threadLocal instanceof ThreadLocal<?> tl) {
                tl.remove();
            } else {
                failures.add("MOCKING_PROGRESS_PROVIDER is not a ThreadLocal");
                ok = false;
            }
        } catch (Throwable t) {
            failures.add("MOCKING_PROGRESS_PROVIDER ThreadLocal remove: " + t);
            ok = false;
        }
        return ok;
    }

    /** Returns {inlineStateCleared, threadLocalsClean} for the active inline delegate. */
    static boolean[] inlineDelegate(Object mockMaker, List<String> failures) {
        boolean inlineOk = true;
        boolean threadsOk = true;
        try {
            Object delegate = SpikeReflection.fieldValue(mockMaker, "inlineDelegateByteBuddyMockMaker");
            for (String name : List.of("currentMocking", "currentSpied")) {
                try {
                    Object threadLocal = SpikeReflection.fieldValue(delegate, name);
                    if (threadLocal instanceof ThreadLocal<?> tl) {
                        tl.remove();
                    } else {
                        failures.add(name + " is not a ThreadLocal");
                        threadsOk = false;
                    }
                } catch (Throwable t) {
                    failures.add("inline " + name + " remove: " + t);
                    threadsOk = false;
                }
            }
            for (String name : List.of("mockedConstruction", "mockedStatics", "mockedSingletons")) {
                try {
                    Object detached = SpikeReflection.fieldValue(delegate, name);
                    SpikeReflection.invoke(detached, "clearAll");
                    Object backing = SpikeReflection.invoke(detached, "getBackingMap");
                    Object target = SpikeReflection.fieldValue(backing, "target");
                    if (target instanceof Map<?, ?> map && !map.isEmpty()) {
                        inlineOk = false;
                        failures.add(name + " backing map not empty (" + map.size() + ")");
                    }
                } catch (Throwable t) {
                    failures.add("inline " + name + " cleanup: " + t);
                    inlineOk = false;
                    threadsOk = false;
                }
            }
            try {
                Object mocks = SpikeReflection.fieldValue(delegate, "mocks");
                Object target = SpikeReflection.fieldValue(mocks, "target");
                if (target instanceof Map<?, ?> map) {
                    for (Object value : map.values()) {
                        if (value == null) {
                            continue;
                        }
                        Object handler = SpikeReflection.invoke(value, "getMockHandler");
                        String handlerName = handler == null ? "null" : handler.getClass().getName();
                        if (!DISABLED_HANDLER.equals(handlerName)) {
                            inlineOk = false;
                            failures.add("active inline mock handler remains: " + handlerName);
                            break;
                        }
                    }
                } else {
                    inlineOk = false;
                    failures.add("inline mocks target map missing");
                }
            } catch (Throwable t) {
                failures.add("inline mocks inspection: " + t);
                inlineOk = false;
            }
            try {
                Object generator = SpikeReflection.fieldValue(delegate, "bytecodeGenerator");
                Object mocked = SpikeReflection.fieldValue(generator, "mocked");
                Object size = SpikeReflection.invoke(mocked, "approximateSize");
                if (!(size instanceof Number n) || n.intValue() != 0) {
                    inlineOk = false;
                    failures.add("bytecodeGenerator.mocked still has " + size + " entries");
                }
            } catch (Throwable t) {
                failures.add("bytecodeGenerator cleanup inspection: " + t);
                inlineOk = false;
            }
        } catch (Throwable t) {
            failures.add("inline delegate lookup: " + t);
            inlineOk = false;
            threadsOk = false;
        }
        return new boolean[] {inlineOk, threadsOk};
    }
}
