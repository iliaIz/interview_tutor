package spike;

import java.io.IOException;
import java.lang.reflect.Constructor;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;

/**
 * Reflection-only S3 controls for the Spring WebMvc / Jackson / Hibernate Validator bundle.
 * No S3 library is imported at driver compile time (S1/S2 profiles do not carry them).
 * Any control violation throws; lifecycle counters are read from the real fixture class.
 */
final class SpikeS3Support {

    static final String MIN_JACKSON2 = "2.21.10";
    static final String MIN_JACKSON3 = "3.1.10";
    private static final List<String> FORBIDDEN_BYTECODE_TOKENS = List.of(
        "org/springframework/context/", "ApplicationContext", "webAppContextSetup",
        "SpringApplication", "org/springframework/boot/", "java/net/", "javax/net/",
        "com/sun/net/", "ServerSocket", "HttpServer", "openConnection", "java/net/Socket");

    final SpikeBundle bundle;
    final ClassLoader parent;
    final List<String> startupViolations = new ArrayList<>();
    final List<String> bytecodeViolations = new ArrayList<>();
    boolean validated;
    String jacksonGeneration = "";
    String jacksonVersion = "";
    String jacksonDatabindJar = "";
    boolean jacksonGen2Present, jacksonGen3Present, jackson3Absent, singleJacksonGeneration;
    boolean validatorFactoryPresent, parameterMessageInterpolatorPresent, unifiedElAbsent;
    boolean springWebMvcPresent, networkntPresent, jsonAssertPresent, jsonPathPresent;
    boolean objectMapperCloseable, validatorFactoryCloseable, bytecodeScanCompleted;
    boolean standaloneMockMvcOnly, applicationContextUsed, schemaResourcesPresent;
    boolean offlineSchemaClasspathIri, semanticEventsRecorded;
    int lifecycleRuns, counterReadFailures, mappersCreated, mappersReleased;
    int validatorsCreated, validatorsClosed, interpolatorInstances;
    boolean interpolatorConfigured = true;

    private SpikeS3Support(SpikeBundle bundle) {
        this.bundle = bundle;
        this.parent = SpikeS3Support.class.getClassLoader();
    }

    static SpikeS3Support initialize(SpikeBundle bundle) {
        SpikeS3Support support = new SpikeS3Support(bundle);
        if (bundle.isS3()) {
            support.validateStartup();
        }
        return support;
    }

    private void validateStartup() {
        try {
            measureLibraries();
        } catch (RuntimeException e) {
            throw e;
        } catch (Throwable t) {
            throw new IllegalStateException("S3 control measurement failure: " + t, t);
        }

        if (!singleJacksonGeneration) {
            startupViolations.add("expected exactly one Jackson generation on the classpath (gen2="
                + jacksonGen2Present + ", gen3=" + jacksonGen3Present + ")");
        } else if (!generationVersionSupported()) {
            startupViolations.add("unsupported Jackson generation/version: gen=" + jacksonGeneration
                + " version=" + jacksonVersion + " jar=" + jacksonDatabindJar);
        }
        if (!validatorFactoryPresent) {
            startupViolations.add("Spring LocalValidatorFactoryBean is missing");
        }
        if (!parameterMessageInterpolatorPresent) {
            startupViolations.add("Hibernate Validator ParameterMessageInterpolator is missing");
        }
        if (!unifiedElAbsent) {
            startupViolations.add("Unified EL (jakarta.el.ExpressionFactory) is present; ParameterMessageInterpolator must run without EL");
        }
        if (!springWebMvcPresent) {
            startupViolations.add("Spring WebMvc standalone test support (MockMvcBuilders) is missing");
        }
        if (!networkntPresent) {
            startupViolations.add("networknt json-schema-validator (SchemaRegistry) is missing");
        }
        if (!jsonAssertPresent) {
            startupViolations.add("JSONAssert is missing");
        }
        if (!jsonPathPresent) {
            startupViolations.add("json-path is missing");
        }
        if (!validatorFactoryCloseable) {
            startupViolations.add("LocalValidatorFactoryBean public close() is missing");
        }
        if (!startupViolations.isEmpty()) {
            throw new IllegalStateException("S3 control violation: " + String.join("; ", startupViolations));
        }
        validated = true;
    }

