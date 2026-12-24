package com.assessment.sandbox.realclasspath.s1;

import java.io.IOException;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.file.Path;

/**
 * Disposable child class loader for one S1 submission variant.
 * Parent is the resident S1 framework loader (pinned jars + bridge), never the stub bin loader.
 */
final class S1ClassLoader extends URLClassLoader {

    static {
        registerAsParallelCapable();
    }

    private S1ClassLoader(URL classesDirUrl, ClassLoader parent) {
        super(new URL[]{classesDirUrl}, parent);
    }

    static S1ClassLoader create(Path classesDir, ClassLoader parent) throws IOException {
        URL url = classesDir.toUri().toURL();
        return new S1ClassLoader(url, parent);
    }

    @Override
    public void close() throws IOException {
        super.close();
    }
}
