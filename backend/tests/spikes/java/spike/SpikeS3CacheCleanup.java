package spike;

/**
 * Drops static soft-reference caches in Spring/Beans that key on child fixture classes, so a
 * closed S3 child loader stays releasable. Reflection-only: S1/S2 classpaths lack Spring.
 */
final class SpikeS3CacheCleanup {

    private SpikeS3CacheCleanup() {
    }

    static void clear(ClassLoader loader) {
        try {
            invokeClearClassLoader("org.springframework.beans.CachedIntrospectionResults", loader);
            invokeClear("org.springframework.core.ResolvableType");
            invokeClear("org.springframework.core.annotation.AnnotationUtils");
            invokeClear("org.springframework.util.ReflectionUtils");
            java.beans.Introspector.flushCaches();
        } catch (ReflectiveOperationException e) {
            throw new IllegalStateException("S3 framework cache cleanup failure: " + e, e);
        }
    }

    private static void invokeClearClassLoader(String className, ClassLoader loader)
            throws ReflectiveOperationException {
        Class<?> type = Class.forName(className, false, SpikeS3Support.class.getClassLoader());
        type.getMethod("clearClassLoader", ClassLoader.class).invoke(null, loader);
    }

    private static void invokeClear(String className) throws ReflectiveOperationException {
        Class<?> type = Class.forName(className, false, SpikeS3Support.class.getClassLoader());
        type.getMethod("clearCache").invoke(null);
    }
}
