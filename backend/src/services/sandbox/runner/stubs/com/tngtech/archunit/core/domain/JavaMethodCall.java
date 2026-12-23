package com.tngtech.archunit.core.domain;

import com.tngtech.archunit.core.importer.ParsedClass;
import java.util.Objects;

/**
 * A method/constructor call extracted from compiled bytecode. Origin includes
 * synthetic lambda methods owned by the declaring class; the logical origin
 * method maps {@code lambda$approve$0} back to {@code approve}.
 */
public class JavaMethodCall {
    private final JavaClass origin;
    private final ParsedClass.ParsedMethod originMethod;
    private final ParsedClass.MethodCall call;

    public JavaMethodCall(JavaClass origin, ParsedClass.ParsedMethod originMethod,
                          ParsedClass.MethodCall call) {
        this.origin = origin;
        this.originMethod = originMethod;
        this.call = call;
    }

    public JavaClass getOrigin() {
        return origin;
    }

    public String getOriginOwner() {
        return origin.getName();
    }

    public String getOriginMethodName() {
        return originMethod.getName();
    }

    public String getLogicalOriginMethodName() {
        String name = originMethod.getName();
        if (name.startsWith("lambda$")) {
            int end = name.lastIndexOf('$');
            if (end > "lambda$".length()) {
                return name.substring("lambda$".length(), end);
            }
        }
        if ("<init>".equals(name)) {
            return origin.getSimpleName();
        }
        return name;
    }

    public JavaClass getTargetOwner() {
        return JavaClass.ofName(call.owner(), origin.getClassLoader());
    }

    public JavaMethod getTarget() {
        return new JavaMethod(call.name(), call.descriptor(), getTargetOwner());
    }

    public String getTargetOwnerName() {
        return call.owner();
    }

    public String getName() {
        return call.name();
    }

    public String getDescriptor() {
        return call.descriptor();
    }

    public String getFullName() {
        return call.owner() + "." + call.name() + call.descriptor();
    }

    public int getLineNumber() {
        return call.lineNumber();
    }

    public SourceCodeLocation getSourceCodeLocation() {
        return new SourceCodeLocation(origin.getSourceFileName(), call.lineNumber());
    }

    public String describe() {
        String raw = originMethod.getName();
        String logical = getLogicalOriginMethodName();
        String originMethodPart = raw.equals(logical)
            ? origin.getName() + "." + logical
            : origin.getName() + "." + raw + " (in " + logical + ")";
        return originMethodPart + " -> " + call.owner() + "." + call.name()
            + call.descriptor() + " (line " + call.lineNumber() + ")";
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (!(o instanceof JavaMethodCall other)) return false;
        return Objects.equals(origin.getName(), other.origin.getName())
            && Objects.equals(originMethod.getName(), other.originMethod.getName())
            && Objects.equals(originMethod.getDescriptor(), other.originMethod.getDescriptor())
            && Objects.equals(call, other.call);
    }

    @Override
    public int hashCode() {
        return Objects.hash(origin.getName(), originMethod.getName(),
            originMethod.getDescriptor(), call);
    }

    @Override
    public String toString() {
        return "JavaMethodCall<" + describe() + ">";
    }
}
