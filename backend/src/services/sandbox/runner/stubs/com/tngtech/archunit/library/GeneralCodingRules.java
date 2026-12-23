package com.tngtech.archunit.library;

import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.domain.JavaField;
import com.tngtech.archunit.core.domain.JavaMethodCall;
import com.tngtech.archunit.core.importer.ParsedClass;
import com.tngtech.archunit.lang.ArchRule;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.function.Function;

/** Bytecode-backed parity implementation of ArchUnit's GeneralCodingRules. */
public final class GeneralCodingRules {
    private static final Set<String> FIELD_INJECTION_ANNOTATIONS = new HashSet<>(
        Arrays.asList("Autowired", "Inject", "Resource", "Value"));

    private GeneralCodingRules() {}

    public static final ArchRule NO_CLASSES_SHOULD_USE_FIELD_INJECTION =
        ruleOnClasses("classes should not use field injection", GeneralCodingRules::fieldInjectionViolations);

    public static final ArchRule NO_CLASSES_SHOULD_ACCESS_STANDARD_STREAMS =
        ruleOnClasses("classes should not access standard streams", GeneralCodingRules::standardStreamViolations);

    public static final ArchRule NO_CLASSES_SHOULD_THROW_GENERIC_EXCEPTIONS =
        ruleOnClasses("classes should not throw generic exceptions", GeneralCodingRules::genericExceptionViolations);

    public static final ArchRule NO_CLASSES_SHOULD_USE_JAVA_UTIL_LOGGING =
        ruleOnClasses("classes should not use java.util.logging", GeneralCodingRules::utilLoggingViolations);

    public static final ArchRule NO_CLASSES_SHOULD_USE_JODATIME =
        ruleOnClasses("classes should not use JodaTime", GeneralCodingRules::jodaTimeViolations);

    private static ArchRule ruleOnClasses(String title, Function<JavaClass, List<String>> violationFinder) {
        return new CodingRule(title, violationFinder);
    }

    private static final class CodingRule implements ArchRule {
        private final String title;
        private final Function<JavaClass, List<String>> violationFinder;
        private String becauseReason;
        private String description;

        private CodingRule(String title, Function<JavaClass, List<String>> violationFinder) {
            this.title = title;
            this.violationFinder = violationFinder;
        }

        @Override
        public ArchRule because(String reason) {
            this.becauseReason = reason;
            return this;
        }

        @Override
        public ArchRule as(String sentence) {
            this.description = sentence;
            return this;
        }

        @Override
        public void check(JavaClasses classes) {
            List<String> violations = new ArrayList<>();
            for (JavaClass jc : classes) {
                if (isSkippedTestClass(jc)) continue;
                List<String> found = violationFinder.apply(jc);
                if (found != null) violations.addAll(found);
            }
            fail(title, violations, becauseReason, description);
        }
    }

    private static boolean isSkippedTestClass(JavaClass jc) {
        String name = jc.getName();
        return name.endsWith("Test") || name.endsWith("Tests") || name.contains("ArchTest");
    }

    private static void fail(String title, List<String> violations, String because, String description) {
        if (violations.isEmpty()) return;
        Collections.sort(violations);
        StringBuilder message = new StringBuilder(title);
        if (because != null) message.append(" because ").append(because);
        if (description != null) message.append(" [").append(description).append(']');
        message.append(": ").append(violations.size()).append(" violation(s)");
        for (String violation : violations) {
            message.append("\n  - ").append(violation);
        }
        throw new AssertionError(message.toString());
    }

    private static List<String> fieldInjectionViolations(JavaClass jc) {
        List<String> violations = new ArrayList<>();
        for (JavaField field : jc.getFields()) {
            for (String annotationName : field.getAnnotationNames()) {
                int dot = annotationName.lastIndexOf('.');
                String simple = dot >= 0 ? annotationName.substring(dot + 1) : annotationName;
                if (FIELD_INJECTION_ANNOTATIONS.contains(simple)) {
                    violations.add("Class <" + jc.getName() + "> uses field injection on field <"
                        + field.getFullName() + "> annotated with @" + simple);
                }
            }
        }
        return violations;
    }

    private static List<String> standardStreamViolations(JavaClass jc) {
        List<String> violations = new ArrayList<>();
        for (ParsedClass.FieldAccess access : jc.getAllFieldAccesses()) {
            if ("java.lang.System".equals(access.owner())
                && ("out".equals(access.name()) || "err".equals(access.name()))) {
                violations.add("Class <" + jc.getName() + "> accesses standard stream System."
                    + access.name() + " (line " + access.lineNumber() + ")");
            }
        }
        for (JavaMethodCall call : jc.getMethodCallsFromSelf()) {
            if ("java.io.PrintStream".equals(call.getTargetOwnerName())
                || "printStackTrace".equals(call.getName())) {
                violations.add(call.describe());
            }
        }
        return violations;
    }

    private static List<String> genericExceptionViolations(JavaClass jc) {
        List<String> violations = new ArrayList<>();
        for (JavaMethodCall call : jc.getMethodCallsFromSelf()) {
            if (!"<init>".equals(call.getName())) continue;
            String owner = call.getTargetOwnerName();
            if ("java.lang.Throwable".equals(owner) || "java.lang.Exception".equals(owner)
                || "java.lang.RuntimeException".equals(owner) || "java.lang.Error".equals(owner)) {
                violations.add(call.describe());
            }
        }
        return violations;
    }

    private static List<String> utilLoggingViolations(JavaClass jc) {
        List<String> violations = new ArrayList<>();
        for (String dependency : jc.getDirectDependencyNames()) {
            if (dependency.startsWith("java.util.logging.")) {
                violations.add("Class <" + jc.getName() + "> depends on <" + dependency + ">");
            }
        }
        return violations;
    }

    private static List<String> jodaTimeViolations(JavaClass jc) {
        List<String> violations = new ArrayList<>();
        for (String dependency : jc.getDirectDependencyNames()) {
            if (dependency.startsWith("org.joda.time.")) {
                violations.add("Class <" + jc.getName() + "> depends on <" + dependency + ">");
            }
        }
        return violations;
    }
}
