package com.assessment.sandbox;

import com.sun.source.tree.ExpressionTree;
import com.sun.source.tree.MemberSelectTree;
import com.sun.source.tree.MethodInvocationTree;
import com.sun.source.tree.Tree;
import com.sun.source.util.TreePathScanner;
import com.sun.source.util.TreeScanner;
import javax.lang.model.type.TypeMirror;
import java.util.List;
import java.util.Set;

/**
 * Sensitive equality rule (Spec 72 §4.1): SENSITIVE_EQUALITY (WARNING).
 * Flags toString() matching inside assertions only when the receiver is a domain type,
 * never String/CharSequence, and never MockMvc jsonPath(...).value(...).
 */
final class TestQualitySensitiveEqualityInspector {

    private static final Set<String> JUNIT_TOSTRING_ASSERTS = Set.of(
        "assertEquals", "assertNotEquals", "assertSame", "assertNotSame", "assertNull", "assertNotNull",
        "assertIterableEquals", "assertArrayEquals");

    private TestQualitySensitiveEqualityInspector() {}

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
        public Void visitMethodInvocation(MethodInvocationTree node, Void p) {
            String name = TestQualityAstSupport.invocationName(node);
            if (name != null) {
                if ("hasToString".equals(name)) inspectHasToString(node);
                else if (JUNIT_TOSTRING_ASSERTS.contains(name) || name.startsWith("assertThat")) {
                    inspectAssertionArguments(node);
                }
            }
            return super.visitMethodInvocation(node, p);
        }

        private void inspectHasToString(MethodInvocationTree node) {
            List<MethodInvocationTree> chain = TestQualityExpressions.assertjChain(node);
            if (chain == null || chain.size() < 2) return;
            MethodInvocationTree root = chain.get(0);
            if (root.getArguments().isEmpty()) return;
            TypeMirror tm = support.typeOf(root.getArguments().get(0));
            if (support.isDomainType(tm)) {
                support.report("SENSITIVE_EQUALITY", node,
                    "hasToString() couples the assertion to toString() formatting of a domain type",
                    "WARNING");
            }
        }

        private void inspectAssertionArguments(MethodInvocationTree node) {
            for (ExpressionTree arg : node.getArguments()) {
                if (containsDomainToString(arg)) {
                    support.report("SENSITIVE_EQUALITY", node,
                        "Assertion matches domain toString() output; assert domain state/fields instead",
                        "WARNING");
                    return;
                }
            }
        }

        private boolean containsDomainToString(Tree root) {
            final boolean[] found = {false};
            new TreeScanner<Void, Void>() {
                @Override
                public Void visitMethodInvocation(MethodInvocationTree inv, Void p) {
                    String name = TestQualityAstSupport.invocationName(inv);
                    if ("toString".equals(name) && inv.getArguments().isEmpty()
                        && inv.getMethodSelect() instanceof MemberSelectTree ms) {
                        TypeMirror tm = support.typeOf(ms.getExpression());
                        if (support.isDomainType(tm)) {
                            found[0] = true;
                            return null;
                        }
                    }
                    return super.visitMethodInvocation(inv, p);
                }
            }.scan(root, null);
            return found[0];
        }
    }
}
