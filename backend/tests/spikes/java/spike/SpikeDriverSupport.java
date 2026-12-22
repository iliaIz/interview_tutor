package spike;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.lang.ref.WeakReference;
import java.lang.reflect.Field;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.stream.Stream;

/** Compilation, child-classloader execution and mutation helpers for SpikeDriver. */
final class SpikeDriverSupport {

    static final String[][] MUTANTS = {
        {"if (item.quantity() <= 0) {\n            return 0L;", "if (item.quantity() <= 0) {\n            return 1L;"},
        {"if (item.quantity() >= 10) {", "if (item.quantity() >= 11) {"},
        {"gross = gross - (gross / 10);", "gross = gross - (gross / 20);"},
        {"long gross = item.quantity() * item.unitPriceCents();",
            "long gross = item.quantity() * item.unitPriceCents() + 1L;"},
        {"if (item != null && item.sku() != null && !item.sku().isEmpty()) {", "if (item != null) {"}
    };

    private final SpikeJUnitRunner runner;
    private final List<WeakReference<ClassLoader>> classloaderRefs = new ArrayList<>();
    private int classloadersCreated;

    SpikeDriverSupport(SpikeJUnitRunner runner) {
        this.runner = runner;
    }

    static final class ExecResult {
        SpikeJUnitRunner.RunResult junit;
        double durationMs;
        boolean semanticCleanupObserved;
        boolean semanticEventsComplete;
        List<String> semanticEvents = new ArrayList<>();
        List<String> semanticClosed = new ArrayList<>();
    }

    static final class FixtureSources {
        final String model;
        final String sut;
        final String test;
        final String semantic;

        FixtureSources(String model, String sut, String test, String semantic) {
            this.model = model;
            this.sut = sut;
            this.test = test;
            this.semantic = semantic;
        }
    }

    static FixtureSources loadFixtures(Path fixtureRoot, SpikeBundle bundle) throws IOException {
        return new FixtureSources(
            readSource(fixtureRoot.resolve("spike/SpikeFixtureModel.java")),
            readSource(fixtureRoot.resolve("spike/SpikeFixtureSut.java")),
            readSource(fixtureRoot.resolve(bundle.testFixtureRelPath)),
            readSource(fixtureRoot.resolve(bundle.semanticFixtureRelPath)));
    }

    static Path compileFixture(Path baseDir, String model, String sut, String test, String classpath)
        throws IOException {
        Path src = baseDir.resolve("src/spike");
        Files.createDirectories(src);
        Path modelFile = src.resolve("SpikeFixtureModel.java");
        Path sutFile = src.resolve("SpikeFixtureSut.java");
        Path testFile = src.resolve("SpikeFixtureTest.java");
        Files.writeString(modelFile, model, StandardCharsets.UTF_8);
        Files.writeString(sutFile, sut, StandardCharsets.UTF_8);
        Files.writeString(testFile, test, StandardCharsets.UTF_8);
        Path classes = baseDir.resolve("classes");
        SpikeCompiler.compile(List.of(modelFile, sutFile, testFile), classes, classpath);
        return classes;
    }

    static Path compileSingle(Path baseDir, String relPath, String source, String classpath) throws IOException {
        Path file = baseDir.resolve("src").resolve(relPath);
        Files.createDirectories(file.getParent());
        Files.writeString(file, source, StandardCharsets.UTF_8);
        Path classes = baseDir.resolve("classes");
        SpikeCompiler.compile(List.of(file), classes, classpath);
        return classes;
    }

    ExecResult executeInChild(Path classesDir, String className, boolean semantic, SpikeBundle bundle,
                              SpikeMockitoSupport mockito, String phase) throws Exception {
        long start = System.nanoTime();
        ExecResult out = new ExecResult();
        ClassLoader original = Thread.currentThread().getContextClassLoader();
        SpikeClassLoader loader = new SpikeClassLoader(classesDir.toUri().toURL(), SpikeDriver.class.getClassLoader());
        classloaderRefs.add(new WeakReference<>(loader));
        classloadersCreated++;
        mockito.beforeVariant(phase);
        try {
            Thread.currentThread().setContextClassLoader(loader);
            Class<?> testClass = Class.forName(className, true, loader);
            out.junit = runner.run(testClass);
            if (semantic) {
                Class<?> semClass = Class.forName(bundle.semanticClassName, false, loader);
                out.semanticEvents = readStaticList(semClass, "EVENTS");
                out.semanticClosed = readStaticList(semClass, "CLOSED");
                out.semanticCleanupObserved = out.semanticClosed.containsAll(bundle.expectedClosed);
                out.semanticEventsComplete = out.semanticEvents.containsAll(bundle.expectedEvents);
            }
        } finally {
            Thread.currentThread().setContextClassLoader(original);
            boolean restored = Thread.currentThread().getContextClassLoader() == original;
            mockito.recordTcclRestored(restored);
            try {
                mockito.afterVariant();
            } finally {
                try {
                    loader.close();
                } catch (IOException e) {
                    throw new UncheckedIOException(e);
                }
            }
        }
        out.durationMs = (System.nanoTime() - start) / 1_000_000.0;
        return out;
    }

    @SuppressWarnings("unchecked")
    private static List<String> readStaticList(Class<?> clazz, String fieldName) throws Exception {
        Field field = clazz.getField(fieldName);
        List<String> values = (List<String>) field.get(null);
        return new ArrayList<>(values);
    }

    int countReachableLoaders() throws InterruptedException {
        int reachable = 0;
        for (int attempt = 0; attempt < 8; attempt++) {
            System.gc();
            Thread.sleep(40);
            reachable = 0;
            for (WeakReference<ClassLoader> ref : classloaderRefs) {
                if (ref.get() != null) {
                    reachable++;
                }
            }
            if (reachable == 0) {
                break;
            }
        }
        return reachable;
    }

    int classloadersCreated() {
        return classloadersCreated;
    }

    static String applyMutation(String source, String[] mutation) {
        int first = source.indexOf(mutation[0]);
        if (first < 0 || source.indexOf(mutation[0], first + 1) >= 0) {
            throw new IllegalStateException("Mutation anchor not found or not unique: " + mutation[0]);
        }
        return source.substring(0, first) + mutation[1] + source.substring(first + mutation[0].length());
    }

    static String readSource(Path path) throws IOException {
        return Files.readString(path, StandardCharsets.UTF_8).replace("\r\n", "\n");
    }

    static void deleteRecursively(Path root) throws IOException {
        if (!Files.exists(root)) {
            return;
        }
        try (Stream<Path> stream = Files.walk(root)) {
            for (Path p : stream.sorted(Comparator.reverseOrder()).toList()) {
                Files.deleteIfExists(p);
            }
        }
    }
}
