package com.assessment.sandbox.realclasspath.s3;

import java.io.IOException;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.file.Path;

/**
 * Disposable child class loader for one S3 submission variant.
 * Parent is the resident S3 framework loader (43 pinned jars + S3 bridge), never the stub bin loader.
 */
final class S3ClassLoader extends URLClassLoader {

    static {
        registerAsParallelCapable();
    }

    private S3ClassLoader(URL classesDirUrl, ClassLoader parent) {
        super(new URL[]{classesDirUrl}, parent);
    }

    static S3ClassLoader create(Path classesDir, ClassLoader parent) throws IOException {
        return new S3ClassLoader(classesDir.toUri().toURL(), parent);
    }

    @Override
    public void close() throws IOException {
        super.close();
    }
}
