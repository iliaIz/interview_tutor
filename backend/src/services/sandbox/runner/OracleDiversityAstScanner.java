package com.assessment.sandbox;

import com.sun.source.tree.AnnotationTree;
import com.sun.source.tree.ArrayTypeTree;
import com.sun.source.tree.BinaryTree;
import com.sun.source.tree.ClassTree;
import com.sun.source.tree.CompilationUnitTree;
import com.sun.source.tree.ConditionalExpressionTree;
import com.sun.source.tree.ExpressionTree;
import com.sun.source.tree.IdentifierTree;
import com.sun.source.tree.IfTree;
import com.sun.source.tree.LiteralTree;
import com.sun.source.tree.MemberSelectTree;
import com.sun.source.tree.MethodInvocationTree;
import com.sun.source.tree.MethodTree;
import com.sun.source.tree.ParameterizedTypeTree;
import com.sun.source.tree.PrimitiveTypeTree;
import com.sun.source.tree.SwitchExpressionTree;
import com.sun.source.tree.SwitchTree;
import com.sun.source.tree.ThrowTree;
import com.sun.source.tree.Tree;
import com.sun.source.tree.VariableTree;
import com.sun.source.util.TreePathScanner;
import com.sun.source.util.TreeScanner;
import javax.lang.model.type.TypeKind;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.Set;

/**
 * AST scanning half of the oracle diversity analyzer (Spec 72 §4.4 / §6.2).
 * Collects production applicability facts and test-exercised oracle facts
 * strictly from javac ASTs, never from source regexes.
 */
final class OracleDiversityAstScanner {

    private static final Set<String> BROAD_EXCEPTIONS = Set.of("Exception", "RuntimeException", "Throwable", "Error");
    private static final Set<String> VALUE_ASSERTIONS = Set.of(
        "assertEquals", "assertNotEquals", "assertArrayEquals", "assertTrue", "assertFalse",
        "assertNull", "assertNotNull", "assertSame", "assertNotSame", "assertAll",
        "assertIterableEquals", "assertLinesMatch", "assertThat", "isEqualTo", "isNotEqualTo",
        "isSameAs", "isNotSameAs", "isTrue", "isFalse", "isNull", "isNotNull", "contains", "containsExactly");
    private static final Set<String> TYPED_EXCEPTION_ASSERTS = Set.of("assertThrows", "assertThrowsExactly");
    private static final Set<String> VERIFY_NAMES = Set.of(
        "verify", "verifyNoInteractions", "verifyNoMoreInteractions", "verifyZeroInteractions");
    private static final Set<String> BOUNDARY_OWNERS = Set.of(
        "Integer", "Long", "Short", "Byte", "Double", "Float", "Character");

    private OracleDiversityAstScanner() {}

    static final class Flags {
        boolean valueApplicable;
        boolean negativeApplicable;
        boolean boundaryApplicable;
        boolean interactionApplicable;
        boolean valueExercised;
        boolean typedExceptionExercised;
        boolean boundaryExercised;
        boolean interactionExercised;
    }

    static void scanProductionUnit(
        CompilationUnitTree unit,
        Set<String> workspaceTypes,
        Set<String> interfaceTypes,
        Flags flags
    ) {
        new TreePathScanner<Void, Void>() {
            final Deque<String> classStack = new ArrayDeque<>();

            @Override
            public Void visitClass(ClassTree node, Void p) {
                classStack.push(node.getSimpleName().toString());
                try {
                    return super.visitClass(node, p);
                } finally {
                    classStack.pop();
                }
            }

            @Override
            public Void visitMethod(MethodTree node, Void p) {
                Tree ret = node.getReturnType();
                boolean constructor = ret == null;
                if (!constructor && !(ret instanceof PrimitiveTypeTree pt
                    && pt.getPrimitiveTypeKind() == TypeKind.VOID)) {
                    flags.valueApplicable = true;
                }
                if (node.getThrows() != null && !node.getThrows().isEmpty()) {
                    flags.negativeApplicable = true;
                }
                List<? extends VariableTree> params = node.getParameters();
                boolean hasParams = params != null && !params.isEmpty();
                if (hasParams && node.getBody() != null
                    && Boolean.TRUE.equals(new BranchProbe().scan(node.getBody(), null))) {
                    flags.boundaryApplicable = true;
                }
                if (params != null) {
                    for (VariableTree param : params) {
                        if (isCollaboratorType(param.getType(), classStack, workspaceTypes, interfaceTypes)) {
                            flags.interactionApplicable = true;
                        }
                    }
                }
                return super.visitMethod(node, p);
            }

            @Override
            public Void visitThrow(ThrowTree node, Void p) {
                flags.negativeApplicable = true;
                return super.visitThrow(node, p);
            }

            @Override
            public Void visitVariable(VariableTree node, Void p) {
                Tree parent = getCurrentPath().getParentPath() != null
                    ? getCurrentPath().getParentPath().getLeaf() : null;
                if (parent instanceof ClassTree
                    && isCollaboratorType(node.getType(), classStack, workspaceTypes, interfaceTypes)) {
                    flags.interactionApplicable = true;
                }
                return super.visitVariable(node, p);
            }
        }.scan(unit, null);
    }

