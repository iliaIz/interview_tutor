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

    private final long timeoutMs;
    private final List<WeakReference<ClassLoader>> classloaderRefs = new ArrayList<>();
    private int classloadersCreated;

    SpikeDriverSupport(long timeoutMs) {
        this.timeoutMs = timeoutMs;
    }

    static final class S3Counters {
        int mappersCreated;
        int mappersReleased;
        int validatorsCreated;
        int validatorsClosed;
        int interpolatorInstances;
        boolean interpolatorConfigured;
    }

    static final class ExecResult {
        SpikeJUnitRunner.RunResult junit;
        double durationMs;
        boolean semanticCleanupObserved;
        boolean semanticEventsComplete;
        List<String> semanticEvents = new ArrayList<>();
        List<String> semanticClosed = new ArrayList<>();
        S3Counters s3Counters;
    }

    static final class SemanticSource {
        final SpikeBundle.SemanticFixture spec;
        final String source;

        SemanticSource(SpikeBundle.SemanticFixture spec, String source) {
            this.spec = spec;
            this.source = source;
        }
    }

    static final class FixtureSources {
        final String model;
        final String sut;
        final String test;
        final List<SemanticSource> semantics;

        FixtureSources(String model, String sut, String test, List<SemanticSource> semantics) {
            this.model = model;
            this.sut = sut;
            this.test = test;
            this.semantics = semantics;
        }
    }

    static FixtureSources loadFixtures(Path fixtureRoot, SpikeBundle bundle) throws IOException {
        List<SemanticSource> semantics = new ArrayList<>();
        for (SpikeBundle.SemanticFixture spec : bundle.semanticFixtures) {
            semantics.add(new SemanticSource(spec, readSource(fixtureRoot.resolve(spec.relPath()))));
        }
        return new FixtureSources(
            readSource(fixtureRoot.resolve("spike/SpikeFixtureModel.java")),
            readSource(fixtureRoot.resolve("spike/SpikeFixtureSut.java")),
            readSource(fixtureRoot.resolve(bundle.testFixtureRelPath)),
            semantics);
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

    /**
     * Compiles every semantic fixture of the bundle in one javac call and copies the offline
     * classpath schemas (fixtures/spike/s3/schema) into the child classes directory.
     */
    static Path compileSemanticFixtures(Path baseDir, List<SemanticSource> semantics, String classpath,
                                        Path fixtureRoot) throws IOException {
        List<Path> files = new ArrayList<>();
        for (SemanticSource sem : semantics) {
            Path file = baseDir.resolve("src").resolve(sem.spec.relPath());
            Files.createDirectories(file.getParent());
            Files.writeString(file, sem.source, StandardCharsets.UTF_8);
            files.add(file);
        }
        Path classes = baseDir.resolve("classes");
        SpikeCompiler.compile(files, classes, classpath);
        Path schemaSource = fixtureRoot.resolve("spike/s3/schema");
        if (Files.isDirectory(schemaSource)) {
            Path schemaTarget = classes.resolve("spike/s3/schema");
            Files.createDirectories(schemaTarget);
            try (Stream<Path> stream = Files.list(schemaSource)) {
                for (Path file : stream.sorted().toList()) {
                    if (Files.isRegularFile(file)) {
                        Files.copy(file, schemaTarget.resolve(file.getFileName()));
                    }
                }
            }
        }
        return classes;
    }

    ExecResult executeInChild(Path classesDir, String className, SpikeBundle.SemanticFixture spec,
                              SpikeBundle bundle, SpikeMockitoSupport mockito, String phase) throws Exception {
        SpikeJUnitRunner runner = new SpikeJUnitRunner(timeoutMs);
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
            if (spec != null) {
                Class<?> semClass = Class.forName(spec.className(), false, loader);
                out.semanticEvents = readStaticList(semClass, "EVENTS");
                out.semanticClosed = readStaticList(semClass, "CLOSED");
                out.semanticCleanupObserved = out.semanticClosed.containsAll(spec.expectedClosed());
                out.semanticEventsComplete = out.semanticEvents.containsAll(spec.expectedEvents());
            } else if (bundle.isS3()) {
                out.s3Counters = readS3Counters(testClass);
            }
        } finally {
            Thread.currentThread().setContextClassLoader(original);
            boolean restored = Thread.currentThread().getContextClassLoader() == original;
            mockito.recordTcclRestored(restored);
            try {
                mockito.afterVariant();
            } finally {
                try {
                    runner.close();
                } finally {
                    try {
                        if (bundle.isS3()) {
                            SpikeS3CacheCleanup.clear(loader);
                        }
                    } finally {
                        try {
                            loader.close();
                        } catch (IOException e) {
                            throw new UncheckedIOException(e);
                        }
                    }
                }
            }
        }
        out.durationMs = (System.nanoTime() - start) / 1_000_000.0;
        return out;
    }

    private static S3Counters readS3Counters(Class<?> fixtureClass) throws Exception {
        S3Counters counters = new S3Counters();
        counters.mappersCreated = readStaticInt(fixtureClass, "MAPPERS_CREATED");
        counters.mappersReleased = readStaticInt(fixtureClass, "MAPPERS_RELEASED");
        counters.validatorsCreated = readStaticInt(fixtureClass, "VALIDATORS_CREATED");
        counters.validatorsClosed = readStaticInt(fixtureClass, "VALIDATORS_CLOSED");
        counters.interpolatorInstances = readStaticInt(fixtureClass, "INTERPOLATOR_INSTANCES");
        counters.interpolatorConfigured = readStaticBoolean(fixtureClass, "INTERPOLATOR_CONFIGURED");
        return counters;
    }

    private static int readStaticInt(Class<?> clazz, String fieldName) throws Exception {
        Field field = clazz.getField(fieldName);
        if (field.getType() != int.class) {
            throw new IllegalStateException("S3 fixture counter " + fieldName + " is not int");
        }
        return field.getInt(null);
    }

    private static boolean readStaticBoolean(Class<?> clazz, String fieldName) throws Exception {
        Field field = clazz.getField(fieldName);
        if (field.getType() != boolean.class) {
            throw new IllegalStateException("S3 fixture flag " + fieldName + " is not boolean");
        }
        return field.getBoolean(null);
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
