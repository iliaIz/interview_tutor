package com.tngtech.archunit.lang.syntax;

import com.tngtech.archunit.base.PackageMatcher;
import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.domain.JavaField;
import com.tngtech.archunit.core.domain.JavaModifier;
import com.tngtech.archunit.lang.ArchCondition;
import com.tngtech.archunit.lang.ArchRule;
import com.tngtech.archunit.lang.ConditionEvents;
import com.tngtech.archunit.lang.SimpleConditionEvent;
import java.lang.annotation.Annotation;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.function.Function;
import java.util.function.Predicate;

/** Bytecode-backed field rule DSL (field injection, record component immutability, modifiers). */
public class FieldsShouldConjunction implements ArchRule {
    private enum Stage { FIELD_FILTER, OWNER_FILTER, SHOULD }

    private final List<Predicate<JavaField>> fieldFilters = new ArrayList<>();
    private final List<Predicate<JavaClass>> ownerFilters = new ArrayList<>();
    private final List<Function<JavaField, List<String>>> conditions = new ArrayList<>();
    private Stage stage = Stage.FIELD_FILTER;
    private String becauseReason;
    private String description;

    public FieldsShouldConjunction that() {
        this.stage = Stage.FIELD_FILTER;
        return this;
    }

    public FieldsShouldConjunction and() {
        return this;
    }

    public FieldsShouldConjunction areDeclaredInClassesThat() {
        this.stage = Stage.OWNER_FILTER;
        return this;
    }

    public FieldsShouldConjunction should() {
        this.stage = Stage.SHOULD;
        return this;
    }

    public FieldsShouldConjunction andShould() {
        this.stage = Stage.SHOULD;
        return this;
    }

    public FieldsShouldConjunction orShould() {
        this.stage = Stage.SHOULD;
        return this;
    }

    public FieldsShouldConjunction areAnnotatedWith(Class<? extends Annotation> annotationType) {
        return areAnnotatedWith(annotationType != null ? annotationType.getName() : null);
    }

    public FieldsShouldConjunction areAnnotatedWith(String annotationName) {
        if (stage == Stage.OWNER_FILTER) {
            ownerFilters.add(c -> c.isAnnotatedWith(annotationName));
        } else {
            fieldFilters.add(f -> f.isAnnotatedWith(annotationName));
        }
        return this;
    }

    public FieldsShouldConjunction areNotAnnotatedWith(Class<? extends Annotation> annotationType) {
        return areNotAnnotatedWith(annotationType != null ? annotationType.getName() : null);
    }

    public FieldsShouldConjunction areNotAnnotatedWith(String annotationName) {
        if (stage == Stage.OWNER_FILTER) {
            ownerFilters.add(c -> annotationName == null || !c.isAnnotatedWith(annotationName));
        } else {
            fieldFilters.add(f -> annotationName == null || !f.isAnnotatedWith(annotationName));
        }
        return this;
    }

    public FieldsShouldConjunction areRecords() {
        ownerFilters.add(JavaClass::isRecord);
        return this;
    }

    public FieldsShouldConjunction areNotRecords() {
        ownerFilters.add(c -> !c.isRecord());
        return this;
    }

    public FieldsShouldConjunction resideInAPackage(String packageIdentifier) {
        PackageMatcher matcher = PackageMatcher.of(packageIdentifier);
        ownerFilters.add(c -> matcher.matches(c.getPackageName()));
        return this;
    }

    public FieldsShouldConjunction resideInAnyPackage(String... packageIdentifiers) {
        List<PackageMatcher> matchers = new ArrayList<>();
        if (packageIdentifiers != null) {
            for (String id : packageIdentifiers) matchers.add(PackageMatcher.of(id));
        }
        ownerFilters.add(c -> {
            for (PackageMatcher matcher : matchers) {
                if (matcher.matches(c.getPackageName())) return true;
            }
            return false;
        });
        return this;
    }

    public FieldsShouldConjunction haveFullyQualifiedName(String className) {
        ownerFilters.add(c -> c.getName().equals(className));
        return this;
    }

    public FieldsShouldConjunction areStatic() {
        fieldFilters.add(f -> f.getModifiers().contains(JavaModifier.STATIC));
        return this;
    }

    public FieldsShouldConjunction areNotStatic() {
        fieldFilters.add(f -> !f.getModifiers().contains(JavaModifier.STATIC));
        return this;
    }

