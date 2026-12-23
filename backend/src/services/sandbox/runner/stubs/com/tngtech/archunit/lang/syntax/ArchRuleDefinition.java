package com.tngtech.archunit.lang.syntax;

import com.tngtech.archunit.base.PackageMatcher;
import com.tngtech.archunit.core.domain.*;
import com.tngtech.archunit.lang.*;
import java.lang.annotation.Annotation;
import java.util.*;
import java.util.function.Function;
import java.util.function.Predicate;

/**
 * Bytecode-backed ArchUnit rule DSL. Every rule evaluates compiled metadata and
 * throws a deterministic {@link AssertionError} listing sorted offending
 * class/method/line evidence.
 */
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

    public static FieldsShouldConjunction fields() {
        return new FieldsShouldConjunction();
    }

    public static class ClassesShouldConjunction implements ArchRule {
        private enum Stage { FILTER, SHOULD, DEPENDENCY }

        private final boolean positive;
        private final List<Predicate<JavaClass>> filters = new ArrayList<>();
        private final List<Function<JavaClass, List<String>>> checks = new ArrayList<>();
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

        public ClassesShouldConjunction and() {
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
            if (stage == Stage.DEPENDENCY) {
                addDependencyPackageCheck(new String[]{packageIdentifier});
            } else if (stage == Stage.SHOULD) {
                PackageMatcher matcher = PackageMatcher.of(packageIdentifier);
                checks.add(c -> {
                    boolean matched = matcher.matches(c.getPackageName());
                    if (positive && !matched) {
                        return List.of(RuleSupport.annotate(c, "does not reside in a package '" + packageIdentifier + "'"));
                    }
                    if (!positive && matched) {
                        return List.of(RuleSupport.annotate(c, "resides in a package '" + packageIdentifier + "'"));
                    }
                    return List.of();
                });
            } else {
                PackageMatcher matcher = PackageMatcher.of(packageIdentifier);
                filters.add(c -> matcher.matches(c.getPackageName()));
            }
            return this;
        }

        public ClassesShouldConjunction resideInAnyPackage(String... packageIdentifiers) {
            String[] identifiers = packageIdentifiers != null ? packageIdentifiers : new String[0];
            if (stage == Stage.DEPENDENCY) {
                addDependencyPackageCheck(identifiers);
            } else if (stage == Stage.SHOULD) {
                List<PackageMatcher> matchers = new ArrayList<>();
                for (String id : identifiers) matchers.add(PackageMatcher.of(id));
                checks.add(c -> {
                    boolean matched = false;
                    for (PackageMatcher m : matchers) {
                        if (m.matches(c.getPackageName())) { matched = true; break; }
                    }
                    if (positive && !matched) {
                        return List.of(RuleSupport.annotate(c, "does not reside in any package " + Arrays.toString(identifiers)));
                    }
                    if (!positive && matched) {
                        return List.of(RuleSupport.annotate(c, "resides in a forbidden package " + Arrays.toString(identifiers)));
                    }
                    return List.of();
                });
            } else {
                List<PackageMatcher> matchers = new ArrayList<>();
                for (String id : identifiers) matchers.add(PackageMatcher.of(id));
                filters.add(c -> {
                    for (PackageMatcher m : matchers) {
                        if (m.matches(c.getPackageName())) return true;
                    }
                    return false;
                });
            }
            return this;
        }

        public ClassesShouldConjunction areAnnotatedWith(Class<? extends Annotation> annotationType) {
            return areAnnotatedWith(annotationType != null ? annotationType.getName() : null);
        }

        public ClassesShouldConjunction areAnnotatedWith(String annotationName) {
            filters.add(c -> c.isAnnotatedWith(annotationName));
            return this;
        }

        public ClassesShouldConjunction areNotAnnotatedWith(Class<? extends Annotation> annotationType) {
            return areNotAnnotatedWith(annotationType != null ? annotationType.getName() : null);
        }

        public ClassesShouldConjunction areNotAnnotatedWith(String annotationName) {
            filters.add(c -> annotationName == null || !c.isAnnotatedWith(annotationName));
            return this;
        }

        public ClassesShouldConjunction areRecords() {
            filters.add(JavaClass::isRecord);
            return this;
        }

        public ClassesShouldConjunction areNotRecords() {
            filters.add(c -> !c.isRecord());
            return this;
        }

        public ClassesShouldConjunction areInterfaces() {
            filters.add(JavaClass::isInterface);
            return this;
        }

        public ClassesShouldConjunction areEnums() {
            filters.add(JavaClass::isEnum);
            return this;
        }

        public ClassesShouldConjunction dependOnClassesThat() {
            this.stage = Stage.DEPENDENCY;
            return this;
        }

        public ClassesShouldConjunction haveFullyQualifiedName(String name) {
            checks.add(c -> {
                List<String> matches = new ArrayList<>();
                for (String dependency : c.getDirectDependencyNames()) {
                    if (dependency.equals(name)) {
                        matches.add("Class <" + c.getName() + "> depends on <" + dependency + ">");
                    }
                }
                if (positive && matches.isEmpty()) {
                    return List.of(RuleSupport.annotate(c, "does not depend on <" + name + ">"));
                }
                return positive ? List.of() : matches;
            });
            return this;
        }

        private void addDependencyPackageCheck(String[] packageIdentifiers) {
            List<PackageMatcher> matchers = new ArrayList<>();
            for (String id : packageIdentifiers) matchers.add(PackageMatcher.of(id));
            checks.add(c -> {
                List<String> matches = new ArrayList<>();
                for (String dependency : c.getDirectDependencyNames()) {
                    String depPackage = RuleSupport.packageOf(dependency);
                    for (PackageMatcher matcher : matchers) {
                        if (matcher.matches(depPackage)) {
                            matches.add("Class <" + c.getName() + "> depends on <" + dependency
                                + "> in package '" + depPackage + "'");
                            break;
                        }
                    }
                }
                if (positive && matches.isEmpty()) {
                    return List.of(RuleSupport.annotate(c, "does not depend on package " + Arrays.toString(packageIdentifiers)));
                }
                return positive ? List.of() : matches;
            });
        }

        public ClassesShouldConjunction callMethod(Class<?> target, String methodName, Class<?>... params) {
            return callMethod(target != null ? target.getName() : null, methodName, params);
        }

        public ClassesShouldConjunction callMethod(String targetClassName, String methodName, Class<?>... params) {
            String ownerName = targetClassName;
            Class<?>[] expected = params != null ? params : new Class<?>[0];
            checks.add(c -> callCheck(c, ownerName, methodName, expected, false));
            return this;
        }

        public ClassesShouldConjunction callConstructor(Class<?> target, Class<?>... params) {
            String ownerName = target != null ? target.getName() : null;
            Class<?>[] expected = params != null ? params : new Class<?>[0];
            checks.add(c -> callCheck(c, ownerName, "<init>", expected, true));
            return this;
        }

        private List<String> callCheck(JavaClass c, String ownerName, String methodName,
                                       Class<?>[] expected, boolean constructor) {
            List<JavaMethodCall> calls = RuleSupport.findCalls(c, ownerName, methodName, expected, constructor);
            List<String> evidence = new ArrayList<>();
            for (JavaMethodCall call : calls) {
                evidence.add(call.describe());
            }
            if (positive) {
                if (!evidence.isEmpty()) return List.of();
                return List.of(RuleSupport.annotate(c, "does not satisfy "
                    + RuleSupport.describeCallRequirement("call", ownerName, methodName, expected, constructor)));
            }
            return evidence;
        }

        public ClassesShouldConjunction beAnnotatedWith(Class<? extends Annotation> annotationType) {
            return beAnnotatedWith(annotationType != null ? annotationType.getName() : null);
        }

        public ClassesShouldConjunction beAnnotatedWith(String annotationName) {
            checks.add(c -> {
                boolean present = c.isAnnotatedWith(annotationName);
                if (positive && !present) {
                    return List.of(RuleSupport.annotate(c, "is not annotated with @" + annotationName));
                }
                if (!positive && present) {
                    return List.of(RuleSupport.annotate(c, "is annotated with @" + annotationName));
                }
                return List.of();
            });
            return this;
        }

        public ClassesShouldConjunction notBeAnnotatedWith(Class<? extends Annotation> annotationType) {
            return notBeAnnotatedWith(annotationType != null ? annotationType.getName() : null);
        }

        public ClassesShouldConjunction notBeAnnotatedWith(String annotationName) {
            checks.add(c -> c.isAnnotatedWith(annotationName)
                ? List.of(RuleSupport.annotate(c, "is annotated with @" + annotationName))
                : List.of());
            return this;
        }

        public ClassesShouldConjunction should(ArchCondition<JavaClass> condition) {
            checks.add(c -> {
                ConditionEvents events = new ConditionEvents();
                condition.check(c, events);
                List<String> failures = new ArrayList<>();
                for (SimpleConditionEvent event : events.getViolations()) {
                    failures.add("Class <" + c.getName() + "> " + event.getMessage());
                }
                return failures;
            });
            return this;
        }

        public ClassesShouldConjunction because(String reason) {
            this.becauseReason = reason;
            return this;
        }

        public ClassesShouldConjunction as(String sentence) {
            this.description = sentence;
            return this;
        }

        @Override
        public void check(JavaClasses classes) {
            List<String> failures = new ArrayList<>();
            for (JavaClass jc : classes) {
                if (RuleSupport.isSkippedTestClass(jc)) {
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
                for (Function<JavaClass, List<String>> check : checks) {
                    List<String> found = check.apply(jc);
                    if (found != null) failures.addAll(found);
                }
            }
            RuleSupport.fail(positive ? "Classes should rule violated" : "No classes should rule violated",
                failures, becauseReason, description);
        }
    }
}
