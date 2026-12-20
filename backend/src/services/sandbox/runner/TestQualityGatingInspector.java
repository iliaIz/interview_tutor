package com.assessment.sandbox;

import com.sun.source.tree.DoWhileLoopTree;
import com.sun.source.tree.EnhancedForLoopTree;
import com.sun.source.tree.ExpressionTree;
import com.sun.source.tree.ForLoopTree;
import com.sun.source.tree.IdentifierTree;
import com.sun.source.tree.IfTree;
import com.sun.source.tree.MemberSelectTree;
import com.sun.source.tree.MethodInvocationTree;
import com.sun.source.tree.MethodTree;
import com.sun.source.tree.StatementTree;
import com.sun.source.tree.SwitchTree;
import com.sun.source.tree.Tree;
import com.sun.source.tree.UnaryTree;
import com.sun.source.tree.VariableTree;
import com.sun.source.tree.WhileLoopTree;
import com.sun.source.util.TreePath;
import com.sun.source.util.TreePathScanner;
import com.sun.source.util.TreeScanner;
import javax.lang.model.element.Element;
import javax.lang.model.element.Modifier;
import javax.lang.model.element.TypeElement;
import javax.lang.model.element.VariableElement;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Rotten-green logic rule: CONDITIONAL_OR_LOOP_GATED_ASSERTION (WARNING).
 * Exempts @ParameterizedTest/@TestFactory methods, deterministic static-table loops,
 * and loops over a collection guarded by isNotEmpty()/hasSize().
 */
final class TestQualityGatingInspector {

    private static final Set<String> GATING_EXEMPT_METHODS = Set.of("ParameterizedTest", "TestFactory");
    private static final Set<String> STATIC_TABLE_FACTORIES = Set.of("of", "asList", "range");

    private TestQualityGatingInspector() {}

    static void inspect(TestQualityAstSupport support) {
        new Scanner(support).run();
    }

    private static final class MethodCtx {
        final boolean active;
        final MethodTree tree;

        MethodCtx(boolean active, MethodTree tree) {
            this.active = active;
            this.tree = tree;
        }
    }

    private static final class Scanner extends TreePathScanner<Void, Void> {
        private final TestQualityAstSupport support;
        private final Deque<MethodCtx> methodStack = new ArrayDeque<>();

        Scanner(TestQualityAstSupport support) {
            this.support = support;
        }

        void run() {
            scan(support.unit, null);
        }

        @Override
        public Void visitMethod(MethodTree node, Void p) {
            boolean isTest = support.isTestMethod(node);
            boolean exempt = TestQualityAstSupport.hasAnnotation(node, GATING_EXEMPT_METHODS);
            methodStack.push(new MethodCtx(isTest && !exempt, node));
            try {
                return super.visitMethod(node, p);
            } finally {
                methodStack.pop();
            }
        }

        private MethodCtx currentMethod() {
            return methodStack.isEmpty() ? null : methodStack.peek();
        }

        @Override
        public Void visitMethodInvocation(MethodInvocationTree node, Void p) {
            MethodCtx ctx = currentMethod();
            if (ctx != null && ctx.active && isOutermostAssertion(node) && isGated(getCurrentPath(), ctx)) {
                support.report("CONDITIONAL_OR_LOOP_GATED_ASSERTION", node,
                    "Assertion runs only under a branch or non-deterministic loop (rotten-green logic)",
                    "WARNING");
            }
            return super.visitMethodInvocation(node, p);
        }

        private boolean isOutermostAssertion(MethodInvocationTree node) {
            if (!support.isAssertionInvocation(node)) return false;
            TreePath parent = getCurrentPath().getParentPath();
            if (parent != null && parent.getLeaf() instanceof MemberSelectTree ms
                && TestQualityExpressions.unwrap(ms.getExpression()) == node) {
                TreePath gp = parent.getParentPath();
                if (gp != null && gp.getLeaf() instanceof MethodInvocationTree parentInv) {
                    if (support.isAssertionInvocation(parentInv)) return false;
                    List<MethodInvocationTree> chain = TestQualityExpressions.assertjChain(parentInv);
                    if (chain != null && chain.size() >= 2) return false;
                }
            }
            return true;
        }

        private boolean isGated(TreePath assertionPath, MethodCtx ctx) {
            TreePath path = assertionPath.getParentPath();
            while (path != null) {
                Tree leaf = path.getLeaf();
                if (leaf instanceof MethodTree) return false;
                if (leaf instanceof IfTree || leaf instanceof SwitchTree) return true;
                if (leaf instanceof EnhancedForLoopTree ef) {
                    if (!isDeterministicIterable(ef.getExpression(), Set.of())
                        && !isGuardedLoop(ef.getExpression(), ctx.tree)) {
                        return true;
                    }
                } else if (leaf instanceof ForLoopTree fl) {
                    if (!isDeterministicFor(fl)) return true;
                } else if (leaf instanceof WhileLoopTree || leaf instanceof DoWhileLoopTree) {
                    return true;
                }
                path = path.getParentPath();
            }
            return false;
        }

