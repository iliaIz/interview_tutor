package spike;

import java.util.LinkedHashMap;
import java.util.Map;

/** Builds the Mockito control and retransform budget evidence maps from measured state. */
final class SpikeMockitoReport {

    private SpikeMockitoReport() {
    }

    static Map<String, Object> s2aControls(SpikeMockitoSupport s) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("applicable", s.bundle.isS2a());
        if (!s.bundle.isS2a()) {
            return out;
        }
        out.put("activeMockMaker", s.activeMockMakerName);
        out.put("activeMockMakerIsProxy", SpikeMockitoSupport.PROXY_MAKER.equals(s.activeMockMakerName));
        out.put("javaAgentArgs", s.initialJavaAgentArgs);
        out.put("noJavaAgent", s.initialJavaAgentArgs.isEmpty());
        out.put("premainAttachInstrumentationPresent", s.initialPremainPresent);
        out.put("premainAttachAccessInstrumentationPresent", s.initialAccessPresent);
        out.put("byteBuddyInstallerInstrumentationPresent", s.initialInstallerPresent);
        out.put("mockitobootTempJars", s.initialMockitobootJars);
        out.put("noMockitobootTempJar", s.initialMockitobootJars.isEmpty());
        out.put("noByteBuddyInstrumentation", s.startupViolations.isEmpty());
        out.put("finalCheckPassed", s.s2aFinalValidated && s.finalViolations.isEmpty());
        out.put("startupViolations", s.startupViolations);
        out.put("finalViolations", s.finalViolations);
        return out;
    }

    static Map<String, Object> s2bControls(SpikeMockitoSupport s) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("applicable", s.bundle.isS2b());
        if (!s.bundle.isS2b()) {
            return out;
        }
        boolean selfAttach = s.finalViolations.stream().anyMatch(v -> v.contains("ByteBuddyAgent"));
        out.put("staticAgentArgs", s.initialJavaAgentArgs);
        out.put("staticAgentOnly", s.staticAgentValidated && s.initialJavaAgentArgs.size() == 1);
        out.put("premainInstrumentationWrapped", s.initialPremainPresent);
        out.put("activeMockMaker", s.activeMockMakerName);
        out.put("activeMockMakerIsInline", SpikeMockitoSupport.INLINE_MAKER.equals(s.activeMockMakerName));
        out.put("byteBuddyAgentLoadedAtStartup", s.byteBuddyAgentLoadedAtStart);
        out.put("selfAttachAttempted", selfAttach);
        out.put("byteBuddyAgentLoadedAtEnd", selfAttach);
        out.put("finalCheckPassed", s.s2bFinalValidated && s.finalViolations.isEmpty());
        out.put("finalViolations", s.finalViolations);
        return out;
    }

    static Map<String, Object> retransformBudget(SpikeMockitoSupport s) {
        Map<String, Object> out = new LinkedHashMap<>();
        boolean s2b = s.bundle.isS2b();
        out.put("applicable", s2b);
        out.put("scope", "per-submission (baseline + 5 mutants in soak loop)");
        out.put("limit", s2b ? SpikeMockitoSupport.RETRANSFORM_BUDGET : 0);
        out.put("submissionsMeasured", s.submissions);
        out.put("maxVariantRetransformsPerSubmission", s.maxVariantPerSubmission);
        out.put("maxCleanupRetransformsPerSubmission", s.maxCleanupPerSubmission);
        out.put("maxTotalRetransformsPerSubmission", s.maxTotalPerSubmission);
        out.put("withinBudget", s2b ? (s.submissions > 0 && s.maxTotalPerSubmission <= SpikeMockitoSupport.RETRANSFORM_BUDGET)
            : s.totalRetransforms == 0);
        out.put("totalRetransforms", s.totalRetransforms);
        out.put("totalRetransformedClasses", s.totalRetransformedClasses);
        out.put("variantRetransforms", s.variantRetransforms);
        out.put("cleanupRetransforms", s.cleanupRetransforms);
        out.put("semanticRetransforms", s.semanticRetransforms);
        out.put("warmupRetransforms", s.warmupRetransforms);
        out.put("otherRetransforms", s.otherRetransforms);
        return out;
    }
}
