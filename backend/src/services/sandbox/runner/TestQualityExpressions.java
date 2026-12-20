package com.assessment.sandbox;

import com.sun.source.tree.BinaryTree;
import com.sun.source.tree.CompilationUnitTree;
import com.sun.source.tree.ConditionalExpressionTree;
import com.sun.source.tree.ExpressionTree;
import com.sun.source.tree.IdentifierTree;
import com.sun.source.tree.LiteralTree;
import com.sun.source.tree.MemberSelectTree;
import com.sun.source.tree.MethodInvocationTree;
import com.sun.source.tree.NewClassTree;
import com.sun.source.tree.ParenthesizedTree;
import com.sun.source.tree.Tree;
import com.sun.source.tree.TypeCastTree;
import com.sun.source.tree.UnaryTree;
import com.sun.source.util.TreePath;
import com.sun.source.util.Trees;
import javax.lang.model.element.Element;
import javax.lang.model.element.VariableElement;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/**
 * Pure AST inspection helpers for the compiler-grade test quality analyzer.
 * Resolves symbols/types through javac Trees and folds compile-time constants.
 */
final class TestQualityExpressions {

    static final Object NOT_CONSTANT = new Object();
    static final Object NULL_VALUE = new Object();

    private TestQualityExpressions() {}

    static ExpressionTree unwrap(ExpressionTree expr) {
        ExpressionTree cur = expr;
        while (cur instanceof ParenthesizedTree p) cur = p.getExpression();
        return cur;
    }

    static String invocationName(MethodInvocationTree inv) {
        if (inv == null) return null;
        ExpressionTree sel = inv.getMethodSelect();
        if (sel instanceof IdentifierTree id) return id.getName().toString();
        if (sel instanceof MemberSelectTree ms) return ms.getIdentifier().toString();
        return null;
    }

    static boolean sameExpression(ExpressionTree a, ExpressionTree b) {
        if (a == null || b == null) return false;
        return canonical(a).equals(canonical(b));
    }

    static String canonical(ExpressionTree expr) {
        if (expr == null) return "null";
        expr = unwrap(expr);
        if (expr instanceof LiteralTree lit) return "L:" + lit.getValue();
        if (expr instanceof IdentifierTree id) return "I:" + id.getName();
        if (expr instanceof MemberSelectTree ms) return "S:" + canonical(ms.getExpression()) + "." + ms.getIdentifier();
        if (expr instanceof MethodInvocationTree mi) {
            StringBuilder sb = new StringBuilder("M:");
            sb.append(canonical(mi.getMethodSelect())).append('(');
            appendExprList(sb, mi.getArguments());
            return sb.append(')').toString();
        }
        if (expr instanceof NewClassTree nc) {
            StringBuilder sb = new StringBuilder("N:");
            sb.append(nc.getEnclosingExpression() != null ? canonical(nc.getEnclosingExpression()) : "")
                .append(':').append(nc.getIdentifier()).append('(');
            appendExprList(sb, nc.getArguments());
            sb.append(')');
            if (nc.getClassBody() != null) sb.append("{}");
            return sb.toString();
        }
        if (expr instanceof UnaryTree u) return "U:" + u.getKind() + ":" + canonical(u.getExpression());
        if (expr instanceof BinaryTree b) {
            return "B:" + b.getKind() + ":" + canonical(b.getLeftOperand()) + ":" + canonical(b.getRightOperand());
        }
        if (expr instanceof ConditionalExpressionTree c) {
            return "C:" + canonical(c.getCondition()) + "?" + canonical(c.getTrueExpression())
                + ":" + canonical(c.getFalseExpression());
        }
        if (expr instanceof TypeCastTree tc) return "T:" + tc.getType() + ":" + canonical(tc.getExpression());
        if (expr instanceof com.sun.source.tree.ArrayAccessTree aa) {
            return "A:" + canonical(aa.getExpression()) + "[" + canonical(aa.getIndex()) + "]";
        }
        if (expr instanceof com.sun.source.tree.MemberReferenceTree mr) {
            return "R:" + mr.getName() + ":" + mr.getQualifierExpression();
        }
        return expr.getKind() + ":" + expr;
    }

    private static void appendExprList(StringBuilder sb, List<? extends ExpressionTree> args) {
        for (int i = 0; i < args.size(); i++) {
            if (i > 0) sb.append(',');
            sb.append(canonical(args.get(i)));
        }
    }

    static Object constantValue(ExpressionTree expr, CompilationUnitTree unit, Trees trees) {
        return fold(expr, unit, trees, 0);
    }

    static boolean isConstant(Object value) {
        return value != NOT_CONSTANT;
    }

