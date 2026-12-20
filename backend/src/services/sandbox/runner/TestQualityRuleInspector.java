package com.assessment.sandbox;

import com.sun.source.tree.AssertTree;
import com.sun.source.tree.CompilationUnitTree;
import com.sun.source.tree.ExpressionTree;
import com.sun.source.tree.IdentifierTree;
import com.sun.source.tree.MemberSelectTree;
import com.sun.source.tree.MethodInvocationTree;
import com.sun.source.tree.Tree;
import com.sun.source.util.SourcePositions;
import com.sun.source.util.TreePath;
import com.sun.source.util.Trees;
import javax.lang.model.element.Element;
import javax.lang.model.element.ExecutableElement;
import javax.lang.model.element.TypeElement;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Evaluates structural test quality rules on javac AST nodes.
 * TestQualityAstScanner owns traversal and test-method facts; this class owns
 * assertion tautology, raw assert and Thread.sleep rule semantics.
 */
final class TestQualityRuleInspector {

    private static final Set<String> SELF_ASSERT_NAMES = Set.of("assertEquals", "assertSame", "assertArrayEquals");
    private static final Set<String> EQUALS_CONTRACT_HINTS = Set.of(
        "equals", "hashcode", "reflexiv", "contract");

    private final CompilationUnitTree unit;
    private final String filePath;
    private final String source;
    private final Trees trees;
    private final SourcePositions positions;
    private final List<TestQualityFinding> findings;

    TestQualityRuleInspector(
        CompilationUnitTree unit, String filePath, String source, Trees trees,
        List<TestQualityFinding> findings
    ) {
        this.unit = unit;
        this.filePath = filePath;
        this.source = source == null ? "" : source;
        this.trees = trees;
        this.positions = trees != null ? trees.getSourcePositions() : null;
        this.findings = findings;
    }

    void inspectAssert(AssertTree node) {
        report("RAW_JAVA_ASSERT", node, "Raw Java 'assert' statement used instead of a test assertion API");
    }

    void inspectInvocation(MethodInvocationTree node, String name, String currentMethodName) {
        if ("sleep".equals(name) && isThreadSleep(node)) {
            report("THREAD_SLEEP", node,
                "Thread.sleep / TimeUnit.sleep makes test timing non-deterministic; use Awaitility or Clock");
            return;
        }
        if (SELF_ASSERT_NAMES.contains(name) && node.getArguments().size() >= 2) {
            inspectEqualityAssertion(node, name, currentMethodName);
            return;
        }
        if ("assertTrue".equals(name) || "assertFalse".equals(name)) {
            inspectBooleanAssert(node, name);
            return;
        }
        if ("assertNull".equals(name) || "assertNotNull".equals(name)) {
            inspectNullAssert(node, name);
            return;
        }
        if ("assertNotEquals".equals(name) || "assertNotSame".equals(name)) {
            inspectNotEqualAssert(node, name);
            return;
        }
        inspectAssertjAssertion(node, name, currentMethodName);
    }

    private void inspectEqualityAssertion(MethodInvocationTree node, String name, String currentMethodName) {
        ExpressionTree a = node.getArguments().get(0);
        ExpressionTree b = node.getArguments().get(1);
        Object ca = constant(a);
        Object cb = constant(b);
        if (TestQualityExpressions.isConstant(ca) && TestQualityExpressions.isConstant(cb)) {
            if (TestQualityExpressions.constantEquals(ca, cb)) {
                report("CONSTANT_TAUTOLOGY", node, "Constant assertion always passes: " + name);
            }
            return;
        }
        if (TestQualityExpressions.sameExpression(a, b) && !isEqualsContractContext(currentMethodName)) {
            report("TAUTOLOGICAL_SELF_ASSERTION", node,
                "Assertion compares expression with itself: " + TestQualityExpressions.canonical(a));
        }
    }

    private void inspectBooleanAssert(MethodInvocationTree node, String name) {
        if (node.getArguments().isEmpty()) return;
        Object c = constant(node.getArguments().get(0));
        if ("assertTrue".equals(name) && Boolean.TRUE.equals(c)) {
            report("CONSTANT_TAUTOLOGY", node, "Constant assertion always passes: assertTrue(true)");
        } else if ("assertFalse".equals(name) && Boolean.FALSE.equals(c)) {
            report("CONSTANT_TAUTOLOGY", node, "Constant assertion always passes: assertFalse(false)");
        }
    }

    private void inspectNullAssert(MethodInvocationTree node, String name) {
        if (node.getArguments().isEmpty()) return;
        Object c = constant(node.getArguments().get(0));
        boolean isNull = c == TestQualityExpressions.NULL_VALUE;
        if ("assertNull".equals(name) && isNull) {
            report("CONSTANT_TAUTOLOGY", node, "Constant assertion always passes: assertNull(null)");
        } else if ("assertNotNull".equals(name)
            && TestQualityExpressions.isConstant(c) && !isNull) {
            report("CONSTANT_TAUTOLOGY", node, "Constant assertion always passes: assertNotNull(constant)");
        }
    }

    private void inspectNotEqualAssert(MethodInvocationTree node, String name) {
        if (node.getArguments().size() < 2) return;
        Object a = constant(node.getArguments().get(0));
        Object b = constant(node.getArguments().get(1));
        if (TestQualityExpressions.isConstant(a) && TestQualityExpressions.isConstant(b)
            && !TestQualityExpressions.constantEquals(a, b)) {
            report("CONSTANT_TAUTOLOGY", node, "Constant assertion always passes: " + name);
        }
    }

