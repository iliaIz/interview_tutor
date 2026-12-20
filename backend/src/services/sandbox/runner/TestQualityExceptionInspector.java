package com.assessment.sandbox;

import com.sun.source.tree.BlockTree;
import com.sun.source.tree.CatchTree;
import com.sun.source.tree.ClassTree;
import com.sun.source.tree.ExpressionTree;
import com.sun.source.tree.LambdaExpressionTree;
import com.sun.source.tree.MemberSelectTree;
import com.sun.source.tree.MethodInvocationTree;
import com.sun.source.tree.MethodTree;
import com.sun.source.tree.StatementTree;
import com.sun.source.tree.Tree;
import com.sun.source.tree.TryTree;
import com.sun.source.tree.VariableTree;
import com.sun.source.util.TreePath;
import com.sun.source.util.TreePathScanner;
import javax.lang.model.type.TypeMirror;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.Set;

/**
 * Exception-handling rule family (Spec 72 §4.1):
 * UNGUARDED_TRY_CATCH, ASSERTION_FAILURE_IGNORED (ERROR),
 * OVERBROAD_EXCEPTION_ORACLE, ASSERT_THROWS_MULTIPLE_STATEMENTS (WARNING).
 */
final class TestQualityExceptionInspector {

    private static final Set<String> BROAD_EXCEPTIONS = Set.of("Exception", "RuntimeException", "Throwable");
    private static final Set<String> EXECUTOR_METHODS = Set.of(
        "submit", "execute", "run", "schedule", "runAsync", "supplyAsync", "start");

    private TestQualityExceptionInspector() {}

    static void inspect(TestQualityAstSupport support) {
        new Scanner(support).run();
    }

    private static final class Scanner extends TreePathScanner<Void, Void> {
        private final TestQualityAstSupport support;
        private final Deque<Boolean> testMethodStack = new ArrayDeque<>();

        Scanner(TestQualityAstSupport support) {
            this.support = support;
        }

        void run() {
            scan(support.unit, null);
        }

        @Override
        public Void visitMethod(MethodTree node, Void p) {
            testMethodStack.push(support.isTestMethod(node));
            try {
                return super.visitMethod(node, p);
            } finally {
                testMethodStack.pop();
            }
        }

        private boolean inTestMethod() {
            return !testMethodStack.isEmpty() && Boolean.TRUE.equals(testMethodStack.peek());
        }

        @Override
        public Void visitTry(TryTree node, Void p) {
            if (inTestMethod()) inspectTry(node);
            return super.visitTry(node, p);
        }

        private void inspectTry(TryTree node) {
            List<? extends CatchTree> catches = node.getCatches();
            if (catches.isEmpty()) return;
            if (isInsideExecutorWorkerLambda()) return;

            boolean tryHasAssertion = support.containsAssertion(node.getBlock());
            CatchTree failureCatch = null;
            boolean allAssertionError = true;
            boolean catchesFail = false;
            for (CatchTree c : catches) {
                String type = catchTypeName(c);
                if (isFailureCatchType(type)) failureCatch = c;
                if (!"AssertionError".equals(type)) allAssertionError = false;
                if (support.containsFailCall(c.getBlock())) catchesFail = true;
            }
            if (tryHasAssertion && failureCatch != null) {
                support.report("ASSERTION_FAILURE_IGNORED", failureCatch,
                    "Catch block swallows assertion failure (Throwable/Error/AssertionError); rethrow or fail() instead",
                    "ERROR");
                return;
            }
            // Approved observational idiom: awaiting a condition where timeout raises AssertionError and
            // the boolean outcome is asserted afterwards.
            if (allAssertionError && !tryHasAssertion
                && support.containsAwaitilityUntil(node.getBlock())) {
                return;
            }
            boolean guardedByFail = support.containsFailCall(node.getBlock()) || catchesFail;
            if (!guardedByFail) {
                support.report("UNGUARDED_TRY_CATCH", node,
                    "try/catch without fail() silently swallows exceptions in a test; assert the failure or use assertThrows",
                    "ERROR");
            }
        }

