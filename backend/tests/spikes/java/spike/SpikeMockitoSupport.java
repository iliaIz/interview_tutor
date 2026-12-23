package spike;

import java.lang.instrument.Instrumentation;
import java.lang.reflect.Field;
import java.util.ArrayList;
import java.util.List;

/**
 * Reflection-only Mockito 5.25.0 controls for S2a (proxy maker, no instrumentation) and
 * S2b (inline ByteBuddy with a statically attached -javaagent). Every failure is explicit:
 * agent initialization/self-attach/control violations abort the run; cleanup failures are
 * recorded and fail the threshold gates.
 */
final class SpikeMockitoSupport {

    static final String MOCKITO_CORE_JAR = "mockito-core-5.25.0.jar";
    static final String PROXY_MAKER = "org.mockito.internal.creation.proxy.ProxyMockMaker";
    static final String INLINE_MAKER = "org.mockito.internal.creation.bytebuddy.InlineByteBuddyMockMaker";
    static final String BYTE_BUDDY_AGENT = "net.bytebuddy.agent.ByteBuddyAgent";
    static final int RETRANSFORM_BUDGET = 24;

    final SpikeBundle bundle;
    final ClassLoader parent;
    final List<String> startupViolations = new ArrayList<>();
    final List<String> finalViolations = new ArrayList<>();
    final List<String> cleanupFailures = new ArrayList<>();
    List<String> initialJavaAgentArgs = List.of();
    List<String> initialMockitobootJars = List.of();
    boolean initialPremainPresent;
    boolean initialAccessPresent;
    boolean initialInstallerPresent;
    boolean byteBuddyAgentLoadedAtStart;
    boolean staticAgentValidated;
    boolean s2bFinalValidated;
    boolean s2aFinalValidated;
    String activeMockMakerName = "";

    private Class<?> mockitoClass;
    private Class<?> pluginsClass;
    private Class<?> progressClass;
    private Class<?> premainClass;
    private Object mockMaker;
    private Object realInstrumentation;
    private Object instrumentationProxy;

    private String phase = "init";
    private boolean submissionActive;
    int totalRetransforms;
    int totalRetransformedClasses;
    int variantRetransforms;
    int cleanupRetransforms;
    int semanticRetransforms;
    int warmupRetransforms;
    int otherRetransforms;
    int submissions;
    int maxVariantPerSubmission;
    int maxCleanupPerSubmission;
    int maxTotalPerSubmission;
    private int currentSubmissionVariant;
    private int currentSubmissionCleanup;
    int cleanupRuns;
    int cleanupFailureCount;
    boolean allInlineMocksCleared = true;
    boolean allThreadLocalsClean = true;
    boolean tcclRestoredAfterEveryVariant = true;
    int variantsObserved;

    private SpikeMockitoSupport(SpikeBundle bundle) {
        this.bundle = bundle;
        this.parent = SpikeMockitoSupport.class.getClassLoader();
    }

    static SpikeMockitoSupport initialize(SpikeBundle bundle) {
        SpikeMockitoSupport support = new SpikeMockitoSupport(bundle);
        support.start();
        return support;
    }

    private void start() {
        if (bundle.isS1() || bundle.isS3()) {
            return;
        }
        try {
            initialJavaAgentArgs = SpikeReflection.javaAgentArgs();
            if (bundle.isS2a()) {
                startS2a();
            } else {
                startS2b();
            }
        } catch (RuntimeException e) {
            throw e;
        } catch (Throwable t) {
            throw new IllegalStateException("Mockito initialization failure: " + t, t);
        }
    }

