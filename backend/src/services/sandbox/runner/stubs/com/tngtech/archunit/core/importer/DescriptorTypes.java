package com.tngtech.archunit.core.importer;

import java.util.ArrayList;
import java.util.List;

/**
 * JVM descriptor and internal-name utilities shared by the class-file parser,
 * bytecode scanner, and ArchUnit domain model.
 */
public final class DescriptorTypes {
    private DescriptorTypes() {}

    public static String internalToBinary(String internalName) {
        return internalName.replace('/', '.');
    }

    public static String binaryToInternal(String binaryName) {
        return binaryName.replace('.', '/');
    }

    public static String annotationDescriptor(String binaryName) {
        return "L" + binaryToInternal(binaryName) + ";";
    }

    public static String annotationNameFromDescriptor(String descriptor) {
        if (descriptor == null || descriptor.length() < 3
            || descriptor.charAt(0) != 'L' || descriptor.charAt(descriptor.length() - 1) != ';') {
            throw new ClassFileAnalysisException("Invalid annotation descriptor: " + descriptor);
        }
        return internalToBinary(descriptor.substring(1, descriptor.length() - 1));
    }

    /** Returns the binary element type name for a field descriptor. */
    public static String classNameFromDescriptor(String descriptor) {
        if (descriptor == null || descriptor.isEmpty()) {
            throw new ClassFileAnalysisException("Empty descriptor");
        }
        int i = 0;
        while (i < descriptor.length() && descriptor.charAt(i) == '[') {
            i++;
        }
        if (i >= descriptor.length()) {
            throw new ClassFileAnalysisException("Invalid descriptor: " + descriptor);
        }
        char c = descriptor.charAt(i);
        switch (c) {
            case 'B': return "byte";
            case 'C': return "char";
            case 'D': return "double";
            case 'F': return "float";
            case 'I': return "int";
            case 'J': return "long";
            case 'S': return "short";
            case 'Z': return "boolean";
            case 'V': return "void";
            case 'L': {
                int semi = descriptor.indexOf(';', i);
                if (semi < 0 || semi != descriptor.length() - 1) {
                    throw new ClassFileAnalysisException("Invalid object descriptor: " + descriptor);
                }
                return internalToBinary(descriptor.substring(i + 1, semi));
            }
            default:
                throw new ClassFileAnalysisException("Invalid descriptor: " + descriptor);
        }
    }

    /** Returns all non-primitive class names referenced by a field or method descriptor. */
    public static List<String> referencedClassNames(String descriptor) {
        List<String> names = new ArrayList<>();
        if (descriptor == null || descriptor.isEmpty()) {
            throw new ClassFileAnalysisException("Empty descriptor");
        }
        if (descriptor.charAt(0) == '(') {
            int close = descriptor.indexOf(')');
            if (close < 0 || close + 1 >= descriptor.length()) {
                throw new ClassFileAnalysisException("Invalid method descriptor: " + descriptor);
            }
            int i = 1;
            while (i < close) {
                int next = descriptorEnd(descriptor, i, close);
                addIfClass(names, descriptor.substring(i, next));
                i = next;
            }
            if (i != close) {
                throw new ClassFileAnalysisException("Invalid method descriptor: " + descriptor);
            }
            addIfClass(names, descriptor.substring(close + 1));
        } else {
            addIfClass(names, descriptor);
        }
        return names;
    }

    public static List<String> parameterDescriptors(String methodDescriptor) {
        if (methodDescriptor == null || methodDescriptor.isEmpty() || methodDescriptor.charAt(0) != '(') {
            throw new ClassFileAnalysisException("Invalid method descriptor: " + methodDescriptor);
        }
        int close = methodDescriptor.indexOf(')');
        if (close < 0 || close + 1 >= methodDescriptor.length()) {
            throw new ClassFileAnalysisException("Invalid method descriptor: " + methodDescriptor);
        }
        List<String> out = new ArrayList<>();
        int i = 1;
        while (i < close) {
            int next = descriptorEnd(methodDescriptor, i, close);
            out.add(methodDescriptor.substring(i, next));
            i = next;
        }
        if (i != close) {
            throw new ClassFileAnalysisException("Invalid method descriptor: " + methodDescriptor);
        }
        return out;
    }

    public static Class<?>[] resolveParameterTypes(String methodDescriptor, ClassLoader loader)
        throws ClassNotFoundException {
        List<String> descriptors = parameterDescriptors(methodDescriptor);
        Class<?>[] out = new Class<?>[descriptors.size()];
        for (int i = 0; i < descriptors.size(); i++) {
            out[i] = resolveType(descriptors.get(i), loader);
        }
        return out;
    }

    public static boolean parametersMatch(String methodDescriptor, Class<?>[] params) {
        if (params == null || params.length == 0) {
            return true;
        }
        StringBuilder expected = new StringBuilder("(");
        for (Class<?> param : params) {
            expected.append(descriptorForClass(param));
        }
        expected.append(')');
        return methodDescriptor.startsWith(expected.toString());
    }

    private static void addIfClass(List<String> names, String descriptor) {
        String name = classNameFromDescriptor(descriptor);
        if (!isPrimitiveName(name) && !"void".equals(name)) {
            names.add(name);
        }
    }

    private static int descriptorEnd(String descriptor, int start, int limit) {
        int i = start;
        while (i < limit && descriptor.charAt(i) == '[') {
            i++;
        }
        if (i >= limit) {
            throw new ClassFileAnalysisException("Invalid descriptor fragment in: " + descriptor);
        }
        char c = descriptor.charAt(i);
        if (c == 'L') {
            int semi = descriptor.indexOf(';', i);
            if (semi < 0 || semi >= limit) {
                throw new ClassFileAnalysisException("Invalid object descriptor in: " + descriptor);
            }
            return semi + 1;
        }
        if ("BCDFIJSZV".indexOf(c) >= 0) {
            return i + 1;
        }
        throw new ClassFileAnalysisException("Invalid descriptor character '" + c + "' in: " + descriptor);
    }

    private static Class<?> resolveType(String descriptor, ClassLoader loader) throws ClassNotFoundException {
        char c = descriptor.charAt(0);
        switch (c) {
            case 'B': return byte.class;
            case 'C': return char.class;
            case 'D': return double.class;
            case 'F': return float.class;
            case 'I': return int.class;
            case 'J': return long.class;
            case 'S': return short.class;
            case 'Z': return boolean.class;
            case 'L': {
                String binary = internalToBinary(descriptor.substring(1, descriptor.length() - 1));
                return Class.forName(binary, false, loader);
            }
            case '[': return Class.forName(descriptor.replace('/', '.'), false, loader);
            default: throw new ClassNotFoundException("Unsupported descriptor " + descriptor);
        }
    }

    private static String descriptorForClass(Class<?> type) {
        if (type.isPrimitive()) {
            if (type == byte.class) return "B";
            if (type == char.class) return "C";
            if (type == double.class) return "D";
            if (type == float.class) return "F";
            if (type == int.class) return "I";
            if (type == long.class) return "J";
            if (type == short.class) return "S";
            if (type == boolean.class) return "Z";
            if (type == void.class) return "V";
            throw new ClassFileAnalysisException("Unsupported primitive: " + type);
        }
        if (type.isArray()) {
            return type.getName().replace('.', '/');
        }
        return "L" + binaryToInternal(type.getName()) + ";";
    }

    private static boolean isPrimitiveName(String name) {
        switch (name) {
            case "byte", "char", "double", "float", "int", "long", "short", "boolean", "void":
                return true;
            default:
                return false;
        }
    }
}