    private static Object fold(ExpressionTree expr, CompilationUnitTree unit, Trees trees, int depth) {
        if (expr == null || depth > 10) return NOT_CONSTANT;
        expr = unwrap(expr);
        if (expr instanceof LiteralTree lit) {
            Object v = lit.getValue();
            if (v == null) return lit.getKind() == Tree.Kind.NULL_LITERAL ? NULL_VALUE : NOT_CONSTANT;
            return v;
        }
        if (expr instanceof UnaryTree u) {
            Object inner = fold(u.getExpression(), unit, trees, depth + 1);
            if (inner == NOT_CONSTANT || inner == NULL_VALUE) return NOT_CONSTANT;
            return foldUnary(u.getKind(), inner);
        }
        if (expr instanceof BinaryTree b) {
            Object l = fold(b.getLeftOperand(), unit, trees, depth + 1);
            Object r = fold(b.getRightOperand(), unit, trees, depth + 1);
            if (l == NOT_CONSTANT || r == NOT_CONSTANT) return NOT_CONSTANT;
            return foldBinary(b.getKind(), l, r);
        }
        if (expr instanceof TypeCastTree tc) {
            Object inner = fold(tc.getExpression(), unit, trees, depth + 1);
            if (inner == NOT_CONSTANT || inner == NULL_VALUE) return NOT_CONSTANT;
            return foldCast(String.valueOf(tc.getType()).trim(), inner);
        }
        if (expr instanceof IdentifierTree || expr instanceof MemberSelectTree) {
            if (trees != null && unit != null) {
                try {
                    TreePath path = TreePath.getPath(unit, expr);
                    if (path != null) {
                        Element el = trees.getElement(path);
                        if (el instanceof VariableElement ve) {
                            Object cv = ve.getConstantValue();
                            if (cv != null) return cv;
                        }
                    }
                } catch (Throwable ignored) {}
            }
        }
        return NOT_CONSTANT;
    }

    private static Object foldUnary(Tree.Kind kind, Object inner) {
        try {
            if (kind == Tree.Kind.LOGICAL_COMPLEMENT && inner instanceof Boolean b) return !b;
            if (inner instanceof Character c) inner = (int) c;
            if (inner instanceof Number n) {
                return switch (kind) {
                    case UNARY_PLUS -> n;
                    case UNARY_MINUS -> switch (n) {
                        case Integer i -> -i;
                        case Long l -> -l;
                        case Float f -> -f;
                        default -> -n.doubleValue();
                    };
                    case BITWISE_COMPLEMENT -> n instanceof Long l ? (Object) ~l : (Object) ~n.intValue();
                    default -> NOT_CONSTANT;
                };
            }
        } catch (Throwable ignored) {}
        return NOT_CONSTANT;
    }

    private static Object foldBinary(Tree.Kind kind, Object l, Object r) {
        try {
            if (kind == Tree.Kind.PLUS && (l instanceof String || r instanceof String)) {
                return stringValue(l) + stringValue(r);
            }
            if (kind == Tree.Kind.EQUAL_TO || kind == Tree.Kind.NOT_EQUAL_TO) {
                boolean eq = constantEquals(l, r);
                return kind == Tree.Kind.EQUAL_TO ? eq : !eq;
            }
            if ((l == NULL_VALUE) || (r == NULL_VALUE)) return NOT_CONSTANT;
            if (l instanceof Boolean lb && r instanceof Boolean rb) {
                return switch (kind) {
                    case CONDITIONAL_AND, AND -> lb && rb;
                    case CONDITIONAL_OR, OR -> lb || rb;
                    case XOR -> lb ^ rb;
                    default -> NOT_CONSTANT;
                };
            }
            if (!(l instanceof Number ln) || !(r instanceof Number rn)) return NOT_CONSTANT;
            if (ln instanceof Double || rn instanceof Double) return foldFloating(kind, ln.doubleValue(), rn.doubleValue());
            if (ln instanceof Float || rn instanceof Float) {
                Object result = foldFloating(kind, ln.doubleValue(), rn.doubleValue());
                if (result instanceof Double d) return (float) d.doubleValue();
                return result;
            }
            if (ln instanceof Long || rn instanceof Long) return foldIntegral(kind, ln.longValue(), rn.longValue());
            return foldIntegral(kind, ln.intValue(), rn.intValue());
        } catch (Throwable ignored) {
            return NOT_CONSTANT;
        }
    }

