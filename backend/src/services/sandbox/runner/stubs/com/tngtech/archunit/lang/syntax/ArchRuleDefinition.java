package com.tngtech.archunit.lang.syntax;

import com.tngtech.archunit.core.domain.*;
import com.tngtech.archunit.core.importer.DescriptorTypes;
import com.tngtech.archunit.core.importer.ParsedClass;
import com.tngtech.archunit.lang.*;
import java.lang.annotation.Annotation;
import java.util.*;
import java.util.function.Predicate;

public class ArchRuleDefinition {

    public static ClassesShouldConjunction noClasses() {
        return new ClassesShouldConjunction(false);
    }

    public static ClassesShouldConjunction classes() {
        return new ClassesShouldConjunction(true);
    }

    public static MethodsShouldConjunction methods() {
        return new MethodsShouldConjunction();
    }

    // --- Classes Conjunction ---
    public static class ClassesShouldConjunction implements ArchRule {
        private enum Stage { FILTER, SHOULD, DEPENDENCY }

        private final boolean positive;
        private final List<Predicate<JavaClass>> filters = new ArrayList<>();
        private final List<Predicate<JavaClass>> violations = new ArrayList<>();
        private Stage stage = Stage.FILTER;
        private String becauseReason;
        private String description;

        public ClassesShouldConjunction(boolean positive) {
            this.positive = positive;
        }

        public ClassesShouldConjunction that() {
            this.stage = Stage.FILTER;
            return this;
        }

        public ClassesShouldConjunction should() {
            this.stage = Stage.SHOULD;
            return this;
        }

        public ClassesShouldConjunction orShould() {
            this.stage = Stage.SHOULD;
            return this;
        }

        public ClassesShouldConjunction resideInAPackage(String packageIdentifier) {
            String clean = packageIdentifier.replace("..", "").replace(".", "");
            if (stage == Stage.DEPENDENCY) {
                violations.add(c -> {
                    for (String dependency : c.getDirectDependencyNames()) {
                        if (packageOf(dependency).replace(".", "").contains(clean)) {
                            return true;
                        }
                    }
                    return false;
                });
            } else {
                filters.add(c -> c.getPackageName().replace(".", "").contains(clean));
            }
            return this;
        }

        public ClassesShouldConjunction areAnnotatedWith(Class<? extends Annotation> annotationType) {
            filters.add(c -> c.isAnnotatedWith(annotationType));
            return this;
        }

        public ClassesShouldConjunction dependOnClassesThat() {
            this.stage = Stage.DEPENDENCY;
            return this;
        }

        public ClassesShouldConjunction haveFullyQualifiedName(String name) {
            violations.add(c -> c.getDirectDependencyNames().contains(name));
            return this;
        }

        public ClassesShouldConjunction callMethod(Class<?> target, String methodName, Class<?>... params) {
            String ownerName = target.getName();
            Class<?>[] expectedParams = params != null ? params : new Class<?>[0];
            violations.add(c -> {
                for (ParsedClass.MethodCall call : c.getAllMethodCalls()) {
                    if (call.owner().equals(ownerName)
                        && call.name().equals(methodName)
                        && DescriptorTypes.parametersMatch(call.descriptor(), expectedParams)) {
                        return true;
                    }
                }
                return false;
            });
            return this;
        }

        public ClassesShouldConjunction callConstructor(Class<?> target, Class<?>... params) {
            String ownerName = target.getName();
            Class<?>[] expectedParams = params != null ? params : new Class<?>[0];
            violations.add(c -> {
                for (ParsedClass.MethodCall call : c.getAllMethodCalls()) {
                    if (call.owner().equals(ownerName)
                        && "<init>".equals(call.name())
                        && DescriptorTypes.parametersMatch(call.descriptor(), expectedParams)) {
                        return true;
                    }
                }
                return false;
            });
            return this;
        }

        public ClassesShouldConjunction should(ArchCondition<JavaClass> condition) {
            violations.add(c -> {
                ConditionEvents events = new ConditionEvents();
                condition.check(c, events);
                return !events.containViolations();
            });
            return this;
        }

        public ClassesShouldConjunction because(String reason) {
            this.becauseReason = reason;
            return this;
        }

        public ClassesShouldConjunction as(String description) {
            this.description = description;
            return this;
        }

        private static String packageOf(String className) {
            int dot = className.lastIndexOf('.');
            return dot > 0 ? className.substring(0, dot) : "";
        }

        private AssertionError violation(JavaClass jc) {
            String message = "Architecture violation in <" + jc.getName() + ">: "
                + (becauseReason != null ? becauseReason : "Rule violated");
            if (description != null) {
                message += " [" + description + "]";
            }
            return new AssertionError(message);
        }

        @Override
        public void check(JavaClasses classes) {
            for (JavaClass jc : classes) {
                if (jc.getName().endsWith("Test") || jc.getName().endsWith("Tests") || jc.getName().contains("ArchTest")) {
                    continue;
                }
                boolean matchesFilter = true;
                for (Predicate<JavaClass> f : filters) {
                    if (!f.test(jc)) {
                        matchesFilter = false;
                        break;
                    }
                }
                if (!matchesFilter) continue;

                for (Predicate<JavaClass> v : violations) {
                    boolean matched = v.test(jc);
                    if ((!positive && matched) || (positive && !matched)) {
                        throw violation(jc);
                    }
                }
            }
        }
    }

    // --- Methods Conjunction ---
    public static class MethodsShouldConjunction implements ArchRule {
        private final List<Predicate<JavaMethod>> filters = new ArrayList<>();
        private final List<ArchCondition<JavaMethod>> conditions = new ArrayList<>();
        private boolean checkPublic = false;
        private String becauseReason;
        private String description;

        public MethodsShouldConjunction that() {
            return this;
        }

        public MethodsShouldConjunction should() {
            return this;
        }

        public MethodsShouldConjunction or() {
            return this;
        }

        public MethodsShouldConjunction areAnnotatedWith(Class<? extends Annotation> annotationType) {
            filters.add(m -> m.isAnnotatedWith(annotationType));
            return this;
        }

        public MethodsShouldConjunction bePublic() {
            this.checkPublic = true;
            return this;
        }

        public MethodsShouldConjunction should(ArchCondition<JavaMethod> condition) {
            this.conditions.add(condition);
            return this;
        }

        public MethodsShouldConjunction because(String reason) {
            this.becauseReason = reason;
            return this;
        }

        public MethodsShouldConjunction as(String description) {
            this.description = description;
            return this;
        }

        @Override
        public void check(JavaClasses classes) {
            for (JavaClass jc : classes) {
                for (JavaMethod jm : jc.getMethods()) {
                    boolean matchesFilter = filters.isEmpty();
                    if (!matchesFilter) {
                        for (Predicate<JavaMethod> f : filters) {
                            if (f.test(jm)) {
                                matchesFilter = true;
                                break;
                            }
                        }
                    }
                    if (!matchesFilter) continue;

                    if (checkPublic && !jm.getModifiers().contains(JavaModifier.PUBLIC)) {
                        throw new AssertionError("Method <" + jm.getFullName() + "> must be public: "
                            + (becauseReason != null ? becauseReason : "Rule violated")
                            + (description != null ? " [" + description + "]" : ""));
                    }

                    for (ArchCondition<JavaMethod> cond : conditions) {
                        ConditionEvents events = new ConditionEvents();
                        cond.check(jm, events);
                        if (events.containViolations()) {
                            String msg = events.getViolations().get(0).getMessage();
                            throw new AssertionError("Method <" + jm.getFullName() + "> violated condition: " + msg);
                        }
                    }
                }
            }
        }
    }
}
