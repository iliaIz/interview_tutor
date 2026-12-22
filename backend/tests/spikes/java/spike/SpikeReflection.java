package spike;

import java.io.IOException;
import java.lang.instrument.Instrumentation;
import java.lang.management.ManagementFactory;
import java.lang.reflect.Field;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;

/** Package-private reflection helpers for the Mockito 5.25.0 S2a/S2b spike controls. */
final class SpikeReflection {

    private SpikeReflection() {
    }

    static List<String> javaAgentArgs() {
        List<String> out = new ArrayList<>();
        for (String arg : ManagementFactory.getRuntimeMXBean().getInputArguments()) {
            if (arg.startsWith("-javaagent:")) {
                out.add(arg);
            }
        }
        return out;
    }

    static Object premainInstrumentation(ClassLoader loader) throws Throwable {
        Class<?> type = Class.forName("org.mockito.internal.PremainAttach", false, loader);
        return staticFieldValue(type, "instrumentation");
    }

    static Object premainAccessInstrumentation(ClassLoader loader) throws Throwable {
        Class<?> type = Class.forName("org.mockito.internal.PremainAttachAccess", false, loader);
        return staticFieldValue(type, "inst");
    }

    static Object installerInstrumentation(ClassLoader loader) throws Throwable {
        Class<?> type = Class.forName("net.bytebuddy.agent.Installer", false, loader);
        return staticFieldValue(type, "instrumentation");
    }

    static List<String> listMockitobootJars() {
        List<String> out = new ArrayList<>();
        try (Stream<Path> stream = Files.list(Path.of("/tmp"))) {
            stream.filter(Files::isRegularFile).forEach(p -> {
                String name = p.getFileName().toString();
                if (name.startsWith("mockitoboot") && name.endsWith(".jar")) {
                    out.add(name);
                }
            });
        } catch (IOException e) {
            out.add("<unable to list /tmp: " + e.getMessage() + ">");
        }
        return out;
    }

    static boolean loadedClassName(Instrumentation instrumentation, String className) {
        for (Class<?> loaded : instrumentation.getAllLoadedClasses()) {
            if (className.equals(loaded.getName())) {
                return true;
            }
        }
        return false;
    }

    static Object staticFieldValue(Class<?> type, String name) throws Throwable {
        Field field = findField(type, name);
        field.setAccessible(true);
        return field.get(null);
    }

    static Object fieldValue(Object target, String name) throws Throwable {
        Field field = findField(target.getClass(), name);
        field.setAccessible(true);
        return field.get(target);
    }

    private static Field findField(Class<?> type, String name) throws NoSuchFieldException {
        for (Class<?> current = type; current != null; current = current.getSuperclass()) {
            try {
                return current.getDeclaredField(name);
            } catch (NoSuchFieldException ignored) {
                // keep walking the hierarchy
            }
        }
        throw new NoSuchFieldException(type.getName() + "." + name);
    }

    static Object invokeStatic(Class<?> type, String name, Object... args) throws Throwable {
        Method method = findMethod(type, name, args.length);
        method.setAccessible(true);
        try {
            return method.invoke(null, args);
        } catch (InvocationTargetException e) {
            throw e.getCause();
        }
    }

    static Object invoke(Object target, String name, Object... args) throws Throwable {
        Method method = findMethod(target.getClass(), name, args.length);
        method.setAccessible(true);
        try {
            return method.invoke(target, args);
        } catch (InvocationTargetException e) {
            throw e.getCause();
        }
    }

    private static Method findMethod(Class<?> type, String name, int argCount) throws NoSuchMethodException {
        for (Method method : type.getMethods()) {
            if (method.getName().equals(name) && method.getParameterCount() == argCount) {
                return method;
            }
        }
        for (Method method : type.getDeclaredMethods()) {
            if (method.getName().equals(name) && method.getParameterCount() == argCount) {
                return method;
            }
        }
        throw new NoSuchMethodException(type.getName() + "." + name + "/" + argCount);
    }
}
