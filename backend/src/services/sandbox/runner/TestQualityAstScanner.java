package com.assessment.sandbox;

import com.sun.source.tree.AnnotationTree;
import com.sun.source.tree.AssertTree;
import com.sun.source.tree.ClassTree;
import com.sun.source.tree.CompilationUnitTree;
import com.sun.source.tree.ExpressionTree;
import com.sun.source.tree.IdentifierTree;
import com.sun.source.tree.MemberSelectTree;
import com.sun.source.tree.MethodInvocationTree;
import com.sun.source.tree.MethodTree;
import com.sun.source.util.TreePath;
import com.sun.source.util.TreePathScanner;
import com.sun.source.util.Trees;
import javax.lang.model.element.Element;
import javax.lang.model.element.ExecutableElement;
import javax.lang.model.element.TypeElement;
import javax.lang.model.util.Elements;
import javax.lang.model.util.Types;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Compiler-grade AST scanner for structural test quality rules (Spec 72 §4.1).
 * Owns traversal, test-method facts, and UNKNOWN_TEST / DISABLED_TEST aggregation.
 * Rule semantics live in TestQualityRuleInspector over javac Trees/TreePathScanner.
 */
final class TestQualityAstScanner {

    private static final Set<String> TEST_ANNOTATIONS = Set.of(
        "Test", "ParameterizedTest", "RepeatedTest", "TestFactory", "TestTemplate");
    private static final Set<String> DISABLED_ANNOTATIONS = Set.of("Disabled", "Ignore");
    private static final Set<String> JUNIT_ASSERT_NAMES = Set.of(
        "assertTrue", "assertFalse", "assertEquals", "assertNotEquals", "assertNull", "assertNotNull",
        "assertSame", "assertNotSame", "assertArrayEquals", "assertThrows", "assertDoesNotThrow",
        "assertAll", "assertIterableEquals", "assertLinesMatch", "assertTimeout",
        "assertTimeoutPreemptively", "assertInstanceOf");
    private static final Set<String> MOCKITO_VERIFY_NAMES = Set.of(
        "verify", "verifyNoInteractions", "verifyNoMoreInteractions", "verifyZeroInteractions");
    private static final Set<String> ASSERTJ_TERMINALS = Set.of(
        "isEqualTo", "isNotEqualTo", "isSameAs", "isNotSameAs", "isNull", "isNotNull", "isTrue", "isFalse",
        "isInstanceOf", "isExactlyInstanceOf", "isInstanceOfAny", "isNotInstanceOf", "isEqualByComparingTo",
        "isCloseTo", "isZero", "isPositive", "isNegative", "isGreaterThan", "isGreaterThanOrEqualTo",
        "isLessThan", "isLessThanOrEqualTo", "contains", "containsExactly", "containsExactlyInAnyOrder",
        "containsEntry", "containsKey", "containsValue", "doesNotContain", "doesNotContainKey",
        "doesNotContainEntry", "startsWith", "endsWith", "isEmpty", "isNotEmpty", "isNotBlank", "isBlank",
        "hasSize", "hasMessage", "hasMessageContaining", "hasMessageStartingWith", "hasMessageEndingWith",
        "hasNoCause", "hasCauseInstanceOf", "hasRootCauseInstanceOf", "hasRootCauseMessage",
        "doesNotThrowAnyException", "isIn", "isNotIn", "allMatch", "anyMatch", "noneMatch",
        "satisfies", "matches", "isEqualToIgnoringWhitespace", "isEqualToComparingFieldByField",
        "hasToString", "doesNotHaveToString");

    private TestQualityAstScanner() {}

    static List<TestQualityFinding> scan(
        CompilationUnitTree unit, String filePath, String source, Trees trees,
        Types types, Elements elements, Set<String> productionTypes, Map<String, String> productionTypeKinds
    ) {
        List<TestQualityFinding> findings = new ArrayList<>();
        if (unit == null) return findings;
        new Scanner(unit, filePath, source == null ? "" : source, trees, types, elements,
            productionTypes, productionTypeKinds, isTestUnit(unit, filePath), findings).run();
        return findings;
    }

    /**
     * A compilation unit is a test unit when its path matches test conventions OR it declares
     * any JUnit test annotation. NestedTestExecutor executes @Test methods regardless of path,
     * so path-only classification would let tests in production-looking files bypass Gate 2.
     */
    static boolean isTestUnit(CompilationUnitTree unit, String path) {
        if (isTestFile(path)) return true;
        if (unit == null) return false;
        final boolean[] found = {false};
        new TreePathScanner<Void, Void>() {
            @Override
            public Void visitMethod(MethodTree node, Void p) {
                for (AnnotationTree ann : node.getModifiers().getAnnotations()) {
                    if (TEST_ANNOTATIONS.contains(simpleAnnotationName(ann))) {
                        found[0] = true;
                        return null;
                    }
                }
                return super.visitMethod(node, p);
            }
        }.scan(unit, null);
        return found[0];
    }