    private void startS2a() throws Throwable {
        initialPremainPresent = SpikeReflection.premainInstrumentation(parent) != null;
        initialAccessPresent = SpikeReflection.premainAccessInstrumentation(parent) != null;
        initialInstallerPresent = SpikeReflection.installerInstrumentation(parent) != null;
        initialMockitobootJars = SpikeReflection.listMockitobootJars();
        loadMockitoClasses();
        mockMaker = SpikeReflection.invokeStatic(pluginsClass, "getMockMaker");
        activeMockMakerName = mockMaker.getClass().getName();
        startupViolations.addAll(collectS2aViolations());
        if (!startupViolations.isEmpty()) {
            throw new IllegalStateException("S2a control violation: " + String.join("; ", startupViolations));
        }
    }

    private void startS2b() throws Throwable {
        validateStaticAgentArg();
        premainClass = Class.forName("org.mockito.internal.PremainAttach", false, parent);
        Field field = premainClass.getDeclaredField("instrumentation");
        field.setAccessible(true);
        Object attached = field.get(null);
        if (!(attached instanceof Instrumentation)) {
            throw new IllegalStateException("S2b agent initialization failure: PremainAttach.instrumentation is null; "
                + "static -javaagent:mockito-core-5.25.0.jar did not initialize the agent");
        }
        realInstrumentation = attached;
        instrumentationProxy = SpikeInstrumentationProxy.wrap((Instrumentation) attached, parent, this::recordRetransform);
        field.set(premainClass, instrumentationProxy);
        initialPremainPresent = true;
        byteBuddyAgentLoadedAtStart = SpikeReflection.loadedClassName((Instrumentation) attached, BYTE_BUDDY_AGENT);
        if (byteBuddyAgentLoadedAtStart) {
            throw new IllegalStateException(
                "S2b self-attach violation: net.bytebuddy.agent.ByteBuddyAgent loaded before Mockito use");
        }
        loadMockitoClasses();
        mockMaker = SpikeReflection.invokeStatic(pluginsClass, "getMockMaker");
        activeMockMakerName = mockMaker.getClass().getName();
        if (!INLINE_MAKER.equals(activeMockMakerName)) {
            throw new IllegalStateException("S2b agent initialization failure: active MockMaker is " + activeMockMakerName
                + " expected " + INLINE_MAKER);
        }
        if (field.get(null) != instrumentationProxy) {
            throw new IllegalStateException(
                "S2b agent initialization failure: PremainAttach instrumentation wrapper was replaced");
        }
        staticAgentValidated = true;
    }

    private void validateStaticAgentArg() {
        List<String> agents = initialJavaAgentArgs.stream().filter(a -> a.startsWith("-javaagent:")).toList();
        if (agents.size() != 1 || !agents.get(0).endsWith(MOCKITO_CORE_JAR)) {
            throw new IllegalStateException("S2b agent initialization failure: expected exactly one static "
                + "-javaagent:mockito-core-5.25.0.jar, got " + agents);
        }
    }

    private List<String> collectS2aViolations() throws Throwable {
        List<String> violations = new ArrayList<>();
        if (!initialJavaAgentArgs.isEmpty()) {
            violations.add("JVM -javaagent present: " + initialJavaAgentArgs);
        }
        if (SpikeReflection.premainInstrumentation(parent) != null) {
            violations.add("org.mockito.internal.PremainAttach.instrumentation is non-null");
        }
        if (SpikeReflection.premainAccessInstrumentation(parent) != null) {
            violations.add("org.mockito.internal.PremainAttachAccess.inst is non-null");
        }
        if (SpikeReflection.installerInstrumentation(parent) != null) {
            violations.add("net.bytebuddy.agent.Installer.instrumentation is non-null");
        }
        if (!initialMockitobootJars.isEmpty()) {
            violations.add("mockitoboot temp jar present: " + initialMockitobootJars);
        }
        Object current = SpikeReflection.invokeStatic(pluginsClass, "getMockMaker");
        String name = current.getClass().getName();
        if (!PROXY_MAKER.equals(name) || name.contains("Inline")) {
            violations.add("active MockMaker is " + name + " (expected " + PROXY_MAKER + ")");
        }
        return violations;
    }

