package com.tngtech.archunit.core.importer;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * In-memory JVM class-file parser. Parses constant pool, class/field/method
 * metadata, annotations, {@code Exceptions}, and {@code Code} attributes from
 * compiled {@code byte[]} classes. No external libraries or source text.
 */
public final class ClassFileParser {
    private static final int MAGIC = 0xCAFEBABE;
    private static final int MAX_ANNOTATION_DEPTH = 64;

    private ClassFileParser() {}

    public static ParsedClass parse(byte[] bytes) {
        if (bytes == null) {
            throw new ClassFileAnalysisException("Class bytes are null");
        }
        if (bytes.length < 10) {
            throw new ClassFileAnalysisException("Class file too short: " + bytes.length + " bytes");
        }
        ClassFileReader reader = new ClassFileReader(bytes, "class");
        int magic = reader.s4();
        if (magic != MAGIC) {
            throw new ClassFileAnalysisException("Invalid class-file magic: 0x" + Integer.toHexString(magic));
        }
        int minor = reader.u2();
        int major = reader.u2();
        if (major < 45 || major > 100) {
            throw new ClassFileAnalysisException("Unsupported class-file version " + major + "." + minor);
        }
        ConstantPool cp = readConstantPool(reader);
        int accessFlags = reader.u2();
        String className = cp.className(reader.u2(), "this_class");
        int superIndex = reader.u2();
        String superName = superIndex == 0 ? null : cp.className(superIndex, "super_class");

        int interfaceCount = reader.u2();
        List<String> interfaces = new ArrayList<>();
        for (int i = 0; i < interfaceCount; i++) {
            interfaces.add(cp.className(reader.u2(), "interface[" + i + "]"));
        }

        Set<String> referencedClassNames = new LinkedHashSet<>(cp.allClassNames());
        if (superName != null) {
            referencedClassNames.add(superName);
        }
        referencedClassNames.addAll(interfaces);

        int fieldCount = reader.u2();
        List<ParsedClass.ParsedField> fields = new ArrayList<>();
        for (int i = 0; i < fieldCount; i++) {
            int access = reader.u2();
            String name = cp.utf8(reader.u2(), "field.name");
            String descriptor = cp.utf8(reader.u2(), "field.descriptor");
            MemberScan scan = new MemberScan();
            readAttributes(reader, cp, "field " + name, scan, false);
            scan.referenced.addAll(DescriptorTypes.referencedClassNames(descriptor));
            fields.add(new ParsedClass.ParsedField(
                name, descriptor, access, scan.annotations, scan.referenced));
            referencedClassNames.addAll(scan.annotations);
            referencedClassNames.addAll(scan.referenced);
        }

        int methodCount = reader.u2();
        List<ParsedClass.ParsedMethod> methods = new ArrayList<>();
        for (int i = 0; i < methodCount; i++) {
            int access = reader.u2();
            String name = cp.utf8(reader.u2(), "method.name");
            String descriptor = cp.utf8(reader.u2(), "method.descriptor");
            MemberScan scan = new MemberScan();
            readAttributes(reader, cp, "method " + name, scan, true);
            scan.referenced.addAll(DescriptorTypes.referencedClassNames(descriptor));
            scan.referenced.addAll(scan.thrown);
            methods.add(new ParsedClass.ParsedMethod(
                name, descriptor, access, scan.annotations, scan.thrown,
                scan.referenced, scan.methodCalls, scan.fieldAccesses));
            referencedClassNames.addAll(scan.annotations);
            referencedClassNames.addAll(scan.referenced);
        }

        MemberScan classScan = new MemberScan();
        readAttributes(reader, cp, "class " + className, classScan, false);
        if (reader.hasRemaining()) {
            throw new ClassFileAnalysisException("Trailing bytes after class file: " + reader.remaining());
        }
        referencedClassNames.addAll(classScan.annotations);
        referencedClassNames.addAll(classScan.referenced);

        return new ParsedClass(
            className, superName, interfaces, accessFlags,
            classScan.annotations, fields, methods, referencedClassNames);
    }

