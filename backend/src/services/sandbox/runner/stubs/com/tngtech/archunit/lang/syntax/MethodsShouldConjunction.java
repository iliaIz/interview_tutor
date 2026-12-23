package com.tngtech.archunit.lang.syntax;

import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.domain.JavaMethod;
import com.tngtech.archunit.core.domain.JavaModifier;
import com.tngtech.archunit.lang.ArchCondition;
import com.tngtech.archunit.lang.ArchRule;
import com.tngtech.archunit.lang.ConditionEvents;
import com.tngtech.archunit.lang.SimpleConditionEvent;
import java.lang.annotation.Annotation;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;
import java.util.function.Predicate;

/** Bytecode-backed method rule DSL (annotation filters, visibility and custom conditions). */
public class MethodsShouldConjunction implements ArchRule {
    private final List<Predicate<JavaMethod>> filters = new ArrayList<>();
    private final List<Function<JavaMethod, List<String>>> conditions = new ArrayList<>();
    private String becauseReason;
    private String description;

    public MethodsShouldConjunction that() { return this; }
    public MethodsShouldConjunction should() { return this; }
    public MethodsShouldConjunction or() { return this; }
    public MethodsShouldConjunction and() { return this; }

    public MethodsShouldConjunction areAnnotatedWith(Class<? extends Annotation> annotationType) {
        return areAnnotatedWith(annotationType != null ? annotationType.getName() : null);
    }

    public MethodsShouldConjunction areAnnotatedWith(String annotationName) {
        filters.add(m -> annotationName != null && m.isAnnotatedWith(annotationName));
        return this;
    }

    public MethodsShouldConjunction areNotAnnotatedWith(Class<? extends Annotation> annotationType) {
        return areNotAnnotatedWith(annotationType != null ? annotationType.getName() : null);
    }

    public MethodsShouldConjunction areNotAnnotatedWith(String annotationName) {
        filters.add(m -> annotationName == null || !m.isAnnotatedWith(annotationName));
        return this;
    }

    public MethodsShouldConjunction bePublic() {
        conditions.add(m -> m.getModifiers().contains(JavaModifier.PUBLIC)
            ? List.of()
            : List.of("Method <" + m.getFullName() + "> must be public"));
        return this;
    }

    public MethodsShouldConjunction beNotPublic() {
        conditions.add(m -> !m.getModifiers().contains(JavaModifier.PUBLIC)
            ? List.of()
            : List.of("Method <" + m.getFullName() + "> must not be public"));
        return this;
    }

    public MethodsShouldConjunction beAnnotatedWith(Class<? extends Annotation> annotationType) {
        return beAnnotatedWith(annotationType != null ? annotationType.getName() : null);
    }

    public MethodsShouldConjunction beAnnotatedWith(String annotationName) {
        conditions.add(m -> m.isAnnotatedWith(annotationName)
            ? List.of()
            : List.of("Method <" + m.getFullName() + "> is not annotated with @" + annotationName));
        return this;
    }

    public MethodsShouldConjunction beNotAnnotatedWith(Class<? extends Annotation> annotationType) {
        return beNotAnnotatedWith(annotationType != null ? annotationType.getName() : null);
    }

    public MethodsShouldConjunction beNotAnnotatedWith(String annotationName) {
        conditions.add(m -> !m.isAnnotatedWith(annotationName)
            ? List.of()
            : List.of("Method <" + m.getFullName() + "> is annotated with @" + annotationName));
        return this;
    }

    public MethodsShouldConjunction should(ArchCondition<JavaMethod> condition) {
        this.conditions.add(m -> {
            ConditionEvents events = new ConditionEvents();
            condition.check(m, events);
            List<String> failures = new ArrayList<>();
            for (SimpleConditionEvent event : events.getViolations()) {
                failures.add(event.getMessage());
            }
            return failures;
        });
        return this;
    }

    public MethodsShouldConjunction because(String reason) {
        this.becauseReason = reason;
        return this;
    }

    public MethodsShouldConjunction as(String sentence) {
        this.description = sentence;
        return this;
    }

    @Override
    public void check(JavaClasses classes) {
        List<String> failures = new ArrayList<>();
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
                for (Function<JavaMethod, List<String>> condition : conditions) {
                    List<String> found = condition.apply(jm);
                    if (found != null) failures.addAll(found);
                }
            }
        }
        RuleSupport.fail("Method rule violated", failures, becauseReason, description);
    }
}
