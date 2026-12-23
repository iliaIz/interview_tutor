package com.tngtech.archunit.core.domain;

import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.Set;

/**
 * Decodes raw JVM access flags (including synthetic/bridge/record flags) into
 * {@link JavaModifier} values without relying on reflection.
 */
final class ModifierFlags {
    static final int ACC_PUBLIC = 0x0001;
    static final int ACC_PRIVATE = 0x0002;
    static final int ACC_PROTECTED = 0x0004;
    static final int ACC_STATIC = 0x0008;
    static final int ACC_FINAL = 0x0010;
    static final int ACC_SYNCHRONIZED = 0x0020;
    static final int ACC_BRIDGE = 0x0040;
    static final int ACC_VOLATILE = 0x0040;
    static final int ACC_TRANSIENT = 0x0080;
    static final int ACC_NATIVE = 0x0100;
    static final int ACC_INTERFACE = 0x0200;
    static final int ACC_ABSTRACT = 0x0400;
    static final int ACC_SYNTHETIC = 0x1000;
    static final int ACC_ANNOTATION = 0x2000;
    static final int ACC_ENUM = 0x4000;
    static final int ACC_RECORD = 0x10000;

    private ModifierFlags() {}

    static Set<JavaModifier> forClass(int flags) {
        Set<JavaModifier> mods = new LinkedHashSet<>();
        if ((flags & ACC_PUBLIC) != 0) mods.add(JavaModifier.PUBLIC);
        if ((flags & ACC_STATIC) != 0) mods.add(JavaModifier.STATIC);
        if ((flags & ACC_FINAL) != 0) mods.add(JavaModifier.FINAL);
        if ((flags & ACC_ABSTRACT) != 0) mods.add(JavaModifier.ABSTRACT);
        if ((flags & ACC_INTERFACE) != 0) mods.add(JavaModifier.INTERFACE);
        if ((flags & ACC_SYNTHETIC) != 0) mods.add(JavaModifier.SYNTHETIC);
        if ((flags & ACC_ANNOTATION) != 0) mods.add(JavaModifier.ANNOTATION);
        if ((flags & ACC_ENUM) != 0) mods.add(JavaModifier.ENUM);
        if ((flags & ACC_RECORD) != 0) mods.add(JavaModifier.RECORD);
        return Collections.unmodifiableSet(mods);
    }

    static Set<JavaModifier> forMethod(int flags) {
        Set<JavaModifier> mods = new LinkedHashSet<>();
        if ((flags & ACC_PUBLIC) != 0) mods.add(JavaModifier.PUBLIC);
        if ((flags & ACC_PROTECTED) != 0) mods.add(JavaModifier.PROTECTED);
        if ((flags & ACC_PRIVATE) != 0) mods.add(JavaModifier.PRIVATE);
        if ((flags & ACC_STATIC) != 0) mods.add(JavaModifier.STATIC);
        if ((flags & ACC_FINAL) != 0) mods.add(JavaModifier.FINAL);
        if ((flags & ACC_SYNCHRONIZED) != 0) mods.add(JavaModifier.SYNCHRONIZED);
        if ((flags & ACC_NATIVE) != 0) mods.add(JavaModifier.NATIVE);
        if ((flags & ACC_ABSTRACT) != 0) mods.add(JavaModifier.ABSTRACT);
        if ((flags & ACC_BRIDGE) != 0) mods.add(JavaModifier.BRIDGE);
        if ((flags & ACC_SYNTHETIC) != 0) mods.add(JavaModifier.SYNTHETIC);
        return Collections.unmodifiableSet(mods);
    }

    static Set<JavaModifier> forField(int flags) {
        Set<JavaModifier> mods = new LinkedHashSet<>();
        if ((flags & ACC_PUBLIC) != 0) mods.add(JavaModifier.PUBLIC);
        if ((flags & ACC_PROTECTED) != 0) mods.add(JavaModifier.PROTECTED);
        if ((flags & ACC_PRIVATE) != 0) mods.add(JavaModifier.PRIVATE);
        if ((flags & ACC_STATIC) != 0) mods.add(JavaModifier.STATIC);
        if ((flags & ACC_FINAL) != 0) mods.add(JavaModifier.FINAL);
        if ((flags & ACC_TRANSIENT) != 0) mods.add(JavaModifier.TRANSIENT);
        if ((flags & ACC_VOLATILE) != 0) mods.add(JavaModifier.VOLATILE);
        if ((flags & ACC_SYNTHETIC) != 0) mods.add(JavaModifier.SYNTHETIC);
        if ((flags & ACC_ENUM) != 0) mods.add(JavaModifier.ENUM);
        return Collections.unmodifiableSet(mods);
    }
}
