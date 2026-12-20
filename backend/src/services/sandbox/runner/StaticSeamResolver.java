package com.assessment.sandbox;

import com.sun.source.tree.ClassTree;
import com.sun.source.tree.CompilationUnitTree;
import com.sun.source.tree.ExpressionTree;
import com.sun.source.tree.IdentifierTree;
import com.sun.source.tree.ImportTree;
import com.sun.source.tree.MemberSelectTree;
import com.sun.source.tree.MethodTree;
import com.sun.source.util.TreePathScanner;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Syntactic owner resolver for the reviewed StaticSeamRule allowlist.
 * Resolution is import/package/source-map based and deterministic: it never
 * guesses a missing owner and reports ambiguity whenever more than one binding
 * candidate exists for a declared seam's simple owner name.
 */
final class StaticSeamResolver {

    private StaticSeamResolver() {}

    static final class UnitContext {
        final String key;
        final String packageName;
        final Map<String, List<String>> singleTypeImports = new LinkedHashMap<>();
        final List<String> wildcardPackages = new ArrayList<>();
        final Map<String, List<String>> staticSingleImports = new LinkedHashMap<>();
        final List<String> staticWildcardOwners = new ArrayList<>();
        final Set<String> localTypeNames = new LinkedHashSet<>();
        final Set<String> localMethodNames = new LinkedHashSet<>();
        final Map<String, Map<String, String>> packageTypes;

        private UnitContext(String key, String packageName, Map<String, Map<String, String>> packageTypes) {
            this.key = key;
            this.packageName = packageName;
            this.packageTypes = packageTypes;
        }

        static UnitContext from(
            CompilationUnitTree unit,
            String key,
            Map<String, Map<String, String>> packageTypes
        ) {
            String pkg = unit.getPackageName() != null ? unit.getPackageName().toString() : "";
            UnitContext ctx = new UnitContext(key, pkg, packageTypes);
            for (ImportTree imp : unit.getImports()) {
                String qualified = imp.getQualifiedIdentifier().toString();
                if (qualified.endsWith(".*")) {
                    String owner = qualified.substring(0, qualified.length() - 2);
                    if (imp.isStatic()) ctx.staticWildcardOwners.add(owner);
                    else ctx.wildcardPackages.add(owner);
                    continue;
                }
                int lastDot = qualified.lastIndexOf('.');
                if (lastDot <= 0) continue;
                String owner = qualified.substring(0, lastDot);
                String member = qualified.substring(lastDot + 1);
                if (imp.isStatic()) {
                    ctx.staticSingleImports.computeIfAbsent(member, k -> new ArrayList<>()).add(owner);
                } else {
                    ctx.singleTypeImports.computeIfAbsent(member, k -> new ArrayList<>()).add(qualified);
                }
            }
            new TreePathScanner<Void, Void>() {
                @Override
                public Void visitClass(ClassTree node, Void p) {
                    String name = node.getSimpleName().toString();
                    if (!name.isEmpty()) ctx.localTypeNames.add(name);
                    return super.visitClass(node, p);
                }

                @Override
                public Void visitMethod(MethodTree node, Void p) {
                    String name = node.getName().toString();
                    if (!name.isEmpty()) ctx.localMethodNames.add(name);
                    return super.visitMethod(node, p);
                }
            }.scan(unit, null);
            return ctx;
        }
    }

    static final class Resolution {
        final StaticSeamRule rule;
        final String errorCode;
        final String errorDetail;

        private Resolution(StaticSeamRule rule, String errorCode, String errorDetail) {
            this.rule = rule;
            this.errorCode = errorCode;
            this.errorDetail = errorDetail;
        }

        static Resolution none() {
            return new Resolution(null, null, null);
        }

        static Resolution match(StaticSeamRule rule) {
            return new Resolution(rule, null, null);
        }

        static Resolution error(String code, String detail) {
            return new Resolution(null, code, detail);
        }

        boolean isMatch() {
            return rule != null;
        }

        boolean isError() {
            return errorCode != null;
        }
    }

    static Resolution resolve(
        List<StaticSeamRule> allowlist,
        UnitContext context,
        String methodName,
        ExpressionTree ownerExpr,
        int argumentCount
    ) {
        List<StaticSeamRule> matchingRules = rulesFor(allowlist, methodName, argumentCount);
        if (matchingRules.isEmpty()) return Resolution.none();
        if (ownerExpr == null) {
            return resolveUnqualified(context, methodName, matchingRules);
        }
        if (ownerExpr instanceof IdentifierTree ownerId) {
            return resolveSimpleOwner(context, ownerId.getName().toString(), matchingRules);
        }
        String qualifiedOwner = dottedName(ownerExpr);
        if (qualifiedOwner == null) return Resolution.none();
        for (StaticSeamRule rule : matchingRules) {
            if (rule.owner().equals(qualifiedOwner)) return Resolution.match(rule);
        }
        return Resolution.none();
    }