    private void inspectAssertjAssertion(MethodInvocationTree node, String name, String currentMethodName) {
        List<MethodInvocationTree> chain = TestQualityExpressions.assertjChain(node);
        if (chain == null || chain.size() < 2) return;
        MethodInvocationTree root = chain.get(0);
        if (root.getArguments().isEmpty()) return;
        ExpressionTree actualExpr = root.getArguments().get(0);
        Object actual = constant(actualExpr);
        if ("isTrue".equals(name) || "isFalse".equals(name)) {
            inspectAssertjBoolean(node, name, actual);
            return;
        }
        if ("isNull".equals(name)) {
            if (actual == TestQualityExpressions.NULL_VALUE) {
                report("CONSTANT_TAUTOLOGY", node,
                    "Constant assertion always passes: assertThat(null).isNull()");
            }
            return;
        }
        if ("isNotNull".equals(name)) {
            if (TestQualityExpressions.isConstant(actual)
                && actual != TestQualityExpressions.NULL_VALUE) {
                report("CONSTANT_TAUTOLOGY", node,
                    "Constant assertion always passes: assertThat(constant).isNotNull()");
            }
            return;
        }
        if ("isEqualTo".equals(name) || "isSameAs".equals(name) || "isEqualByComparingTo".equals(name)) {
            inspectAssertjEquality(node, name, actualExpr, actual, currentMethodName);
        }
    }

    private void inspectAssertjBoolean(MethodInvocationTree node, String name, Object actual) {
        if ("isTrue".equals(name) && Boolean.TRUE.equals(actual)) {
            report("CONSTANT_TAUTOLOGY", node,
                "Constant assertion always passes: assertThat(true).isTrue()");
        } else if ("isFalse".equals(name) && Boolean.FALSE.equals(actual)) {
            report("CONSTANT_TAUTOLOGY", node,
                "Constant assertion always passes: assertThat(false).isFalse()");
        }
    }

    private void inspectAssertjEquality(
        MethodInvocationTree node, String name, ExpressionTree actualExpr,
        Object actual, String currentMethodName
    ) {
        if (node.getArguments().isEmpty()) return;
        ExpressionTree expected = node.getArguments().get(0);
        Object expectedConst = constant(expected);
        if (TestQualityExpressions.isConstant(actual) && TestQualityExpressions.isConstant(expectedConst)) {
            if (TestQualityExpressions.constantEquals(actual, expectedConst)) {
                report("CONSTANT_TAUTOLOGY", node,
                    "Constant assertion always passes: assertThat(constant)." + name);
            }
            return;
        }
        if (TestQualityExpressions.sameExpression(actualExpr, expected)
            && !isEqualsContractContext(currentMethodName)) {
            report("TAUTOLOGICAL_SELF_ASSERTION", node,
                "Assertion compares expression with itself: assertThat("
                    + TestQualityExpressions.canonical(actualExpr) + ")." + name);
        }
    }

    private boolean isEqualsContractContext(String methodName) {
        if (methodName == null) return false;
        String lower = methodName.toLowerCase(Locale.ROOT);
        for (String hint : EQUALS_CONTRACT_HINTS) {
            if (lower.contains(hint)) return true;
        }
        return false;
    }

    private boolean isThreadSleep(MethodInvocationTree node) {
        String owner = resolvedOwner(node);
        if (owner != null) {
            return owner.equals("java.lang.Thread") || owner.equals("java.util.concurrent.TimeUnit");
        }
        ExpressionTree sel = node.getMethodSelect();
        if (!(sel instanceof MemberSelectTree ms)) return false;
        ExpressionTree receiver = TestQualityExpressions.unwrap(ms.getExpression());
        if (receiver instanceof IdentifierTree id && "Thread".equals(id.getName().toString())) return true;
        if (receiver instanceof MemberSelectTree inner) {
            ExpressionTree root = TestQualityExpressions.unwrap(inner.getExpression());
            return root instanceof IdentifierTree id2 && "TimeUnit".equals(id2.getName().toString());
        }
        return false;
    }

    private Object constant(ExpressionTree expr) {
        return TestQualityExpressions.constantValue(expr, unit, trees);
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

    void report(String rule, Tree node, String message) {
        report(rule, node, message, "ERROR");
    }

    void report(String rule, Tree node, String message, String severity) {
        long start = positions != null ? positions.getStartPosition(unit, node) : -1;
        long end = positions != null ? positions.getEndPosition(unit, node) : -1;
        long line = 1;
        long column = 1;
        long endLine = 1;
        try {
            if (unit.getLineMap() != null && start >= 0) {
                line = unit.getLineMap().getLineNumber(start);
                column = unit.getLineMap().getColumnNumber(start);
                endLine = unit.getLineMap().getLineNumber(end > start ? end - 1 : start);
            }
        } catch (Throwable ignored) {}
        findings.add(new TestQualityFinding(
            rule, filePath, line, column, endLine, snippetAt(start), message, severity));
    }

    private String snippetAt(long start) {
        if (start < 0 || start >= source.length()) return "";
        int limit = (int) Math.min(source.length(), start + 160);
        String raw = source.substring((int) start, limit).trim();
        int nl = raw.indexOf('\n');
        if (nl >= 0) raw = raw.substring(0, nl).trim();
        return raw.length() > 160 ? raw.substring(0, 160) : raw;
    }
}
