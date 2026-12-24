package com.assessment.sandbox.realclasspath.s1;

import java.lang.reflect.Field;
import java.lang.reflect.Method;

/** S1-specific AssertJ soft-proxy cache cleanup (byte-buddy TypeCache). */
final class S1AssertjCleanup {
    private S1AssertjCleanup() {}

    static String clearAssertjCache(ClassLoader frameworkLoader) {
        try {
            Class<?> softProxies = Class.forName("org.assertj.core.api.SoftProxies", false, frameworkLoader);
            Field cacheField = softProxies.getDeclaredField("CACHE");
            cacheField.setAccessible(true);
            Object cache = cacheField.get(null);
            if (cache != null) {
                Class<?> typeCache = Class.forName("net.bytebuddy.TypeCache", false, frameworkLoader);
                Method clear = typeCache.getMethod("clear");
                clear.invoke(cache);
            }
            return null;
        } catch (Throwable t) {
            String msg = t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName();
            Throwable cause = t.getCause();
            if (cause != null && cause.getMessage() != null) msg = cause.getMessage();
            return "assertj-cleanup: " + com.assessment.sandbox.realclasspath.common.BridgeJUnitRunner.sanitize(msg);
        }
    }
}