    public FieldsShouldConjunction arePrivate() {
        fieldFilters.add(f -> f.getModifiers().contains(JavaModifier.PRIVATE));
        return this;
    }

    public FieldsShouldConjunction areFinal() {
        fieldFilters.add(f -> f.getModifiers().contains(JavaModifier.FINAL));
        return this;
    }

    public FieldsShouldConjunction areNotFinal() {
        fieldFilters.add(f -> !f.getModifiers().contains(JavaModifier.FINAL));
        return this;
    }

    public FieldsShouldConjunction beFinal() {
        conditions.add(f -> f.getModifiers().contains(JavaModifier.FINAL)
            ? List.of() : List.of("Field <" + f.getFullName() + "> must be final"));
        return this;
    }

    public FieldsShouldConjunction beNotFinal() {
        conditions.add(f -> !f.getModifiers().contains(JavaModifier.FINAL)
            ? List.of() : List.of("Field <" + f.getFullName() + "> must not be final"));
        return this;
    }

    public FieldsShouldConjunction bePrivate() {
        conditions.add(f -> f.getModifiers().contains(JavaModifier.PRIVATE)
            ? List.of() : List.of("Field <" + f.getFullName() + "> must be private"));
        return this;
    }

    public FieldsShouldConjunction beNotPrivate() {
        conditions.add(f -> !f.getModifiers().contains(JavaModifier.PRIVATE)
            ? List.of() : List.of("Field <" + f.getFullName() + "> must not be private"));
        return this;
    }

    public FieldsShouldConjunction beStatic() {
        conditions.add(f -> f.getModifiers().contains(JavaModifier.STATIC)
            ? List.of() : List.of("Field <" + f.getFullName() + "> must be static"));
        return this;
    }

    public FieldsShouldConjunction beNotStatic() {
        conditions.add(f -> !f.getModifiers().contains(JavaModifier.STATIC)
            ? List.of() : List.of("Field <" + f.getFullName() + "> must not be static"));
        return this;
    }

    public FieldsShouldConjunction bePublic() {
        conditions.add(f -> f.getModifiers().contains(JavaModifier.PUBLIC)
            ? List.of() : List.of("Field <" + f.getFullName() + "> must be public"));
        return this;
    }

    public FieldsShouldConjunction beAnnotatedWith(Class<? extends Annotation> annotationType) {
        return beAnnotatedWith(annotationType != null ? annotationType.getName() : null);
    }

    public FieldsShouldConjunction beAnnotatedWith(String annotationName) {
        conditions.add(f -> f.isAnnotatedWith(annotationName)
            ? List.of() : List.of("Field <" + f.getFullName() + "> is not annotated with @" + annotationName));
        return this;
    }

    public FieldsShouldConjunction beNotAnnotatedWith(Class<? extends Annotation> annotationType) {
        return beNotAnnotatedWith(annotationType != null ? annotationType.getName() : null);
    }

    public FieldsShouldConjunction beNotAnnotatedWith(String annotationName) {
        conditions.add(f -> !f.isAnnotatedWith(annotationName)
            ? List.of() : List.of("Field <" + f.getFullName() + "> is annotated with @" + annotationName));
        return this;
    }

    public FieldsShouldConjunction should(ArchCondition<JavaField> condition) {
        conditions.add(f -> {
            ConditionEvents events = new ConditionEvents();
            condition.check(f, events);
            List<String> failures = new ArrayList<>();
            for (SimpleConditionEvent event : events.getViolations()) {
                failures.add(event.getMessage());
            }
            return failures;
        });
        return this;
    }

    public FieldsShouldConjunction because(String reason) {
        this.becauseReason = reason;
        return this;
    }

    public FieldsShouldConjunction as(String sentence) {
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
            boolean ownerMatches = true;
            for (Predicate<JavaClass> ownerFilter : ownerFilters) {
                if (!ownerFilter.test(jc)) {
                    ownerMatches = false;
                    break;
                }
            }
            if (!ownerMatches) continue;
            for (JavaField field : jc.getFields()) {
                boolean fieldMatches = true;
                for (Predicate<JavaField> fieldFilter : fieldFilters) {
                    if (!fieldFilter.test(field)) {
                        fieldMatches = false;
                        break;
                    }
                }
                if (!fieldMatches) continue;
                for (Function<JavaField, List<String>> condition : conditions) {
                    List<String> found = condition.apply(field);
                    if (found != null) failures.addAll(found);
                }
            }
        }
        RuleSupport.fail("Fields should rule violated", failures, becauseReason, description);
    }
}
