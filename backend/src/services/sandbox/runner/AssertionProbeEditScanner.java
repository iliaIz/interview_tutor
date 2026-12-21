package com.assessment.sandbox;

import com.sun.source.tree.CompilationUnitTree;
import com.sun.source.tree.ExpressionStatementTree;
import com.sun.source.tree.ExpressionTree;
import com.sun.source.tree.IdentifierTree;
import com.sun.source.tree.LambdaExpressionTree;
import com.sun.source.tree.MemberSelectTree;
import com.sun.source.tree.MethodInvocationTree;
import com.sun.source.tree.ParenthesizedTree;
import com.sun.source.tree.Tree;
import com.sun.source.util.SourcePositions;
import com.sun.source.util.TreePath;
import com.sun.source.util.TreePathScanner;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Set;

/**
 * AST scanner and nested source-range edit renderer for the baseline assertion probe.
 */
final class AssertionProbeEditScanner extends TreePathScanner<Void, Void> {

    private static final Set<String> JUNIT_VALUE = Set.of(
        "assertThrows", "assertThrowsExactly", "assertDoesNotThrow",
        "assertTimeout", "assertTimeoutPreemptively", "assertInstanceOf"
    );

    private static final Set<String> JUNIT_VOID = Set.of(
        "assertEquals", "assertNotEquals", "assertArrayEquals", "assertIterableEquals",
        "assertLinesMatch", "assertTrue", "assertFalse", "assertNull", "assertNotNull",
        "assertSame", "assertNotSame", "assertAll", "fail"
    );

    private static final String RUNTIME = AssertionProbeInstrumenter.RUNTIME_CLASS;

    private final CompilationUnitTree unit;
    private final String key;
    private final String content;
    private final SourcePositions positions;
    private final List<AssertionProbeInstrumenter.Site> sites;
    private final int[] nextId;
    final List<Edit> edits = new ArrayList<>();
    String error;

    AssertionProbeEditScanner(
        CompilationUnitTree unit,
        String key,
        String content,
        SourcePositions positions,
        List<AssertionProbeInstrumenter.Site> sites,
        int[] nextId
    ) {
        this.unit = unit;
        this.key = key;
        this.content = content;
        this.positions = positions;
        this.sites = sites;
        this.nextId = nextId;
    }

    void scanUnit() {
        scan(unit, null);
    }

    @Override
    public Void visitMethodInvocation(MethodInvocationTree node, Void p) {
        if (error != null) return null;
        ExpressionTree select = node.getMethodSelect();
        String methodName;
        String qualifier = null;
        if (select instanceof IdentifierTree id) {
            methodName = id.getName().toString();
        } else if (select instanceof MemberSelectTree memberSelect) {
            methodName = memberSelect.getIdentifier().toString();
            qualifier = memberSelect.getExpression().toString();
        } else {
            return super.visitMethodInvocation(node, p);
        }
        if (isJunitAssertion(select, methodName, qualifier)) {
            handleJunit(node, methodName);
        } else if (isAssertJAssertion(node, select, methodName, qualifier)) {
            handleAssertJ(node);
        }
        return super.visitMethodInvocation(node, p);
    }

    private boolean isJunitAssertion(ExpressionTree select, String methodName, String qualifier) {
        if (!JUNIT_VOID.contains(methodName) && !JUNIT_VALUE.contains(methodName)) return false;
        if (select instanceof IdentifierTree) return true;
        return qualifier != null && (qualifier.equals("Assertions") || qualifier.endsWith(".Assertions"));
    }

    private boolean isAssertJAssertion(
        MethodInvocationTree node,
        ExpressionTree select,
        String methodName,
        String qualifier
    ) {
        if (!methodName.startsWith("assertThat")) return false;
        if (qualifier != null) {
            return qualifier.equals("Assertions") || qualifier.endsWith(".Assertions");
        }
        if (!(select instanceof IdentifierTree)) return false;
        if (!content.contains("org.assertj")) return false;
        return !"assertThat".equals(methodName) || node.getArguments().size() == 1;
    }

    private void handleJunit(MethodInvocationTree node, String methodName) {
        long start = positions.getStartPosition(unit, node);
        long end = positions.getEndPosition(unit, node);
        if (start < 0 || end <= start) {
            error = "ASSERTION_PROBE_SPAN_UNRESOLVED: " + key + " " + methodName;
            return;
        }
        int id = nextId[0]++;
        sites.add(siteAt(id, node));
        if (JUNIT_VALUE.contains(methodName)) {
            edits.add(new Edit(start, end, RUNTIME + ".probed(" + id + ", ", ")"));
        } else {
            applyVoidContext(node, methodName, id);
        }
    }