    private static Resolution resolveSimpleOwner(
        UnitContext context,
        String simpleOwner,
        List<StaticSeamRule> matchingRules
    ) {
        List<StaticSeamRule> candidates = new ArrayList<>();
        for (StaticSeamRule rule : matchingRules) {
            if (rule.simpleOwnerName().equals(simpleOwner)) candidates.add(rule);
        }
        if (candidates.isEmpty()) return Resolution.none();

        List<String> singleImports = context.singleTypeImports.getOrDefault(simpleOwner, List.of());
        Set<String> uniqueImports = new LinkedHashSet<>(singleImports);
        if (!uniqueImports.isEmpty()) {
            List<StaticSeamRule> seamMatches = new ArrayList<>();
            for (String imported : uniqueImports) {
                for (StaticSeamRule rule : candidates) {
                    if (rule.owner().equals(imported) && !seamMatches.contains(rule)) seamMatches.add(rule);
                }
            }
            if (!seamMatches.isEmpty()) {
                if (uniqueImports.size() > 1 || seamMatches.size() > 1
                    || context.localTypeNames.contains(simpleOwner)) {
                    return ambiguous(simpleOwner, seamMatches);
                }
                return Resolution.match(seamMatches.get(0));
            }
            return Resolution.none();
        }

        Map<String, String> samePackage = context.packageTypes.getOrDefault(context.packageName, Map.of());
        if (context.localTypeNames.contains(simpleOwner) || samePackage.containsKey(simpleOwner)) {
            return Resolution.none();
        }

        if (!context.wildcardPackages.isEmpty()) {
            List<StaticSeamRule> seamHits = new ArrayList<>();
            List<String> localHits = new ArrayList<>();
            for (String wildcardPackage : context.wildcardPackages) {
                for (StaticSeamRule rule : candidates) {
                    if (rule.owner().equals(wildcardPackage + "." + simpleOwner)
                        && !seamHits.contains(rule)) {
                        seamHits.add(rule);
                    }
                }
                Map<String, String> pkgTypes = context.packageTypes.get(wildcardPackage);
                if (pkgTypes != null && pkgTypes.containsKey(simpleOwner)) {
                    localHits.add(pkgTypes.get(simpleOwner));
                }
            }
            if (!seamHits.isEmpty()) {
                if (seamHits.size() + localHits.size() > 1) {
                    return ambiguous(simpleOwner, seamHits);
                }
                return Resolution.match(seamHits.get(0));
            }
            if (!localHits.isEmpty()) return Resolution.none();
        }
        return Resolution.error(
            "STATIC_SEAM_UNRESOLVED",
            "Unresolved static seam owner '" + simpleOwner + "' for method '" + candidates.get(0).method() + "'"
        );
    }

    private static Resolution resolveUnqualified(
        UnitContext context,
        String methodName,
        List<StaticSeamRule> matchingRules
    ) {
        List<String> singleImportOwners = context.staticSingleImports.get(methodName);
        if (singleImportOwners != null && !singleImportOwners.isEmpty()) {
            Set<String> uniqueOwners = new LinkedHashSet<>(singleImportOwners);
            List<StaticSeamRule> seamMatches = new ArrayList<>();
            for (String owner : uniqueOwners) {
                for (StaticSeamRule rule : matchingRules) {
                    if (rule.owner().equals(owner) && !seamMatches.contains(rule)) seamMatches.add(rule);
                }
            }
            if (!seamMatches.isEmpty()) {
                if (uniqueOwners.size() > 1 || seamMatches.size() > 1) {
                    return ambiguous(methodName, seamMatches);
                }
                return Resolution.match(seamMatches.get(0));
            }
            return Resolution.none();
        }

        if (!context.staticWildcardOwners.isEmpty()) {
            List<StaticSeamRule> seamMatches = new ArrayList<>();
            for (String owner : context.staticWildcardOwners) {
                for (StaticSeamRule rule : matchingRules) {
                    if (rule.owner().equals(owner) && !seamMatches.contains(rule)) seamMatches.add(rule);
                }
            }
            if (seamMatches.size() > 1) return ambiguous(methodName, seamMatches);
            if (seamMatches.size() == 1) return Resolution.match(seamMatches.get(0));
        }

        if (context.localMethodNames.contains(methodName)) return Resolution.none();
        return Resolution.error(
            "STATIC_SEAM_UNRESOLVED",
            "Unqualified static seam call '" + methodName + "()' has no resolvable static import owner"
        );
    }

    private static Resolution ambiguous(String owner, List<StaticSeamRule> rules) {
        String key = rules.isEmpty() ? owner : rules.get(0).key();
        return Resolution.error(
            "STATIC_SEAM_AMBIGUOUS",
            "Ambiguous static seam owner '" + owner + "' for " + key
        );
    }

    private static List<StaticSeamRule> rulesFor(
        List<StaticSeamRule> allowlist,
        String methodName,
        int argumentCount
    ) {
        List<StaticSeamRule> matches = new ArrayList<>();
        for (StaticSeamRule rule : allowlist) {
            if (rule.method().equals(methodName) && rule.parameterCount() == argumentCount) {
                matches.add(rule);
            }
        }
        return matches;
    }

    private static String dottedName(ExpressionTree expression) {
        if (expression instanceof IdentifierTree id) return id.getName().toString();
        if (expression instanceof MemberSelectTree memberSelect) {
            String left = dottedName(memberSelect.getExpression());
            return left == null ? null : left + "." + memberSelect.getIdentifier();
        }
        return null;
    }
}
