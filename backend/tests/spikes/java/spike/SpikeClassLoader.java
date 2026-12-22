package spike;

import java.net.URL;
import java.net.URLClassLoader;

/**
 * Disposable child ClassLoader: parent is the resident pre-warmed framework loader,
 * so only SUT/test/fixture classes are loaded and discarded per submission variant.
 */
final class SpikeClassLoader extends URLClassLoader {

    SpikeClassLoader(URL classesDir, ClassLoader parent) {
        super(new URL[]{classesDir}, parent);
    }
}