    static boolean isTestFile(String path) {
        if (path == null) return false;
        String normalized = path.replace('\\', '/');
        if (normalized.contains("src/test/java/")) return true;
        int slash = normalized.lastIndexOf('/');
        String name = slash >= 0 ? normalized.substring(slash + 1) : normalized;
        return name.endsWith("Test.java") || name.endsWith("Tests.java")
            || name.endsWith("IT.java") || name.endsWith("Spec.java");
    }

    private static final class MethodFact {
        final String name;
        final boolean isTest;
        final boolean disabledByAnnotation;
        final MethodTree tree;
        final List<ClassTree> enclosingClasses;
        final Set<String> calledMethods = new HashSet<>();
        boolean hasVerification;
        boolean disabledByClass;

        MethodFact(String name, boolean isTest, boolean disabled, MethodTree tree, List<ClassTree> classes) {
            this.name = name;
            this.isTest = isTest;
            this.disabledByAnnotation = disabled;
            this.tree = tree;
            this.enclosingClasses = classes;
        }

        boolean isDisabled() {
            return disabledByAnnotation || disabledByClass;
        }
    }

    private static final class DisabledClassSite {
        final ClassTree classTree;
        final AnnotationTree annotation;

        DisabledClassSite(ClassTree classTree, AnnotationTree annotation) {
            this.classTree = classTree;
            this.annotation = annotation;
        }
    }

    private static final class Scanner extends TreePathScanner<Void, Void> {
        private final CompilationUnitTree unit;
        private final String filePath;
        private final String source;
        private final Trees trees;
        private final Types types;
        private final Elements elements;
        private final Set<String> productionTypes;
        private final Map<String, String> productionTypeKinds;
        private final boolean testFile;
        private final TestQualityRuleInspector inspector;
        private final List<TestQualityFinding> findings;
        private final List<MethodFact> methods = new ArrayList<>();
        private final List<DisabledClassSite> classDisabledSites = new ArrayList<>();
        private final Deque<MethodFact> methodStack = new ArrayDeque<>();
        private final Deque<ClassTree> classStack = new ArrayDeque<>();

        Scanner(
            CompilationUnitTree unit, String filePath, String source, Trees trees,
            Types types, Elements elements, Set<String> productionTypes,
            Map<String, String> productionTypeKinds, boolean testFile, List<TestQualityFinding> findings
        ) {
            this.unit = unit;
            this.filePath = filePath;
            this.source = source;
            this.trees = trees;
            this.types = types;
            this.elements = elements;
            this.productionTypes = productionTypes;
            this.productionTypeKinds = productionTypeKinds;
            this.testFile = testFile;
            this.findings = findings;
            this.inspector = new TestQualityRuleInspector(unit, filePath, source, trees, findings);
        }

        void run() {
            scan(unit, null);
            if (testFile) inspectRuleFamilies();
            for (DisabledClassSite site : classDisabledSites) {
                boolean reported = false;
                for (MethodFact fact : methods) {
                    if (fact.isTest && fact.enclosingClasses.contains(site.classTree)) {
                        fact.disabledByClass = true;
                        if (!reported) {
                            inspector.report("DISABLED_TEST", site.annotation,
                                "Disabled test class annotation '@" + simpleAnnotationName(site.annotation) + "'");
                            reported = true;
                        }
                    }
                }
            }
            propagateHelperVerification();
            for (MethodFact fact : methods) {
                if (!testFile || !fact.isTest || fact.isDisabled()) continue;
                if (!fact.hasVerification) {
                    com.sun.source.tree.Tree location =
                        fact.tree.getReturnType() != null ? fact.tree.getReturnType() : fact.tree;
                    inspector.report("UNKNOWN_TEST", location,
                        "Test '" + fact.name + "' has no recognized assertion or verification");
                }
            }
        }

        private void inspectRuleFamilies() {
            TestQualityAstSupport support = new TestQualityAstSupport(
                unit, filePath, source, trees, types, elements, productionTypes, productionTypeKinds, findings);
            TestQualityExceptionInspector.inspect(support);
            TestQualityMockingInspector.inspect(support);
            TestQualityGatingInspector.inspect(support);
            TestQualitySensitiveEqualityInspector.inspect(support);
            TestQualityRouletteInspector.inspect(support);
        }

        private void propagateHelperVerification() {
            Map<String, List<MethodFact>> byName = new HashMap<>();
            for (MethodFact fact : methods) {
                byName.computeIfAbsent(fact.name, k -> new ArrayList<>()).add(fact);
            }
            for (int round = 0; round < 2; round++) {
                for (MethodFact fact : methods) {
                    if (fact.hasVerification) continue;
                    for (String called : fact.calledMethods) {
                        List<MethodFact> targets = byName.get(called);
                        if (targets == null) continue;
                        for (MethodFact target : targets) {
                            if (target != fact && target.hasVerification) {
                                fact.hasVerification = true;
                                break;
                            }
                        }
                        if (fact.hasVerification) break;
                    }
                }
            }
        }

