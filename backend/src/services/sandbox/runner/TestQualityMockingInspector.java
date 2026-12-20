package com.assessment.sandbox;

import com.sun.source.tree.AnnotationTree;
import com.sun.source.tree.ExpressionTree;
import com.sun.source.tree.IdentifierTree;
import com.sun.source.tree.MemberSelectTree;
import com.sun.source.tree.MethodInvocationTree;
import com.sun.source.tree.Tree;
import com.sun.source.tree.VariableTree;
import com.sun.source.util.TreePathScanner;
import javax.lang.model.element.Element;
import javax.lang.model.element.TypeElement;
import javax.lang.model.element.VariableElement;
import javax.lang.model.type.TypeMirror;
import java.util.List;
import java.util.Set;

/**
 * Mocking rule family (Spec 72 §4.1):
 * DO_NOT_MOCK_VALUE_OR_COLLECTION and MOCKING_CUT (ERROR).
 * Collaborator interfaces stay permitted; mockStatic(JDK value) is out of scope.
 */
final class TestQualityMockingInspector {

    private static final Set<String> MOCK_ANNOTATIONS = Set.of(
        "Mock", "Spy", "MockBean", "MockitoBean");

    private TestQualityMockingInspector() {}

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
        public Void visitVariable(VariableTree node, Void p) {
            if (node.getModifiers() != null) {
                for (AnnotationTree ann : node.getModifiers().getAnnotations()) {
                    String annName = TestQualityAstSupport.simpleAnnotationName(ann);
                    if (MOCK_ANNOTATIONS.contains(annName)) {
                        TypeMirror tm = variableType(node);
                        if (tm != null) checkMockedType(tm, node, "@" + annName);
                    }
                }
            }
            return super.visitVariable(node, p);
        }

        private TypeMirror variableType(VariableTree node) {
            Element el = support.elementOf(node);
            if (el instanceof VariableElement ve) return ve.asType();
            return support.typeOf(node);
        }

        @Override
        public Void visitMethodInvocation(MethodInvocationTree node, Void p) {
            String name = TestQualityAstSupport.invocationName(node);
            if (("mock".equals(name) || "spy".equals(name))
                && TestQualityAstSupport.isMockitoInvocation(node, name)) {
                TypeMirror tm = mockedTypeFromInvocation(node);
                if (tm != null) checkMockedType(tm, node, name + "(...)");
            }
            return super.visitMethodInvocation(node, p);
        }

        private TypeMirror mockedTypeFromInvocation(MethodInvocationTree node) {
            List<? extends ExpressionTree> args = node.getArguments();
            if (args.isEmpty()) return null;
            ExpressionTree first = TestQualityExpressions.unwrap(args.get(0));
            if (first instanceof MemberSelectTree ms && "class".equals(ms.getIdentifier().toString())) {
                ExpressionTree qualifier = TestQualityExpressions.unwrap(ms.getExpression());
                TypeMirror tm = support.typeOf(qualifier);
                if (tm != null) return tm;
                Element el = support.elementOf(qualifier);
                if (el instanceof TypeElement te) return te.asType();
                return null;
            }
            if (first instanceof IdentifierTree || first instanceof MethodInvocationTree
                || first instanceof MemberSelectTree) {
                return support.typeOf(first);
            }
            return null;
        }

        private void checkMockedType(TypeMirror tm, Tree node, String api) {
            if (support.isValueOrCollectionType(tm)) {
                String qn = support.qualifiedName(tm);
                support.report("DO_NOT_MOCK_VALUE_OR_COLLECTION", node,
                    api + " mocks a value/collection type (" + (qn != null ? qn : tm.toString())
                        + "); use real values instead of mocks",
                    "ERROR");
                return;
            }
            if (support.isProductionClassType(tm)) {
                String qn = support.qualifiedName(tm);
                support.report("MOCKING_CUT", node,
                    api + " mocks the production class under test (" + (qn != null ? qn : tm.toString())
                        + "); mock collaborator interfaces instead",
                    "ERROR");
            }
        }
    }
}