    /** Runs once after all soak/semantic work: any agent/instrumentation appearance fails the run. */
    void validateFinalState() {
        try {
            validateFinalStateInternal();
        } catch (RuntimeException e) {
            throw e;
        } catch (Throwable t) {
            throw new IllegalStateException("Mockito control validation failure: " + t, t);
        }
    }

    private void validateFinalStateInternal() throws Throwable {
        if (bundle.isS1() || bundle.isS3()) {
            return;
        }
        if (bundle.isS2a()) {
            List<String> violations = new ArrayList<>();
            List<String> agents = SpikeReflection.javaAgentArgs();
            if (!agents.isEmpty()) {
                violations.add("JVM -javaagent present: " + agents);
            }
            if (SpikeReflection.premainInstrumentation(parent) != null) {
                violations.add("PremainAttach.instrumentation became non-null");
            }
            if (SpikeReflection.premainAccessInstrumentation(parent) != null) {
                violations.add("PremainAttachAccess.inst became non-null");
            }
            if (SpikeReflection.installerInstrumentation(parent) != null) {
                violations.add("Installer.instrumentation became non-null");
            }
            List<String> bootJars = SpikeReflection.listMockitobootJars();
            if (!bootJars.isEmpty()) {
                violations.add("mockitoboot temp jar appeared: " + bootJars);
            }
            Object current = SpikeReflection.invokeStatic(pluginsClass, "getMockMaker");
            if (!PROXY_MAKER.equals(current.getClass().getName())) {
                violations.add("active MockMaker changed to " + current.getClass().getName());
            }
            finalViolations.addAll(violations);
            if (!violations.isEmpty()) {
                throw new IllegalStateException("S2a control violation (final): " + String.join("; ", violations));
            }
            s2aFinalValidated = true;
            return;
        }
        List<String> violations = new ArrayList<>();
        List<String> agents = SpikeReflection.javaAgentArgs().stream()
            .filter(a -> a.startsWith("-javaagent:")).toList();
        if (agents.size() != 1 || !agents.get(0).endsWith(MOCKITO_CORE_JAR)) {
            violations.add("static -javaagent changed: " + agents);
        }
        if (SpikeReflection.loadedClassName((Instrumentation) realInstrumentation, BYTE_BUDDY_AGENT)) {
            violations.add("self-attach violation: net.bytebuddy.agent.ByteBuddyAgent was loaded "
                + "(ByteBuddyAgent.install() attempted)");
        }
        Field field = premainClass.getDeclaredField("instrumentation");
        field.setAccessible(true);
        if (field.get(null) != instrumentationProxy) {
            violations.add("PremainAttach.instrumentation wrapper was replaced");
        }
        finalViolations.addAll(violations);
        if (!violations.isEmpty()) {
            throw new IllegalStateException("S2b control violation (final): " + String.join("; ", violations));
        }
        s2bFinalValidated = true;
    }

    /**
     * Redefinition-safe live loaded-class count for S2b. ClassLoadingMXBean counts each
     * retransformClasses() class as a new load, so it drifts linearly with Mockito inline
     * redefine/restore cycles even when no class is retained; the Instrumentation array is
     * the actual live class set.
     */
    int liveLoadedClassCount() {
        if (!(realInstrumentation instanceof Instrumentation instrumentation)) {
            throw new IllegalStateException("S2b Instrumentation unavailable for live loaded-class count");
        }
        return instrumentation.getAllLoadedClasses().length;
    }

    void beginSubmission() {
        if (bundle.isS1() || bundle.isS3()) { return; }
        submissionActive = true;
        currentSubmissionVariant = 0;
        currentSubmissionCleanup = 0;
    }

