package spike;

import java.lang.instrument.Instrumentation;
import java.lang.reflect.InvocationHandler;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.lang.reflect.Proxy;
import java.util.function.IntConsumer;

/**
 * Dynamic proxy around the statically attached -javaagent Instrumentation. It counts every
 * retransformClasses(Class[]) call (one call regardless of array length) so the harness can
 * enforce the S2b per-submission retransform budget without touching Mockito internals.
 */
final class SpikeInstrumentationProxy {

    private SpikeInstrumentationProxy() {
    }

    static Instrumentation wrap(Instrumentation delegate, ClassLoader loader, IntConsumer onRetransform) {
        return (Instrumentation) Proxy.newProxyInstance(loader, new Class<?>[] {Instrumentation.class},
            new Handler(delegate, onRetransform));
    }

    private static final class Handler implements InvocationHandler {
        private final Instrumentation delegate;
        private final IntConsumer onRetransform;

        private Handler(Instrumentation delegate, IntConsumer onRetransform) {
            this.delegate = delegate;
            this.onRetransform = onRetransform;
        }

        @Override
        public Object invoke(Object proxy, Method method, Object[] args) throws Throwable {
            if (method.getDeclaringClass() == Object.class) {
                return switch (method.getName()) {
                    case "toString" -> "SpikeInstrumentationProxy";
                    case "hashCode" -> System.identityHashCode(proxy);
                    case "equals" -> proxy == (args == null ? null : args[0]);
                    default -> null;
                };
            }
            if ("retransformClasses".equals(method.getName()) && args != null && args.length == 1
                && args[0] instanceof Class<?>[] classes) {
                onRetransform.accept(classes.length);
            }
            try {
                return method.invoke(delegate, args);
            } catch (InvocationTargetException e) {
                throw e.getCause();
            }
        }
    }
}
