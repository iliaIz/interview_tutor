package com.assessment.sandbox;

import com.sun.source.tree.AnnotationTree;
import com.sun.source.tree.ArrayTypeTree;
import com.sun.source.tree.ClassTree;
import com.sun.source.tree.CompilationUnitTree;
import com.sun.source.tree.ExpressionTree;
import com.sun.source.tree.IdentifierTree;
import com.sun.source.tree.MemberSelectTree;
import com.sun.source.tree.MethodInvocationTree;
import com.sun.source.tree.MethodTree;
import com.sun.source.tree.ParameterizedTypeTree;
import com.sun.source.tree.Tree;
import com.sun.source.util.TreePath;
import com.sun.source.util.TreeScanner;
import com.sun.source.util.Trees;
import javax.lang.model.element.Element;
import javax.lang.model.element.ElementKind;
import javax.lang.model.element.TypeElement;
import javax.lang.model.type.DeclaredType;
import javax.lang.model.type.TypeKind;
import javax.lang.model.type.TypeMirror;
import javax.lang.model.util.Elements;
import javax.lang.model.util.Types;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Shared javac Trees/Types support for Spec 72 rule-family inspectors.
 * Resolves compiler symbols/types; never inspects raw source text.
 */
final class TestQualityAstSupport {

    static final Set<String> TEST_ANNOTATIONS = Set.of(
        "Test", "ParameterizedTest", "RepeatedTest", "TestFactory", "TestTemplate");
    static final Set<String> DISABLED_ANNOTATIONS = Set.of("Disabled", "Ignore");
    static final Set<String> JUNIT_ASSERT_NAMES = Set.of(
        "assertTrue", "assertFalse", "assertEquals", "assertNotEquals", "assertNull", "assertNotNull",
        "assertSame", "assertNotSame", "assertArrayEquals", "assertThrows", "assertDoesNotThrow",
        "assertAll", "assertIterableEquals", "assertLinesMatch", "assertTimeout",
        "assertTimeoutPreemptively", "assertInstanceOf");
    static final Set<String> ASSERTJ_TERMINALS = Set.of(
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

    private static final Set<String> VALUE_TYPE_NAMES = Set.of(
        "java.lang.String", "java.lang.CharSequence",
        "java.util.List", "java.util.Map", "java.util.Set", "java.util.Collection", "java.lang.Iterable",
        "java.util.Optional", "java.util.OptionalInt", "java.util.OptionalLong", "java.util.OptionalDouble",
        "java.util.stream.Stream");

    final CompilationUnitTree unit;
    final String filePath;
    final String source;
    final Trees trees;
    final Types types;
    final Elements elements;
    final Set<String> productionTypes;
    final Map<String, String> productionTypeKinds;
    final List<TestQualityFinding> findings;
    final TestQualityRuleInspector reporter;

    TestQualityAstSupport(
        CompilationUnitTree unit, String filePath, String source, Trees trees, Types types, Elements elements,
        Set<String> productionTypes, Map<String, String> productionTypeKinds, List<TestQualityFinding> findings
    ) {
        this.unit = unit;
        this.filePath = filePath;
        this.source = source == null ? "" : source;
        this.trees = trees;
        this.types = types;
        this.elements = elements;
        this.productionTypes = productionTypes == null ? Set.of() : productionTypes;
        this.productionTypeKinds = productionTypeKinds == null ? Map.of() : productionTypeKinds;
        this.findings = findings;
        this.reporter = new TestQualityRuleInspector(unit, filePath, this.source, trees, findings);
    }

    void report(String rule, Tree node, String message, String severity) {
        reporter.report(rule, node, message, severity);
    }

    static String invocationName(MethodInvocationTree inv) {
        return TestQualityExpressions.invocationName(inv);
    }

    static String simpleAnnotationName(AnnotationTree ann) {
        if (ann == null) return "";
        Tree type = ann.getAnnotationType();
        if (type instanceof IdentifierTree id) return id.getName().toString();
        if (type instanceof MemberSelectTree ms) return ms.getIdentifier().toString();
        return type != null ? type.toString() : "";
    }

    static boolean hasAnnotation(MethodTree method, Set<String> names) {
        if (method == null || method.getModifiers() == null) return false;
        for (AnnotationTree ann : method.getModifiers().getAnnotations()) {
            if (names.contains(simpleAnnotationName(ann))) return true;
        }
        return false;
    }

    static boolean isTestMethod(MethodTree method) {
        return hasAnnotation(method, TEST_ANNOTATIONS);
    }

    static String lastIdentifierText(Tree tree) {
        if (tree == null) return "";
        if (tree instanceof IdentifierTree id) return id.getName().toString();
        if (tree instanceof MemberSelectTree ms) return ms.getIdentifier().toString();
        if (tree instanceof ParameterizedTypeTree pt) return lastIdentifierText(pt.getType());
        if (tree instanceof ArrayTypeTree at) return lastIdentifierText(at.getType());
        String text = tree.toString();
        int dot = text.lastIndexOf('.');
        return dot >= 0 ? text.substring(dot + 1) : text;
    }

    TreePath pathOf(Tree tree) {
        try {
            return TreePath.getPath(unit, tree);
        } catch (Throwable ignored) {
            return null;
        }
    }

    Element elementOf(Tree tree) {
        if (trees == null) return null;
        try {
            TreePath path = pathOf(tree);
            return path != null ? trees.getElement(path) : null;
        } catch (Throwable ignored) {
            return null;
        }
    }

    TypeMirror typeOf(Tree tree) {
        if (trees == null || tree == null) return null;
        try {
            TreePath path = pathOf(tree);
            return path != null ? trees.getTypeMirror(path) : null;
        } catch (Throwable ignored) {
            return null;
        }
    }

    static TypeElement typeElementOf(TypeMirror tm) {
        if (tm instanceof DeclaredType dt && dt.asElement() instanceof TypeElement te) return te;
        return null;
    }

    String qualifiedName(TypeMirror tm) {
        TypeElement te = typeElementOf(tm);
        if (te != null) return te.getQualifiedName().toString();
        try {
            if (types != null && tm != null) {
                TypeMirror erased = types.erasure(tm);
                if (erased instanceof DeclaredType dt && dt.asElement() instanceof TypeElement ete) {
                    return ete.getQualifiedName().toString();
                }
            }
        } catch (Throwable ignored) {}
        return null;
    }

    boolean isAssignableTo(TypeMirror tm, String targetFqn) {
        if (tm == null || types == null || elements == null) return false;
        try {
            TypeElement target = elements.getTypeElement(targetFqn);
            if (target == null) return false;
            return types.isAssignable(types.erasure(tm), types.erasure(target.asType()));
        } catch (Throwable ignored) {
            return false;
        }
    }

    boolean isStringLike(TypeMirror tm) {
        if (tm == null) return false;
        if (tm.getKind() != TypeKind.DECLARED && tm.getKind() != TypeKind.ERROR) return false;
        String qn = qualifiedName(tm);
        if ("java.lang.String".equals(qn) || "java.lang.CharSequence".equals(qn)) return true;
        return isAssignableTo(tm, "java.lang.CharSequence") || isAssignableTo(tm, "java.lang.String");
    }

    boolean isValueOrCollectionType(TypeMirror tm) {
        if (tm == null) return false;
        if (tm.getKind() != TypeKind.DECLARED && tm.getKind() != TypeKind.ERROR) return false;
        TypeElement te = typeElementOf(tm);
        if (te != null && te.getKind() == ElementKind.RECORD) return true;
        String qn = qualifiedName(tm);
        if (qn == null) return false;
        if (qn.startsWith("java.time.")) return true;
        if (VALUE_TYPE_NAMES.contains(qn)) return true;
        return isAssignableTo(tm, "java.util.Collection")
            || isAssignableTo(tm, "java.util.Map")
            || isAssignableTo(tm, "java.lang.Iterable")
            || isAssignableTo(tm, "java.util.stream.BaseStream");
    }

    boolean isDomainType(TypeMirror tm) {
        if (tm == null || (tm.getKind() != TypeKind.DECLARED && tm.getKind() != TypeKind.ERROR)) return false;
        TypeElement te = typeElementOf(tm);
        if (te == null) return false;
        String qn = te.getQualifiedName().toString();
        if (qn.startsWith("java.") || qn.startsWith("javax.")) return false;
        boolean record = te.getKind() == ElementKind.RECORD;
        if (isStringLike(tm) || (!record && isValueOrCollectionType(tm))) return false;
        return productionTypes.contains(qn) || productionTypes.contains(te.getSimpleName().toString());
    }

    boolean isProductionClassType(TypeMirror tm) {
        TypeElement te = typeElementOf(tm);
        if (te == null) return false;
        String qn = te.getQualifiedName().toString();
        String kind = productionTypeKinds.get(qn);
        if (kind == null) kind = productionTypeKinds.get(te.getSimpleName().toString());
        if (kind == null) return false;
        return "CLASS".equals(kind) || "ENUM".equals(kind) || "RECORD".equals(kind);
    }

    static boolean isJunitAssertName(String name) {
        return name != null && JUNIT_ASSERT_NAMES.contains(name);
    }

    boolean isAssertionInvocation(MethodInvocationTree node) {
        String name = invocationName(node);
        if (name == null) return false;
        if (JUNIT_ASSERT_NAMES.contains(name)) return true;
        if ("fail".equals(name) || "assertSoftly".equals(name) || "assertAll".equals(name)) return true;
        if (name.startsWith("assertThat")) return true;
        if (ASSERTJ_TERMINALS.contains(name)) {
            List<MethodInvocationTree> chain = TestQualityExpressions.assertjChain(node);
            return chain != null && chain.size() >= 2;
        }
        return false;
    }

    static boolean isMockitoInvocation(MethodInvocationTree node, String name) {
        if (node == null || name == null) return false;
        ExpressionTree sel = node.getMethodSelect();
        if (sel instanceof IdentifierTree) return true;
        if (sel instanceof MemberSelectTree ms) {
            String receiver = ms.getExpression().toString();
            return receiver.equals("Mockito") || receiver.endsWith(".Mockito")
                || receiver.equals("BDDMockito") || receiver.endsWith(".BDDMockito")
                || receiver.equals("MockitoAnnotations");
        }
        return false;
    }

    boolean containsAssertion(Tree root) {
        return containsMatchingInvocation(root, true);
    }

    boolean containsFailCall(Tree root) {
        return containsMatchingInvocation(root, false);
    }

    private boolean containsMatchingInvocation(Tree root, boolean assertion) {
        if (root == null) return false;
        final boolean[] found = {false};
        new TreeScanner<Void, Void>() {
            @Override
            public Void visitClass(ClassTree node, Void p) {
                return null;
            }

            @Override
            public Void visitMethodInvocation(MethodInvocationTree node, Void p) {
                if (assertion) {
                    if (isAssertionInvocation(node)) {
                        found[0] = true;
                        return null;
                    }
                } else if ("fail".equals(invocationName(node))) {
                    found[0] = true;
                    return null;
                }
                return super.visitMethodInvocation(node, p);
            }
        }.scan(root, null);
        return found[0];
    }

    boolean containsInvocationNamed(Tree root, Set<String> names) {
        if (root == null) return false;
        final boolean[] found = {false};
        new TreeScanner<Void, Void>() {
            @Override
            public Void visitClass(ClassTree node, Void p) {
                return null;
            }

            @Override
            public Void visitMethodInvocation(MethodInvocationTree node, Void p) {
                String name = invocationName(node);
                if (name != null && names.contains(name)) {
                    found[0] = true;
                    return null;
                }
                return super.visitMethodInvocation(node, p);
            }
        }.scan(root, null);
        return found[0];
    }

    boolean containsAwaitilityUntil(Tree root) {
        if (root == null) return false;
        final boolean[] found = {false};
        new TreeScanner<Void, Void>() {
            @Override
            public Void visitClass(ClassTree node, Void p) {
                return null;
            }

            @Override
            public Void visitMethodInvocation(MethodInvocationTree node, Void p) {
                String name = invocationName(node);
                if ("until".equals(name) && TestQualityExpressions.chainContains(node, "await")) {
                    found[0] = true;
                    return null;
                }
                if ("await".equals(name)) {
                    found[0] = true;
                    return null;
                }
                return super.visitMethodInvocation(node, p);
            }
        }.scan(root, null);
        return found[0];
    }
}
