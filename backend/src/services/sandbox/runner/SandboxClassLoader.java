package com.assessment.sandbox;

import javax.tools.FileObject;
import javax.tools.ForwardingJavaFileManager;
import javax.tools.JavaFileObject;
import javax.tools.SimpleJavaFileObject;
import javax.tools.StandardJavaFileManager;
import java.io.ByteArrayOutputStream;
import java.io.OutputStream;
import java.net.URI;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

/**
 * In-memory JavaFileObject, JavaFileManager, and isolated ClassLoader primitives
 * for the Resident Java 21 Sandbox Runner.
 */
final class SandboxClassLoader {

    private SandboxClassLoader() {}

    static final class SourceJavaFileObject extends SimpleJavaFileObject {
        private final String className;
        private final String code;

        SourceJavaFileObject(String className, String code) {
            super(URI.create("string:///" + className.replace('.', '/') + Kind.SOURCE.extension), Kind.SOURCE);
            this.className = className;
            this.code = code;
        }

        String getClassName() {
            return className;
        }

        @Override
        public CharSequence getCharContent(boolean ignoreEncodingErrors) {
            return code;
        }
    }

    static final class BytecodeJavaFileObject extends SimpleJavaFileObject {
        private final ByteArrayOutputStream outputStream = new ByteArrayOutputStream();

        BytecodeJavaFileObject(String name) {
            super(URI.create("mem:///" + name.replace('.', '/') + Kind.CLASS.extension), Kind.CLASS);
        }

        @Override
        public OutputStream openOutputStream() {
            return outputStream;
        }

        byte[] getByteCode() {
            return outputStream.toByteArray();
        }
    }

    static final class MemoryFileManager extends ForwardingJavaFileManager<StandardJavaFileManager> {
        private final Map<String, BytecodeJavaFileObject> byteCodeMap = new ConcurrentHashMap<>();

        MemoryFileManager(StandardJavaFileManager fileManager) {
            super(fileManager);
        }

        @Override
        public JavaFileObject getJavaFileForOutput(
            Location location,
            String className,
            JavaFileObject.Kind kind,
            FileObject sibling
        ) {
            BytecodeJavaFileObject byteCode = new BytecodeJavaFileObject(className);
            byteCodeMap.put(className, byteCode);
            return byteCode;
        }

        Map<String, byte[]> getAllByteCodes() {
            Map<String, byte[]> result = new HashMap<>();
            for (Map.Entry<String, BytecodeJavaFileObject> entry : byteCodeMap.entrySet()) {
                result.put(entry.getKey(), entry.getValue().getByteCode());
            }
            return result;
        }
    }

    static final class MemoryClassLoader extends ClassLoader {
        private final Map<String, byte[]> byteCodes;

        MemoryClassLoader(Map<String, byte[]> byteCodes) {
            super("sandbox-" + UUID.randomUUID(), CompilerService.class.getClassLoader());
            this.byteCodes = byteCodes;
        }

        Map<String, byte[]> getByteCodes() {
            return byteCodes;
        }

        @Override
        protected Class<?> findClass(String name) throws ClassNotFoundException {
            byte[] bytes = byteCodes.get(name);
            if (bytes == null) {
                for (Map.Entry<String, byte[]> entry : byteCodes.entrySet()) {
                    if (entry.getKey().endsWith("." + name) || entry.getKey().equals(name)) {
                        bytes = entry.getValue();
                        break;
                    }
                }
            }
            if (bytes != null) {
                return defineClass(name, bytes, 0, bytes.length);
            }
            return super.findClass(name);
        }
    }
}