        @Override
        public Void visitClass(ClassTree node, Void p) {
            if (testFile) {
                for (AnnotationTree ann : node.getModifiers().getAnnotations()) {
                    if (DISABLED_ANNOTATIONS.contains(simpleAnnotationName(ann))) {
                        classDisabledSites.add(new DisabledClassSite(node, ann));
                    }
                }
            }
            classStack.push(node);
            try {
                return super.visitClass(node, p);
            } finally {
                classStack.pop();
            }
        }

        @Override
        public Void visitMethod(MethodTree node, Void p) {
            List<? extends AnnotationTree> anns = node.getModifiers().getAnnotations();
            boolean isTest = false;
            AnnotationTree disabledAnn = null;
            for (AnnotationTree ann : anns) {
                String n = simpleAnnotationName(ann);
                if (TEST_ANNOTATIONS.contains(n)) isTest = true;
                if (DISABLED_ANNOTATIONS.contains(n)) disabledAnn = ann;
            }
            MethodFact fact = new MethodFact(
                node.getName().toString(), isTest, disabledAnn != null, node, new ArrayList<>(classStack));
            methods.add(fact);
            if (testFile && isTest && disabledAnn != null) {
                inspector.report("DISABLED_TEST", disabledAnn,
                    "Disabled test method '@" + simpleAnnotationName(disabledAnn) + "'");
            }
            methodStack.push(fact);
            try {
                return super.visitMethod(node, p);
            } finally {
                methodStack.pop();
            }
        }

        @Override
        public Void visitAssert(AssertTree node, Void p) {
            if (testFile) inspector.inspectAssert(node);
            return super.visitAssert(node, p);
        }

        @Override
        public Void visitMethodInvocation(MethodInvocationTree node, Void p) {
            String name = TestQualityExpressions.invocationName(node);
            if (name != null) {
                MethodFact current = methodStack.peek();
                if (current != null) {
                    current.calledMethods.add(name);
                    if (isVerification(name, node)) current.hasVerification = true;
                }
                if (testFile) inspector.inspectInvocation(node, name, current != null ? current.name : null);
            }
            return super.visitMethodInvocation(node, p);
        }

        private boolean isVerification(String name, MethodInvocationTree node) {
            if (JUNIT_ASSERT_NAMES.contains(name)) return true;
            if ("assertThat".equals(name)) return false;
            if (name.startsWith("assertThat")) return true;
            if ("assertSoftly".equals(name)) return true;
            if ("fail".equals(name)) {
                String owner = resolvedOwner(node);
                return owner == null || owner.equals("org.junit.jupiter.api.Assertions")
                    || owner.equals("org.junit.Assert");
            }
            if (MOCKITO_VERIFY_NAMES.contains(name)) return true;
            if ("should".equals(name)) return TestQualityExpressions.chainContains(node.getMethodSelect(), "then");
            if (name.startsWith("until")) {
                return TestQualityExpressions.chainContains(node, "await")
                    || ownerStartsWith(node, "org.awaitility");
            }
            if ("andExpect".equals(name) || "andExpectAll".equals(name)) return true;
            if ("check".equals(name)) {
                return ownerStartsWith(node, "com.tngtech.archunit")
                    || TestQualityExpressions.chainContains(node, "should");
            }
            if (ASSERTJ_TERMINALS.contains(name)) {
                List<MethodInvocationTree> chain = TestQualityExpressions.assertjChain(node);
                return chain != null && chain.size() >= 2;
            }
            return false;
        }

        private String resolvedOwner(MethodInvocationTree node) {
            if (trees == null) return null;
            try {
                TreePath path = TreePath.getPath(unit, node);
                if (path == null) return null;
                Element el = trees.getElement(path);
                if (!(el instanceof ExecutableElement ee)) return null;
                Element owner = ee.getEnclosingElement();
                if (owner instanceof TypeElement te) return te.getQualifiedName().toString();
                return owner != null ? owner.toString() : null;
            } catch (Throwable ignored) {
                return null;
            }
        }

        private boolean ownerStartsWith(MethodInvocationTree node, String prefix) {
            String owner = resolvedOwner(node);
            return owner != null && (owner.equals(prefix) || owner.startsWith(prefix + "."));
        }
    }

    private static String simpleAnnotationName(AnnotationTree ann) {
        if (ann == null) return "";
        com.sun.source.tree.Tree type = ann.getAnnotationType();
        if (type instanceof IdentifierTree id) return id.getName().toString();
        if (type instanceof MemberSelectTree ms) return ms.getIdentifier().toString();
        return type != null ? type.toString() : "";
    }
}