    private static Object foldIntegral(Tree.Kind kind, long a, long b) {
        return switch (kind) {
            case PLUS -> a + b;
            case MINUS -> a - b;
            case MULTIPLY -> a * b;
            case DIVIDE -> b == 0 ? NOT_CONSTANT : a / b;
            case REMAINDER -> b == 0 ? NOT_CONSTANT : a % b;
            case LEFT_SHIFT -> a << b;
            case RIGHT_SHIFT -> a >> b;
            case UNSIGNED_RIGHT_SHIFT -> a >>> b;
            case AND -> a & b;
            case OR -> a | b;
            case XOR -> a ^ b;
            case LESS_THAN -> a < b;
            case LESS_THAN_EQUAL -> a <= b;
            case GREATER_THAN -> a > b;
            case GREATER_THAN_EQUAL -> a >= b;
            default -> NOT_CONSTANT;
        };
    }

    private static Object foldFloating(Tree.Kind kind, double a, double b) {
        return switch (kind) {
            case PLUS -> a + b;
            case MINUS -> a - b;
            case MULTIPLY -> a * b;
            case DIVIDE -> b == 0 ? NOT_CONSTANT : a / b;
            case REMAINDER -> b == 0 ? NOT_CONSTANT : a % b;
            case LESS_THAN -> a < b;
            case LESS_THAN_EQUAL -> a <= b;
            case GREATER_THAN -> a > b;
            case GREATER_THAN_EQUAL -> a >= b;
            default -> NOT_CONSTANT;
        };
    }

    private static Object foldCast(String typeName, Object inner) {
        try {
            if (inner instanceof Character c) inner = (int) c;
            if (!(inner instanceof Number n)) return NOT_CONSTANT;
            return switch (typeName) {
                case "byte" -> (byte) n.intValue();
                case "short" -> (short) n.intValue();
                case "char" -> (char) n.intValue();
                case "int", "Integer" -> n.intValue();
                case "long", "Long" -> n.longValue();
                case "float", "Float" -> n.floatValue();
                case "double", "Double" -> n.doubleValue();
                default -> NOT_CONSTANT;
            };
        } catch (Throwable ignored) {
            return NOT_CONSTANT;
        }
    }

    private static String stringValue(Object value) {
        if (value == NULL_VALUE) return "null";
        return String.valueOf(value);
    }

    static boolean constantEquals(Object l, Object r) {
        if (l == NULL_VALUE || r == NULL_VALUE) return l == r;
        if (l == NOT_CONSTANT || r == NOT_CONSTANT) return false;
        if (l instanceof Number ln && r instanceof Number rn) {
            boolean lIntegral = ln instanceof Integer || ln instanceof Long || ln instanceof Short || ln instanceof Byte;
            boolean rIntegral = rn instanceof Integer || rn instanceof Long || rn instanceof Short || rn instanceof Byte;
            if (lIntegral != rIntegral) return false;
            return Double.compare(ln.doubleValue(), rn.doubleValue()) == 0;
        }
        if (l instanceof Character || r instanceof Character) return Objects.equals(l, r);
        return Objects.equals(l, r);
    }

    /** Collects invocation names along an expression/receiver chain (for Awaitility/Mockito/ArchUnit/MockMvc). */
    static List<String> chainInvocationNames(ExpressionTree expr) {
        List<String> names = new ArrayList<>();
        ExpressionTree cur = expr;
        int guard = 0;
        while (cur != null && guard++ < 64) {
            cur = unwrap(cur);
            if (cur instanceof MethodInvocationTree mi) {
                String n = invocationName(mi);
                if (n != null) names.add(n);
                ExpressionTree sel = mi.getMethodSelect();
                if (sel instanceof MemberSelectTree ms) cur = ms.getExpression();
                else break;
            } else if (cur instanceof MemberSelectTree ms) {
                cur = ms.getExpression();
            } else {
                break;
            }
        }
        return names;
    }

    static boolean chainContains(ExpressionTree expr, String name) {
        return chainInvocationNames(expr).contains(name);
    }

    /** Returns [assertThat-root, ..., terminal] when the invocation belongs to an AssertJ assertThat chain. */
    static List<MethodInvocationTree> assertjChain(MethodInvocationTree inv) {
        List<MethodInvocationTree> chain = new ArrayList<>();
        ExpressionTree cur = inv;
        int guard = 0;
        while (cur != null && guard++ < 64) {
            cur = unwrap(cur);
            if (!(cur instanceof MethodInvocationTree mi)) return null;
            String n = invocationName(mi);
            if (n == null) return null;
            chain.add(0, mi);
            if (n.startsWith("assertThat")) return chain;
            ExpressionTree sel = mi.getMethodSelect();
            if (!(sel instanceof MemberSelectTree ms)) return null;
            cur = ms.getExpression();
        }
        return null;
    }
}