    static void scanTestUnit(CompilationUnitTree unit, Flags flags) {
        new TreePathScanner<Void, Void>() {
            @Override
            public Void visitMethodInvocation(MethodInvocationTree node, Void p) {
                String name = invocationName(node);
                if (name != null) {
                    if (VALUE_ASSERTIONS.contains(name)) flags.valueExercised = true;
                    if (TYPED_EXCEPTION_ASSERTS.contains(name) && isTypedExceptionAssertion(node)) {
                        flags.typedExceptionExercised = true;
                    }
                    if (VERIFY_NAMES.contains(name)) flags.interactionExercised = true;
                }
                return super.visitMethodInvocation(node, p);
            }

            @Override
            public Void visitLiteral(LiteralTree node, Void p) {
                Tree.Kind kind = node.getKind();
                if (kind == Tree.Kind.INT_LITERAL || kind == Tree.Kind.LONG_LITERAL
                    || kind == Tree.Kind.SHORT_LITERAL || kind == Tree.Kind.BYTE_LITERAL) {
                    Object value = node.getValue();
                    if (value instanceof Number n) {
                        long lv = n.longValue();
                        if (lv == 0 || lv == 1 || lv == -1) flags.boundaryExercised = true;
                    }
                }
                return super.visitLiteral(node, p);
            }

            @Override
            public Void visitMemberSelect(MemberSelectTree node, Void p) {
                String id = node.getIdentifier().toString();
                if (("MIN_VALUE".equals(id) || "MAX_VALUE".equals(id))
                    && node.getExpression() instanceof IdentifierTree owner
                    && BOUNDARY_OWNERS.contains(owner.getName().toString())) {
                    flags.boundaryExercised = true;
                }
                return super.visitMemberSelect(node, p);
            }

            @Override
            public Void visitAnnotation(AnnotationTree node, Void p) {
                String simple = simpleName(node.getAnnotationType());
                if ("ParameterizedTest".equals(simple)) flags.boundaryExercised = true;
                return super.visitAnnotation(node, p);
            }
        }.scan(unit, null);
    }

    private static boolean isCollaboratorType(
        Tree typeTree,
        Deque<String> classStack,
        Set<String> workspaceTypes,
        Set<String> interfaceTypes
    ) {
        String simple = simpleTypeName(typeTree);
        if (simple == null || classStack.contains(simple)) return false;
        if (interfaceTypes.contains(simple)) return true;
        return workspaceTypes.contains(simple);
    }

    private static String simpleTypeName(Tree typeTree) {
        if (typeTree == null || typeTree instanceof PrimitiveTypeTree || typeTree instanceof ArrayTypeTree) {
            return null;
        }
        if (typeTree instanceof ParameterizedTypeTree pt) return simpleTypeName(pt.getType());
        if (typeTree instanceof IdentifierTree id) return id.getName().toString();
        if (typeTree instanceof MemberSelectTree ms) return ms.getIdentifier().toString();
        return null;
    }

    private static String simpleName(Tree typeTree) {
        if (typeTree instanceof IdentifierTree id) return id.getName().toString();
        if (typeTree instanceof MemberSelectTree ms) return ms.getIdentifier().toString();
        return null;
    }

    private static String invocationName(MethodInvocationTree node) {
        ExpressionTree select = node.getMethodSelect();
        if (select instanceof IdentifierTree id) return id.getName().toString();
        if (select instanceof MemberSelectTree ms) return ms.getIdentifier().toString();
        return null;
    }

    private static boolean isTypedExceptionAssertion(MethodInvocationTree node) {
        List<? extends ExpressionTree> args = node.getArguments();
        if (args.isEmpty()) return false;
        ExpressionTree first = args.get(0);
        if (!(first instanceof MemberSelectTree ms) || !"class".equals(ms.getIdentifier().toString())) {
            return false;
        }
        String simple = simpleName(ms.getExpression());
        return simple != null && !BROAD_EXCEPTIONS.contains(simple);
    }

    private static final class BranchProbe extends TreeScanner<Boolean, Void> {
        @Override
        public Boolean visitIf(IfTree node, Void p) {
            return Boolean.TRUE;
        }

        @Override
        public Boolean visitConditionalExpression(ConditionalExpressionTree node, Void p) {
            return Boolean.TRUE;
        }

        @Override
        public Boolean visitSwitch(SwitchTree node, Void p) {
            return Boolean.TRUE;
        }

        @Override
        public Boolean visitSwitchExpression(SwitchExpressionTree node, Void p) {
            return Boolean.TRUE;
        }

        @Override
        public Boolean visitBinary(BinaryTree node, Void p) {
            switch (node.getKind()) {
                case LESS_THAN:
                case LESS_THAN_EQUAL:
                case GREATER_THAN:
                case GREATER_THAN_EQUAL:
                case EQUAL_TO:
                case NOT_EQUAL_TO:
                    return Boolean.TRUE;
                default:
                    return super.visitBinary(node, p);
            }
        }

        @Override
        public Boolean reduce(Boolean r1, Boolean r2) {
            return Boolean.TRUE.equals(r1) || Boolean.TRUE.equals(r2);
        }
    }
}