    private void measureLibraries() throws Exception {
        jacksonGen2Present = classPresent("com.fasterxml.jackson.databind.ObjectMapper", parent);
        jacksonGen3Present = classPresent("tools.jackson.databind.ObjectMapper", parent);
        jackson3Absent = !jacksonGen3Present;
        singleJacksonGeneration = jacksonGen2Present ^ jacksonGen3Present;
        if (jacksonGen2Present) {
            jacksonGeneration = "2";
        } else if (jacksonGen3Present) {
            jacksonGeneration = "3";
        }
        if (singleJacksonGeneration) {
            String mapperName = jacksonGen3Present
                ? "tools.jackson.databind.ObjectMapper" : "com.fasterxml.jackson.databind.ObjectMapper";
            Class<?> mapperClass = Class.forName(mapperName, false, parent);
            jacksonDatabindJar = codeSourceFileName(mapperClass);
            jacksonVersion = versionFromJar(jacksonDatabindJar);
            objectMapperCloseable = AutoCloseable.class.isAssignableFrom(mapperClass);
        }
        Class<?> validatorFactory = Class.forName(
            "org.springframework.validation.beanvalidation.LocalValidatorFactoryBean", false, parent);
        validatorFactoryPresent = true;
        validatorFactoryCloseable = hasPublicNoArgClose(validatorFactory);
        Class<?> interpolator = Class.forName(
            "org.hibernate.validator.messageinterpolation.ParameterMessageInterpolator", false, parent);
        parameterMessageInterpolatorPresent = true;
        Constructor<?> ctor = interpolator.getConstructor();
        Class<?> messageInterpolator = Class.forName("jakarta.validation.MessageInterpolator", false, parent);
        if (!messageInterpolator.isAssignableFrom(interpolator) || !Modifier.isPublic(ctor.getModifiers())) {
            startupViolations.add("ParameterMessageInterpolator is not a public jakarta.validation.MessageInterpolator");
        }
        unifiedElAbsent = !classPresent("jakarta.el.ExpressionFactory", parent);
        springWebMvcPresent = classPresent("org.springframework.test.web.servlet.setup.MockMvcBuilders", parent)
            && classPresent("org.springframework.web.servlet.DispatcherServlet", parent);
        networkntPresent = classPresent("com.networknt.schema.SchemaRegistry", parent)
            && classPresent("com.networknt.schema.SchemaLocation", parent);
        jsonAssertPresent = classPresent("org.skyscreamer.jsonassert.JSONAssert", parent);
        jsonPathPresent = classPresent("com.jayway.jsonpath.JsonPath", parent);
    }

    private static String codeSourceFileName(Class<?> type) throws Exception {
        URI uri = type.getProtectionDomain().getCodeSource().getLocation().toURI();
        Path path = Path.of(uri);
        Path fileName = path.getFileName();
        if (fileName == null) {
            throw new IllegalStateException("Cannot resolve jar file name for " + type.getName());
        }
        return fileName.toString();
    }

    private static String versionFromJar(String jarName) {
        String base = jarName.endsWith(".jar") ? jarName.substring(0, jarName.length() - 4) : jarName;
        int idx = base.lastIndexOf('-');
        if (idx < 0 || idx == base.length() - 1) {
            return "";
        }
        return base.substring(idx + 1);
    }

    private boolean generationVersionSupported() {
        if (jacksonVersion.isEmpty()) {
            return false;
        }
        if ("2".equals(jacksonGeneration)) {
            return compareVersions(jacksonVersion, MIN_JACKSON2) >= 0;
        }
        return "3".equals(jacksonGeneration) && compareVersions(jacksonVersion, MIN_JACKSON3) >= 0;
    }

    static int compareVersions(String left, String right) {
        int[] a = versionParts(left);
        int[] b = versionParts(right);
        for (int i = 0; i < 3; i++) {
            if (a[i] != b[i]) {
                return Integer.compare(a[i], b[i]);
            }
        }
        return 0;
    }

    private static int[] versionParts(String version) {
        String[] raw = version.split("[.-]");
        int[] out = new int[3];
        for (int i = 0; i < 3 && i < raw.length; i++) {
            int end = 0;
            while (end < raw[i].length() && Character.isDigit(raw[i].charAt(end))) {
                end++;
            }
            out[i] = end == 0 ? 0 : Integer.parseInt(raw[i].substring(0, end));
        }
        return out;
    }

    private static boolean hasPublicNoArgClose(Class<?> type) {
        try {
            Method close = type.getMethod("close");
            return Modifier.isPublic(close.getModifiers()) && close.getParameterCount() == 0;
        } catch (NoSuchMethodException e) {
            return false;
        }
    }

    private static boolean classPresent(String className, ClassLoader loader) {
        try {
            Class.forName(className, false, loader);
            return true;
        } catch (ClassNotFoundException | LinkageError e) {
            return false;
        }
    }

