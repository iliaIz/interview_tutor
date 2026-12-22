package spike;

import java.util.LinkedHashMap;
import java.util.Map;

/** Builds the S3 control evidence map from measured state (never defaulted). */
final class SpikeS3Report {

    private SpikeS3Report() {
    }

    static Map<String, Object> s3Controls(SpikeS3Support s) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("applicable", s.bundle.isS3());
        if (!s.bundle.isS3()) {
            return out;
        }
        if (!s.validated) {
            throw new IllegalStateException("S3 controls requested before validation completed");
        }
        out.put("jacksonGeneration", s.jacksonGeneration);
        out.put("jacksonVersion", s.jacksonVersion);
        out.put("jacksonDatabindJar", s.jacksonDatabindJar);
        out.put("jacksonGen2Present", s.jacksonGen2Present);
        out.put("jacksonGen3Present", s.jacksonGen3Present);
        out.put("jackson3Absent", s.jackson3Absent);
        out.put("singleJacksonGeneration", s.singleJacksonGeneration);
        out.put("validatorFactoryPresent", s.validatorFactoryPresent);
        out.put("parameterMessageInterpolatorPresent", s.parameterMessageInterpolatorPresent);
        out.put("unifiedElAbsent", s.unifiedElAbsent);
        out.put("springWebMvcPresent", s.springWebMvcPresent);
        out.put("networkntPresent", s.networkntPresent);
        out.put("jsonAssertPresent", s.jsonAssertPresent);
        out.put("jsonPathPresent", s.jsonPathPresent);
        out.put("objectMapperCloseable", s.objectMapperCloseable);
        out.put("validatorFactoryCloseable", s.validatorFactoryCloseable);
        out.put("standaloneMockMvcOnly", s.standaloneMockMvcOnly);
        out.put("applicationContextUsed", s.applicationContextUsed);
        out.put("noFullApplicationContext", !s.applicationContextUsed);
        out.put("offlineSchemaClasspathIri", s.offlineSchemaClasspathIri);
        out.put("soakLifecycleRuns", s.lifecycleRuns);
        out.put("counterReadFailures", s.counterReadFailures);
        out.put("mappersCreated", s.mappersCreated);
        out.put("mappersReleased", s.mappersReleased);
        out.put("validatorsCreated", s.validatorsCreated);
        out.put("validatorsClosed", s.validatorsClosed);
        out.put("interpolatorInstances", s.interpolatorInstances);
        out.put("interpolatorConfigured", s.interpolatorConfigured);
        out.put("mapperPerTestCreatedAndReleased",
            s.lifecycleRuns > 0 && s.mappersCreated > 0 && s.mappersCreated == s.mappersReleased);
        out.put("validatorPerTestCreatedAndClosed",
            s.lifecycleRuns > 0 && s.validatorsCreated > 0 && s.validatorsCreated == s.validatorsClosed);
        out.put("perTestLifecycleOk",
            s.lifecycleRuns > 0
                && s.counterReadFailures == 0
                && s.mappersCreated > 0
                && s.mappersCreated == s.mappersReleased
                && s.validatorsCreated > 0
                && s.validatorsCreated == s.validatorsClosed
                && s.interpolatorInstances >= s.validatorsCreated
                && s.interpolatorConfigured);
        out.put("bytecodeScanCompleted", s.bytecodeScanCompleted);
        out.put("bytecodeViolations", s.bytecodeViolations);
        out.put("startupViolations", s.startupViolations);
        return out;
    }
}