        private String catchTypeName(CatchTree c) {
            Tree typeTree = c.getParameter() != null ? c.getParameter().getType() : null;
            String simple = TestQualityAstSupport.lastIdentifierText(typeTree);
            TypeMirror tm = support.typeOf(typeTree);
            String qn = support.qualifiedName(tm);
            if (qn != null) {
                if ("java.lang.AssertionError".equals(qn)) return "AssertionError";
                if ("java.lang.Throwable".equals(qn)) return "Throwable";
                if ("java.lang.Error".equals(qn)) return "Error";
                if (qn.contains("AssertionError")) return "AssertionError";
            }
            return simple;
        }

        private boolean isFailureCatchType(String type) {
            if (type == null) return false;
            String[] parts = type.split("[^A-Za-z0-9_$]+");
            for (String part : parts) {
                String simple = part.contains(".") ? part.substring(part.lastIndexOf('.') + 1) : part;
                if ("Throwable".equals(simple) || "Error".equals(simple) || "AssertionError".equals(simple)) {
                    return true;
                }
            }
            return false;
        }

        private boolean isInsideExecutorWorkerLambda() {
            TreePath path = getCurrentPath();
            while (path != null) {
                Tree leaf = path.getLeaf();
                if (leaf instanceof LambdaExpressionTree) {
                    TreePath parent = path.getParentPath();
                    if (parent != null && parent.getLeaf() instanceof MethodInvocationTree mi) {
                        String name = TestQualityAstSupport.invocationName(mi);
                        return name != null && EXECUTOR_METHODS.contains(name);
                    }
                    if (parent != null && parent.getLeaf() instanceof VariableTree) {
                        TypeMirror tm = null;
                        javax.lang.model.element.Element el = support.elementOf(parent.getLeaf());
                        if (el instanceof javax.lang.model.element.VariableElement ve) {
                            tm = ve.asType();
                        }
                        if (tm == null) tm = support.typeOf(parent.getLeaf());
                        String qn = tm != null ? support.qualifiedName(tm) : null;
                        if (qn != null && (qn.equals("java.lang.Runnable")
                            || qn.equals("java.util.concurrent.Callable"))) {
                            return true;
                        }
                    }
                    return false;
                }
                if (leaf instanceof ClassTree) return false;
                path = path.getParentPath();
            }
            return false;
        }

        @Override
        public Void visitMethodInvocation(MethodInvocationTree node, Void p) {
            String name = TestQualityAstSupport.invocationName(node);
            if ("assertThrows".equals(name)) {
                List<? extends ExpressionTree> args = node.getArguments();
                if (!args.isEmpty()) {
                    String thrownType = classLiteralName(args.get(0));
                    if (thrownType != null && BROAD_EXCEPTIONS.contains(thrownType)) {
                        support.report("OVERBROAD_EXCEPTION_ORACLE", node,
                            "assertThrows(" + thrownType + ".class, ...) accepts any subtype; assert the exact exception type",
                            "WARNING");
                    }
                }
                if (args.size() >= 2 && isMultiStatementLambda(args.get(1))) {
                    support.report("ASSERT_THROWS_MULTIPLE_STATEMENTS", node,
                        "assertThrows lambda has multiple statements; isolate the single throwing invocation",
                        "WARNING");
                }
            } else if ("assertThatThrownBy".equals(name) || "assertThatCode".equals(name)) {
                List<? extends ExpressionTree> args = node.getArguments();
                if (!args.isEmpty() && isMultiStatementLambda(args.get(0))) {
                    support.report("ASSERT_THROWS_MULTIPLE_STATEMENTS", node,
                        name + " lambda has multiple statements; isolate the single throwing invocation",
                        "WARNING");
                }
            }
            return super.visitMethodInvocation(node, p);
        }

        private String classLiteralName(ExpressionTree arg) {
            ExpressionTree expr = TestQualityExpressions.unwrap(arg);
            if (expr instanceof MemberSelectTree ms && "class".equals(ms.getIdentifier().toString())) {
                return TestQualityAstSupport.lastIdentifierText(ms.getExpression());
            }
            return null;
        }

        private boolean isMultiStatementLambda(ExpressionTree arg) {
            ExpressionTree expr = TestQualityExpressions.unwrap(arg);
            if (!(expr instanceof LambdaExpressionTree lambda)) return false;
            Tree body = lambda.getBody();
            if (!(body instanceof BlockTree block)) return false;
            int count = 0;
            for (StatementTree stmt : block.getStatements()) {
                if (stmt.getKind() != Tree.Kind.EMPTY_STATEMENT) count++;
            }
            return count > 1;
        }
    }
}