    /**
     * Bytecode-level control over the child-compiled fixture classes only: forbids any Spring
     * ApplicationContext bootstrap, full Spring Boot context, or network/socket API reference.
     */
    void scanChildBytecode(Path classesDir) throws IOException {
        if (!bundle.isS3()) {
            return;
        }
        List<Path> classFiles;
        try (Stream<Path> stream = Files.walk(classesDir)) {
            classFiles = stream.filter(p -> p.toString().endsWith(".class")).sorted().toList();
        }
        for (Path classFile : classFiles) {
            String text = new String(Files.readAllBytes(classFile), StandardCharsets.ISO_8859_1);
            for (String token : FORBIDDEN_BYTECODE_TOKENS) {
                if (text.contains(token)) {
                    String entry = classesDir.relativize(classFile) + " contains forbidden token '" + token + "'";
                    if (!bytecodeViolations.contains(entry)) {
                        bytecodeViolations.add(entry);
                    }
                    if (token.contains("context") || token.contains("ApplicationContext")
                        || token.contains("SpringApplication") || token.contains("boot/")) {
                        applicationContextUsed = true;
                    }
                }
            }
        }
        bytecodeScanCompleted = true;
        standaloneMockMvcOnly = bytecodeViolations.isEmpty();
        if (!bytecodeViolations.isEmpty()) {
            throw new IllegalStateException("S3 bytecode control violation: " + String.join("; ", bytecodeViolations));
        }
    }

    void recordSchemaResources(Path semanticClassesDir) {
        if (!bundle.isS3()) {
            return;
        }
        Path schemaDir = semanticClassesDir.resolve("spike/s3/schema");
        schemaResourcesPresent = Files.isRegularFile(schemaDir.resolve("order-v1.schema.json"))
            && Files.isRegularFile(schemaDir.resolve("order-v2-closed.schema.json"));
    }


    void recordSemanticEvents(List<String> allEvents) {
        if (!bundle.isS3()) {
            return;
        }
        semanticEventsRecorded = true;
        offlineSchemaClasspathIri = schemaResourcesPresent
            && allEvents.contains("schema:classpath-loaded")
            && allEvents.contains("schema:headers");
        Object currentWebContext = currentWebApplicationContext();
        if (currentWebContext != null) {
            applicationContextUsed = true;
        }
    }

    private Object currentWebApplicationContext() {
        try {
            Class<?> loaderClass = Class.forName("org.springframework.web.context.ContextLoader", false, parent);
            Method method = loaderClass.getMethod("getCurrentWebApplicationContext");
            return method.invoke(null);
        } catch (ReflectiveOperationException | LinkageError e) {
            return null;
        }
    }

    void recordSoakCounters(SpikeDriverSupport.S3Counters counters) {
        if (!bundle.isS3()) {
            return;
        }
        if (counters == null) {
            counterReadFailures++;
            return;
        }
        lifecycleRuns++;
        mappersCreated += counters.mappersCreated;
        mappersReleased += counters.mappersReleased;
        validatorsCreated += counters.validatorsCreated;
        validatorsClosed += counters.validatorsClosed;
        interpolatorInstances += counters.interpolatorInstances;
        interpolatorConfigured &= counters.interpolatorConfigured;
    }

    void validateFinalState() {
        if (!bundle.isS3()) {
            return;
        }
        List<String> violations = new ArrayList<>();
        if (!validated) {
            violations.add("startup validation did not complete");
        }
        if (!bytecodeScanCompleted) {
            violations.add("child bytecode scan was not executed");
        }
        if (lifecycleRuns == 0) {
            violations.add("no S3 soak lifecycle counters were recorded");
        }
        if (counterReadFailures != 0) {
            violations.add("S3 soak lifecycle counter read failures: " + counterReadFailures);
        }
        if (mappersCreated != mappersReleased) {
            violations.add("ObjectMapper lifecycle imbalance: created=" + mappersCreated
                + " released=" + mappersReleased);
        }
        if (validatorsCreated != validatorsClosed) {
            violations.add("ValidatorFactory lifecycle imbalance: created=" + validatorsCreated
                + " closed=" + validatorsClosed);
        }
        if (interpolatorInstances < validatorsCreated || !interpolatorConfigured) {
            violations.add("ParameterMessageInterpolator not configured per validator: instances="
                + interpolatorInstances + " validators=" + validatorsCreated
                + " configured=" + interpolatorConfigured);
        }
        if (!semanticEventsRecorded) {
            violations.add("semantic gate events were not recorded");
        }
        if (!offlineSchemaClasspathIri) {
            violations.add("offline classpath schema IRI was not proven");
        }
        if (applicationContextUsed) {
            violations.add("full Spring ApplicationContext usage detected");
        }
        if (!bytecodeViolations.isEmpty()) {
            violations.add("child bytecode control violations: " + bytecodeViolations.size());
        }
        if (!violations.isEmpty()) {
            throw new IllegalStateException("S3 control violation (final): " + String.join("; ", violations));
        }
    }
}