    void endSubmission() {
        if (bundle.isS1() || bundle.isS3()) { return; }
        submissionActive = false;
        submissions++;
        maxVariantPerSubmission = Math.max(maxVariantPerSubmission, currentSubmissionVariant);
        maxCleanupPerSubmission = Math.max(maxCleanupPerSubmission, currentSubmissionCleanup);
        maxTotalPerSubmission = Math.max(maxTotalPerSubmission,
            currentSubmissionVariant + currentSubmissionCleanup);
    }

    void beforeVariant(String phaseLabel) {
        if (bundle.isS1() || bundle.isS3()) { return; }
        phase = phaseLabel;
    }

    void afterVariant() {
        if (bundle.isS1() || bundle.isS3()) {
            cleanupRuns++;
            return;
        }
        phase = "cleanup";
        cleanupRuns++;
        List<String> failures = new ArrayList<>();
        boolean inlineCleared;
        boolean threadLocalsClean;
        try {
            SpikeMockitoCleanup.frameworkCleanup(mockitoClass, failures);
            boolean progressClean = SpikeMockitoCleanup.resetProgressAndRemove(progressClass, failures);
            if (bundle.isS2a()) {
                inlineCleared = failures.isEmpty();
                threadLocalsClean = progressClean && failures.isEmpty();
            } else {
                boolean[] delegateState = SpikeMockitoCleanup.inlineDelegate(mockMaker, failures);
                inlineCleared = delegateState[0] && failures.isEmpty();
                threadLocalsClean = delegateState[1] && progressClean;
            }
        } catch (Throwable t) {
            failures.add("cleanup exception: " + t);
            inlineCleared = false;
            threadLocalsClean = false;
        }
        phase = "idle";
        if (!failures.isEmpty()) {
            cleanupFailureCount += failures.size();
            cleanupFailures.addAll(failures);
        }
        allInlineMocksCleared &= inlineCleared;
        allThreadLocalsClean &= threadLocalsClean;
    }

    void recordTcclRestored(boolean restored) {
        if (bundle.isS1() || bundle.isS3()) { return; }
        variantsObserved++;
        tcclRestoredAfterEveryVariant &= restored;
    }

    void recordRetransform(int classCount) {
        totalRetransforms++;
        totalRetransformedClasses += classCount;
        switch (phase) {
            case "variant" -> {
                variantRetransforms++;
                if (submissionActive) {
                    currentSubmissionVariant++;
                }
            }
            case "cleanup" -> {
                cleanupRetransforms++;
                if (submissionActive) {
                    currentSubmissionCleanup++;
                }
            }
            case "semantic" -> semanticRetransforms++;
            case "warmup" -> warmupRetransforms++;
            default -> otherRetransforms++;
        }
    }

    private void loadMockitoClasses() throws Throwable {
        mockitoClass = Class.forName("org.mockito.Mockito", true, parent);
        pluginsClass = Class.forName("org.mockito.internal.configuration.plugins.Plugins", true, parent);
        progressClass = Class.forName("org.mockito.internal.progress.ThreadSafeMockingProgress", true, parent);
    }

    void populateReport(SpikeReport.Measurement m) {
        m.s2aControls = SpikeMockitoReport.s2aControls(this);
        m.s2bControls = SpikeMockitoReport.s2bControls(this);
        m.retransformBudget = SpikeMockitoReport.retransformBudget(this);
        boolean mockitoCleanup = !(bundle.isS1() || bundle.isS3());
        m.inlineMocksCleared = cleanupRuns > 0 && allInlineMocksCleared;
        m.threadLocalsClean = mockitoCleanup ? (cleanupRuns > 0 && allThreadLocalsClean) : true;
        m.cleanupFailures = new ArrayList<>(cleanupFailures);
        m.cleanupFailureCount = cleanupFailureCount;
        m.cleanupCount = cleanupRuns;
        m.tcclRestoredAfterEveryVariant = mockitoCleanup ? tcclRestoredAfterEveryVariant : m.tcclRestored;
        m.variantsObserved = variantsObserved;
    }
}