        private boolean isDeterministicFor(ForLoopTree loop) {
            ExpressionTree condition = loop.getCondition();
            if (condition == null) return false;
            Set<String> loopVars = new HashSet<>();
            for (StatementTree init : loop.getInitializer()) {
                if (init instanceof VariableTree vt && vt.getName() != null) {
                    loopVars.add(vt.getName().toString());
                }
            }
            return isStaticOnlyExpression(condition, loopVars);
        }

        private boolean isDeterministicIterable(ExpressionTree iterable, Set<String> loopVars) {
            if (iterable == null) return false;
            if (containsStaticTableFactory(iterable)) return true;
            return isStaticOnlyExpression(iterable, loopVars);
        }

        private boolean containsStaticTableFactory(Tree root) {
            final boolean[] found = {false};
            new TreeScanner<Void, Void>() {
                @Override
                public Void visitMethodInvocation(MethodInvocationTree node, Void p) {
                    String name = TestQualityAstSupport.invocationName(node);
                    if (name != null && STATIC_TABLE_FACTORIES.contains(name)) {
                        found[0] = true;
                        return null;
                    }
                    return super.visitMethodInvocation(node, p);
                }
            }.scan(root, null);
            return found[0];
        }

        private boolean isStaticOnlyExpression(ExpressionTree expr, Set<String> loopVars) {
            final boolean[] ok = {true};
            new TreeScanner<Void, Void>() {
                @Override
                public Void visitMethodInvocation(MethodInvocationTree node, Void p) {
                    ok[0] = false;
                    return null;
                }

                @Override
                public Void visitNewClass(com.sun.source.tree.NewClassTree node, Void p) {
                    ok[0] = false;
                    return null;
                }

                @Override
                public Void visitIdentifier(IdentifierTree node, Void p) {
                    String name = node.getName().toString();
                    if (loopVars.contains(name)) return null;
                    Element el = support.elementOf(node);
                    if (el instanceof VariableElement ve && ve.getModifiers().contains(Modifier.STATIC)
                        && ve.getModifiers().contains(Modifier.FINAL)) {
                        return null;
                    }
                    if (el instanceof TypeElement) return null;
                    ok[0] = false;
                    return null;
                }

                @Override
                public Void visitMemberSelect(MemberSelectTree node, Void p) {
                    if ("length".equals(node.getIdentifier().toString())) {
                        return scan(node.getExpression(), p);
                    }
                    return super.visitMemberSelect(node, p);
                }
            }.scan(expr, null);
            return ok[0];
        }

        private boolean isGuardedLoop(ExpressionTree iterable, MethodTree method) {
            if (iterable == null || method == null || method.getBody() == null) return false;
            String target = TestQualityExpressions.canonical(iterable);
            Set<String> guarded = new HashSet<>();
            new TreeScanner<Void, Void>() {
                @Override
                public Void visitMethodInvocation(MethodInvocationTree node, Void p) {
                    String name = TestQualityAstSupport.invocationName(node);
                    if (("isNotEmpty".equals(name) || "hasSize".equals(name))) {
                        List<MethodInvocationTree> chain = TestQualityExpressions.assertjChain(node);
                        if (chain != null && chain.size() >= 2 && !chain.get(0).getArguments().isEmpty()) {
                            guarded.add(TestQualityExpressions.canonical(chain.get(0).getArguments().get(0)));
                        }
                    } else if ("assertFalse".equals(name) || "assertTrue".equals(name)) {
                        if (!node.getArguments().isEmpty()) {
                            String receiver = isEmptyReceiver(node.getArguments().get(0));
                            if (receiver != null) guarded.add(receiver);
                        }
                    }
                    return super.visitMethodInvocation(node, p);
                }
            }.scan(method.getBody(), null);
            return guarded.contains(target);
        }

        private String isEmptyReceiver(ExpressionTree arg) {
            ExpressionTree expr = TestQualityExpressions.unwrap(arg);
            if (expr instanceof UnaryTree unary) return isEmptyReceiver(unary.getExpression());
            if (expr instanceof MethodInvocationTree mi) {
                String name = TestQualityAstSupport.invocationName(mi);
                if ("isEmpty".equals(name) && mi.getMethodSelect() instanceof MemberSelectTree ms) {
                    return TestQualityExpressions.canonical(ms.getExpression());
                }
            }
            return null;
        }
    }
}