    private void applyVoidContext(MethodInvocationTree node, String methodName, int id) {
        TreePath parentPath = getCurrentPath().getParentPath();
        while (parentPath != null && parentPath.getLeaf() instanceof ParenthesizedTree) {
            parentPath = parentPath.getParentPath();
        }
        Tree parent = parentPath != null ? parentPath.getLeaf() : null;
        if (parent instanceof ExpressionStatementTree statement) {
            long start = positions.getStartPosition(unit, statement);
            long end = statementEnd(statement);
            if (start < 0 || end <= start) {
                error = "ASSERTION_PROBE_SPAN_UNRESOLVED: " + key + " " + methodName;
                return;
            }
            edits.add(new Edit(start, end, "{ " + RUNTIME + ".hit(" + id + "); ", " }"));
            return;
        }
        if (parent instanceof LambdaExpressionTree lambda && lambda.getBody() == node) {
            long start = positions.getStartPosition(unit, node);
            long end = positions.getEndPosition(unit, node);
            if (start < 0 || end <= start) {
                error = "ASSERTION_PROBE_SPAN_UNRESOLVED: " + key + " " + methodName;
                return;
            }
            edits.add(new Edit(start, end, "{ " + RUNTIME + ".hit(" + id + "); ", "; }"));
            return;
        }
        error = "ASSERTION_PROBE_UNSUPPORTED_CONTEXT: " + key + " " + methodName;
    }

    private long statementEnd(ExpressionStatementTree statement) {
        long end = positions.getEndPosition(unit, statement);
        if (end < 0) return end;
        int len = content.length();
        long probe = end;
        while (probe < len && Character.isWhitespace(content.charAt((int) probe))) probe++;
        if (probe < len && content.charAt((int) probe) == ';') return probe + 1;
        return end;
    }

    private void handleAssertJ(MethodInvocationTree node) {
        long start = positions.getStartPosition(unit, node);
        long end = positions.getEndPosition(unit, node);
        if (start < 0 || end <= start) {
            error = "ASSERTION_PROBE_SPAN_UNRESOLVED: " + key + " assertThat";
            return;
        }
        int id = nextId[0]++;
        TreePath terminalPath = getCurrentPath();
        while (true) {
            TreePath parentPath = terminalPath.getParentPath();
            if (parentPath == null) break;
            if (parentPath.getLeaf() instanceof MemberSelectTree memberSelect
                && memberSelect.getExpression() == terminalPath.getLeaf()) {
                TreePath grandParentPath = parentPath.getParentPath();
                if (grandParentPath != null
                    && grandParentPath.getLeaf() instanceof MethodInvocationTree invocation
                    && invocation.getMethodSelect() == memberSelect) {
                    terminalPath = grandParentPath;
                    continue;
                }
            }
            break;
        }
        sites.add(siteAt(id, terminalPath.getLeaf()));
        edits.add(new Edit(start, end, RUNTIME + ".probed(" + id + ", ", ")"));
    }

    private AssertionProbeInstrumenter.Site siteAt(int id, Tree node) {
        long start = positions.getStartPosition(unit, node);
        int line = 1;
        int column = 0;
        try {
            if (start >= 0 && unit.getLineMap() != null) {
                line = (int) unit.getLineMap().getLineNumber(start);
                column = (int) unit.getLineMap().getColumnNumber(start);
            }
        } catch (Exception ignored) {}
        return new AssertionProbeInstrumenter.Site(id, key, line, column);
    }

    String render(String original) {
        List<Edit> sorted = new ArrayList<>(edits);
        sorted.sort((a, b) -> {
            int startCmp = Long.compare(a.start, b.start);
            return startCmp != 0 ? startCmp : Long.compare(b.end, a.end);
        });
        List<Edit> roots = new ArrayList<>();
        Deque<Edit> stack = new ArrayDeque<>();
        for (Edit edit : sorted) {
            while (!stack.isEmpty() && !contains(stack.peek(), edit)) stack.pop();
            if (stack.isEmpty()) roots.add(edit);
            else stack.peek().children.add(edit);
            stack.push(edit);
        }
        StringBuilder out = new StringBuilder(original.length() + edits.size() * 48);
        renderRange(original, 0, original.length(), roots, out);
        return out.toString();
    }

    private static boolean contains(Edit outer, Edit inner) {
        if (outer.start == inner.start && outer.end == inner.end) return false;
        return outer.start <= inner.start && inner.end <= outer.end;
    }

    private static void renderRange(
        String original,
        long from,
        long to,
        List<Edit> edits,
        StringBuilder out
    ) {
        long cursor = from;
        for (Edit edit : edits) {
            if (edit.start < cursor || edit.start > to) continue;
            out.append(original, (int) cursor, (int) edit.start);
            out.append(edit.open);
            renderRange(original, edit.start, edit.end, edit.children, out);
            out.append(edit.close);
            cursor = edit.end;
        }
        out.append(original, (int) cursor, (int) to);
    }

    private static final class Edit {
        final long start;
        final long end;
        final String open;
        final String close;
        final List<Edit> children = new ArrayList<>();

        Edit(long start, long end, String open, String close) {
            this.start = start;
            this.end = end;
            this.open = open;
            this.close = close;
        }
    }
}