    private static final class MemberScan {
        final Set<String> annotations = new LinkedHashSet<>();
        final Set<String> thrown = new LinkedHashSet<>();
        final Set<String> referenced = new LinkedHashSet<>();
        final Set<ParsedClass.MethodCall> methodCalls = new LinkedHashSet<>();
        final Set<ParsedClass.FieldAccess> fieldAccesses = new LinkedHashSet<>();
        final Map<Integer, Integer> lineNumbers = new LinkedHashMap<>();
    }

    private static ConstantPool readConstantPool(ClassFileReader reader) {
        int count = reader.u2();
        if (count < 1) {
            throw new ClassFileAnalysisException("Invalid constant_pool_count " + count);
        }
        ConstantPool.Entry[] entries = new ConstantPool.Entry[count];
        for (int i = 1; i < count; i++) {
            int tag = reader.u1();
            switch (tag) {
                case 1 -> {
                    int length = reader.u2();
                    ConstantPool.Entry e = new ConstantPool.Entry(1);
                    e.utf8 = reader.modifiedUtf8(length);
                    entries[i] = e;
                }
                case 3, 4 -> {
                    reader.skip(4);
                    entries[i] = new ConstantPool.Entry(tag);
                }
                case 5, 6 -> {
                    reader.skip(8);
                    entries[i] = new ConstantPool.Entry(tag);
                    if (i + 1 >= count) {
                        throw new ClassFileAnalysisException("Two-slot constant #" + i + " overflows constant pool");
                    }
                    i++;
                }
                case 7, 8, 16, 19, 20 -> {
                    ConstantPool.Entry e = new ConstantPool.Entry(tag);
                    e.a = reader.u2();
                    entries[i] = e;
                }
                case 9, 10, 11, 12, 17, 18 -> {
                    ConstantPool.Entry e = new ConstantPool.Entry(tag);
                    e.a = reader.u2();
                    e.b = reader.u2();
                    entries[i] = e;
                }
                case 15 -> {
                    ConstantPool.Entry e = new ConstantPool.Entry(tag);
                    e.a = reader.u1();
                    e.b = reader.u2();
                    entries[i] = e;
                }
                default -> throw new ClassFileAnalysisException("Unsupported constant-pool tag " + tag + " at #" + i);
            }
        }
        ConstantPool cp = new ConstantPool(entries);
        cp.validate();
        return cp;
    }

    private static void readAttributes(
        ClassFileReader reader,
        ConstantPool cp,
        String context,
        MemberScan scan,
        boolean allowCode
    ) {
        int count = reader.u2();
        for (int i = 0; i < count; i++) {
            String name = cp.utf8(reader.u2(), context + ".attribute.name");
            long length = reader.u4();
            ClassFileReader attr = reader.slice(length, "attribute " + name);
            switch (name) {
                case "RuntimeVisibleAnnotations", "RuntimeInvisibleAnnotations" -> {
                    parseAnnotations(attr, cp, scan.annotations);
                    requireFullyConsumed(attr, context, name);
                }
                case "Exceptions" -> {
                    parseExceptions(attr, cp, scan.thrown);
                    requireFullyConsumed(attr, context, name);
                }
                case "LineNumberTable" -> {
                    parseLineNumbers(attr, scan.lineNumbers);
                    requireFullyConsumed(attr, context, name);
                }
                case "ConstantValue" -> {
                    int index = attr.u2();
                    scan.referenced.addAll(cp.constantRefClassNames(index, context + ".ConstantValue"));
                    requireFullyConsumed(attr, context, name);
                }
                case "Code" -> {
                    if (!allowCode) {
                        throw new ClassFileAnalysisException(context + ": unexpected Code attribute");
                    }
                    parseCode(attr, cp, context, scan);
                    requireFullyConsumed(attr, context, name);
                }
                default -> {
                    // Unknown/optional attributes are structurally skipped by slice length.
                }
            }
        }
    }

