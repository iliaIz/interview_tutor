package com.tngtech.archunit.core.importer;

import java.util.ArrayList;
import java.util.List;

/**
 * Parsed constant pool with strict tag/index validation. Unsupported tags and
 * dangling references fail closed before any rule evaluation runs.
 */
final class ConstantPool {
    static final class Entry {
        final int tag;
        String utf8;
        int a;
        int b;

        Entry(int tag) {
            this.tag = tag;
        }
    }

    record MemberRef(String owner, String name, String descriptor) {}
    record NameAndType(String name, String descriptor) {}

    private final Entry[] entries;

    ConstantPool(Entry[] entries) {
        this.entries = entries;
    }

    Entry entry(int index, String what) {
        if (index <= 0 || index >= entries.length || entries[index] == null) {
            throw new ClassFileAnalysisException("Invalid constant-pool index " + index + " for " + what);
        }
        return entries[index];
    }

    String utf8(int index, String what) {
        Entry e = entry(index, what);
        if (e.tag != 1) {
            throw new ClassFileAnalysisException("Expected CONSTANT_Utf8 at #" + index + " for " + what
                + " but found tag " + e.tag);
        }
        return e.utf8;
    }

    String className(int index, String what) {
        Entry e = entry(index, what);
        if (e.tag != 7) {
            throw new ClassFileAnalysisException("Expected CONSTANT_Class at #" + index + " for " + what
                + " but found tag " + e.tag);
        }
        return DescriptorTypes.internalToBinary(utf8(e.a, what + ".name"));
    }

    MemberRef memberRef(int index, String what) {
        Entry e = entry(index, what);
        if (e.tag != 9 && e.tag != 10 && e.tag != 11) {
            throw new ClassFileAnalysisException("Expected member reference at #" + index + " for " + what
                + " but found tag " + e.tag);
        }
        String owner = className(e.a, what + ".owner");
        NameAndType nat = nameAndType(e.b, what + ".nameAndType");
        return new MemberRef(owner, nat.name(), nat.descriptor());
    }

    NameAndType nameAndType(int index, String what) {
        Entry e = entry(index, what);
        if (e.tag != 12) {
            throw new ClassFileAnalysisException("Expected CONSTANT_NameAndType at #" + index + " for " + what
                + " but found tag " + e.tag);
        }
        return new NameAndType(utf8(e.a, what + ".name"), utf8(e.b, what + ".descriptor"));
    }

    String invokeDynamicDescriptor(int index, String what) {
        Entry e = entry(index, what);
        if (e.tag != 18) {
            throw new ClassFileAnalysisException("Expected CONSTANT_InvokeDynamic at #" + index + " for " + what
                + " but found tag " + e.tag);
        }
        return nameAndType(e.b, what + ".nameAndType").descriptor();
    }

    List<String> ldcReferencedClassNames(int index, boolean wide, String what) {
        Entry e = entry(index, what);
        List<String> names = new ArrayList<>();
        if (wide) {
            if (e.tag == 5 || e.tag == 6) {
                return names;
            }
            if (e.tag == 17) {
                names.addAll(DescriptorTypes.referencedClassNames(
                    nameAndType(e.b, what + ".nameAndType").descriptor()));
                return names;
            }
            throw new ClassFileAnalysisException("Invalid ldc2_w constant tag " + e.tag + " at #" + index);
        }
        switch (e.tag) {
            case 3, 4, 8 -> { return names; }
            case 7 -> {
                names.add(className(index, what));
                return names;
            }
            case 15 -> {
                MemberRef ref = memberRef(e.b, what + ".methodHandle");
                names.add(ref.owner());
                names.addAll(DescriptorTypes.referencedClassNames(ref.descriptor()));
                return names;
            }
            case 16 -> {
                names.addAll(DescriptorTypes.referencedClassNames(utf8(e.a, what + ".methodType")));
                return names;
            }
            case 17 -> {
                names.addAll(DescriptorTypes.referencedClassNames(
                    nameAndType(e.b, what + ".nameAndType").descriptor()));
                return names;
            }
            default -> throw new ClassFileAnalysisException("Invalid ldc constant tag " + e.tag + " at #" + index);
        }
    }

    List<String> constantRefClassNames(int index, String what) {
        Entry e = entry(index, what);
        List<String> names = new ArrayList<>();
        if (e.tag == 7) {
            names.add(className(index, what));
        } else if (e.tag == 15) {
            MemberRef ref = memberRef(e.b, what + ".methodHandle");
            names.add(ref.owner());
        } else if (e.tag == 16) {
            names.addAll(DescriptorTypes.referencedClassNames(utf8(e.a, what + ".methodType")));
        }
        return names;
    }

    List<String> allClassNames() {
        List<String> names = new ArrayList<>();
        for (int i = 1; i < entries.length; i++) {
            Entry e = entries[i];
            if (e != null && e.tag == 7) {
                names.add(DescriptorTypes.internalToBinary(utf8(e.a, "Class.name")));
            }
        }
        return names;
    }

    void validate() {
        for (int i = 1; i < entries.length; i++) {
            Entry e = entries[i];
            if (e == null) {
                continue;
            }
            switch (e.tag) {
                case 1, 3, 4 -> { }
                case 5, 6 -> {
                    if (i + 1 >= entries.length || entries[i + 1] != null) {
                        throw new ClassFileAnalysisException("Invalid two-slot constant at #" + i);
                    }
                }
                case 7 -> requireTag(e.a, 1, "Class.name", i);
                case 8 -> requireTag(e.a, 1, "String.value", i);
                case 9, 10, 11 -> {
                    requireTag(e.a, 7, "memberRef.owner", i);
                    requireTag(e.b, 12, "memberRef.nameAndType", i);
                }
                case 12 -> {
                    requireTag(e.a, 1, "NameAndType.name", i);
                    requireTag(e.b, 1, "NameAndType.descriptor", i);
                }
                case 15 -> validateMethodHandle(e, i);
                case 16 -> requireTag(e.a, 1, "MethodType.descriptor", i);
                case 17, 18 -> requireTag(e.b, 12, "Dynamic.nameAndType", i);
                case 19, 20 -> requireTag(e.a, 1, "Module/Package.name", i);
                default -> throw new ClassFileAnalysisException("Unsupported constant-pool tag " + e.tag + " at #" + i);
            }
        }
    }

    private void validateMethodHandle(Entry e, int ownerIndex) {
        if (e.a < 1 || e.a > 9) {
            throw new ClassFileAnalysisException("Invalid MethodHandle reference kind " + e.a + " at #" + ownerIndex);
        }
        Entry ref = entry(e.b, "MethodHandle.reference");
        boolean ok;
        switch (e.a) {
            case 1, 2, 3, 4 -> ok = ref.tag == 9;
            case 5, 8 -> ok = ref.tag == 10;
            case 6, 7 -> ok = ref.tag == 10 || ref.tag == 11;
            default -> ok = ref.tag == 11;
        }
        if (!ok) {
            throw new ClassFileAnalysisException("Invalid MethodHandle target tag " + ref.tag
                + " for reference kind " + e.a + " at #" + ownerIndex);
        }
    }

    private void requireTag(int index, int expectedTag, String what, int ownerIndex) {
        Entry e = entry(index, what);
        if (e.tag != expectedTag) {
            throw new ClassFileAnalysisException("Invalid " + what + " tag " + e.tag + " at #" + index
                + " referenced from constant #" + ownerIndex + " (expected tag " + expectedTag + ")");
        }
    }
}
