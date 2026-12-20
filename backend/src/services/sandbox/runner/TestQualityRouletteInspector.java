package com.assessment.sandbox;

import com.sun.source.tree.ExpressionTree;
import com.sun.source.tree.LambdaExpressionTree;
import com.sun.source.tree.LiteralTree;
import com.sun.source.tree.MemberSelectTree;
import com.sun.source.tree.MethodInvocationTree;
import com.sun.source.tree.MethodTree;
import com.sun.source.tree.Tree;
import com.sun.source.util.TreePath;
import com.sun.source.util.TreePathScanner;
import java.util.List;
import java.util.Set;

/**
 * Assertion Roulette rule (Spec 72 §4.1): ASSERTION_ROULETTE (advisory WARNING, zero penalty).
 * Counts independent top-level assertions per test method lacking .as()/.describedAs()
 * or JUnit message arguments; assertAll/assertSoftly and fluent chains count as one.
 */
final class TestQualityRouletteInspector {

    private static final Set<String> SKIP_METHODS = Set.of(
        "ParameterizedTest", "TestFactory", "TestTemplate", "Disabled", "Ignore");

    private TestQualityRouletteInspector() {}

    static void inspect(TestQualityAstSupport support) {
        new Scanner(support).run();
    }

    private static final class Scanner extends TreePathScanner<Void, Void> {
        private final TestQualityAstSupport support;

        Scanner(TestQualityAstSupport support) {
            this.support = support;
        }

        void run() {
            scan(support.unit, null);
        }

        @Override
        public Void visitMethod(MethodTree node, Void p) {
            if (support.isTestMethod(node) && !TestQualityAstSupport.hasAnnotation(node, SKIP_METHODS)
                && node.getBody() != null) {
                inspectMethod(node);
            }
            return super.visitMethod(node, p);
        }

        private void inspectMethod(MethodTree method) {
            TreePath bodyPath = support.pathOf(method.getBody());
            if (bodyPath == null) return;
            final int[] unlabeled = {0};
            final MethodInvocationTree[] first = {null};
            new TreePathScanner<Void, Void>() {
                @Override
                public Void visitMethodInvocation(MethodInvocationTree node, Void p) {
                    String name = TestQualityAstSupport.invocationName(node);
                    if ("assertAll".equals(name) || "assertSoftly".equals(name)) {
                        return null;
                    }
                    if (isOutermostAssertion(node, getCurrentPath())
                        && support.isAssertionInvocation(node)) {
                        if (!hasMessageOrDescription(node, name)) {
                            unlabeled[0]++;
                            if (first[0] == null) first[0] = node;
                        }
                        return null;
                    }
                    return super.visitMethodInvocation(node, p);
                }
            }.scan(bodyPath, null);
            if (unlabeled[0] >= 2 && first[0] != null) {
                support.report("ASSERTION_ROULETTE", first[0],
                    "Test '" + method.getName() + "' has " + unlabeled[0]
                        + " independent assertions without .as()/describedAs() or a JUnit message",
                    "WARNING");
            }
        }

        private boolean isOutermostAssertion(MethodInvocationTree node, TreePath path) {
            TreePath parent = path.getParentPath();
            if (parent != null && parent.getLeaf() instanceof MemberSelectTree ms
                && TestQualityExpressions.unwrap(ms.getExpression()) == node) {
                TreePath gp = parent.getParentPath();
                if (gp != null && gp.getLeaf() instanceof MethodInvocationTree parentInv
                    && support.isAssertionInvocation(parentInv)) {
                    return false;
                }
            }
            return true;
        }

        private boolean hasMessageOrDescription(MethodInvocationTree node, String name) {
            List<MethodInvocationTree> chain = TestQualityExpressions.assertjChain(node);
            if (chain != null && chain.size() >= 2) {
                for (MethodInvocationTree link : chain) {
                    String linkName = TestQualityAstSupport.invocationName(link);
                    if ("as".equals(linkName) || "describedAs".equals(linkName)) return true;
                }
                return false;
            }
            if (name == null || !TestQualityAstSupport.isJunitAssertName(name)) return false;
            List<? extends ExpressionTree> args = node.getArguments();
            int required = requiredArity(name);
            if (args.size() <= required) return false;
            ExpressionTree last = TestQualityExpressions.unwrap(args.get(args.size() - 1));
            if (last instanceof LiteralTree lit && lit.getValue() instanceof String) return true;
            return last instanceof LambdaExpressionTree;
        }

        private int requiredArity(String name) {
            return switch (name) {
                case "assertTrue", "assertFalse", "assertNull", "assertNotNull" -> 1;
                case "assertThrows", "assertDoesNotThrow", "assertInstanceOf", "assertLinesMatch",
                     "assertTimeout", "assertTimeoutPreemptively" -> 2;
                case "assertAll" -> 0;
                default -> 2;
            };
        }
    }
}