    private static void requireFullyConsumed(ClassFileReader attr, String context, String attrName) {
        if (attr.hasRemaining()) {
            throw new ClassFileAnalysisException(context + ": trailing bytes in " + attrName
                + " attribute (" + attr.remaining() + ")");
        }
    }

    private static void parseExceptions(ClassFileReader attr, ConstantPool cp, Set<String> out) {
        int count = attr.u2();
        for (int i = 0; i < count; i++) {
            out.add(cp.className(attr.u2(), "Exceptions.throwable"));
        }
    }

    private static void parseLineNumbers(ClassFileReader attr, Map<Integer, Integer> out) {
        int count = attr.u2();
        for (int i = 0; i < count; i++) {
            int startPc = attr.u2();
            int line = attr.u2();
            out.put(startPc, line);
        }
    }

    private static void parseAnnotations(ClassFileReader attr, ConstantPool cp, Set<String> out) {
        int count = attr.u2();
        for (int i = 0; i < count; i++) {
            String descriptor = cp.utf8(attr.u2(), "annotation.type");
            out.add(DescriptorTypes.annotationNameFromDescriptor(descriptor));
            skipAnnotationElements(attr, cp, 0);
        }
    }

    private static void skipAnnotationElements(ClassFileReader reader, ConstantPool cp, int depth) {
        if (depth > MAX_ANNOTATION_DEPTH) {
            throw new ClassFileAnalysisException("Annotation nesting depth exceeded");
        }
        int pairs = reader.u2();
        for (int i = 0; i < pairs; i++) {
            cp.utf8(reader.u2(), "annotation.element.name");
            skipElementValue(reader, cp, depth + 1);
        }
    }

    private static void skipElementValue(ClassFileReader reader, ConstantPool cp, int depth) {
        if (depth > MAX_ANNOTATION_DEPTH) {
            throw new ClassFileAnalysisException("Annotation nesting depth exceeded");
        }
        int tag = reader.u1();
        switch ((char) tag) {
            case 'B', 'C', 'D', 'F', 'I', 'J', 'S', 'Z', 's' -> cp.entry(reader.u2(), "annotation.const");
            case 'e' -> {
                cp.utf8(reader.u2(), "annotation.enum.type");
                cp.utf8(reader.u2(), "annotation.enum.const");
            }
            case 'c' -> cp.utf8(reader.u2(), "annotation.class");
            case '@' -> {
                cp.utf8(reader.u2(), "annotation.nested.type");
                skipAnnotationElements(reader, cp, depth + 1);
            }
            case '[' -> {
                int count = reader.u2();
                for (int i = 0; i < count; i++) {
                    skipElementValue(reader, cp, depth + 1);
                }
            }
            default -> throw new ClassFileAnalysisException("Invalid annotation element tag " + tag);
        }
    }

    private static void parseCode(ClassFileReader attr, ConstantPool cp, String context, MemberScan scan) {
        attr.u2(); // max_stack
        attr.u2(); // max_locals
        long codeLength = attr.u4();
        if (codeLength <= 0 || codeLength > 65535) {
            throw new ClassFileAnalysisException(context + ": invalid Code length " + codeLength);
        }
        byte[] code = attr.bytes((int) codeLength);
        int exceptionTableLength = attr.u2();
        for (int i = 0; i < exceptionTableLength; i++) {
            attr.u2(); // start_pc
            attr.u2(); // end_pc
            attr.u2(); // handler_pc
            int catchType = attr.u2();
            if (catchType != 0) {
                scan.referenced.add(cp.className(catchType, context + ".catch_type"));
            }
        }
        // Nested Code attributes (LineNumberTable, LocalVariableTable, ...) must be
        // parsed before scanning so bytecode calls can be attributed to source lines.
        readAttributes(attr, cp, context + ".code", scan, false);
        BytecodeScanner.scan(code, cp, context, scan.referenced, scan.methodCalls,
            scan.fieldAccesses, scan.lineNumbers);
    }
}
