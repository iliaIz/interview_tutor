package com.tngtech.archunit.core.importer;

import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Deterministic JVM bytecode instruction scanner. Resolves constant-pool
 * references from method bodies (the {@code Code} attribute) so rules observe
 * real bytecode dependencies and calls, never source strings or comments.
 */
final class BytecodeScanner {
    private BytecodeScanner() {}

    static void scan(
        byte[] code,
        ConstantPool cp,
        String context,
        Set<String> referencedClassNames,
        Set<ParsedClass.MethodCall> methodCalls,
        Set<ParsedClass.FieldAccess> fieldAccesses,
        Map<Integer, Integer> lineNumbers
    ) {
        int pc = 0;
        while (pc < code.length) {
            int opcode = code[pc] & 0xFF;
            String at = context + "@" + pc;
            switch (opcode) {
                case 0x12 -> {
                    int index = operandU1(code, pc);
                    referencedClassNames.addAll(cp.ldcReferencedClassNames(index, false, at));
                }
                case 0x13 -> {
                    int index = operandU2(code, pc, at);
                    referencedClassNames.addAll(cp.ldcReferencedClassNames(index, false, at));
                }
                case 0x14 -> {
                    int index = operandU2(code, pc, at);
                    referencedClassNames.addAll(cp.ldcReferencedClassNames(index, true, at));
                }
                case 0xb2, 0xb3, 0xb4, 0xb5 -> {
                    int index = operandU2(code, pc, at);
                    ConstantPool.MemberRef ref = cp.memberRef(index, at);
                    fieldAccesses.add(new ParsedClass.FieldAccess(
                        ref.owner(), ref.name(), ref.descriptor(), lineAt(lineNumbers, pc)));
                    addMemberReference(referencedClassNames, ref);
                }
                case 0xb6, 0xb7, 0xb8, 0xb9 -> {
                    int index = operandU2(code, pc, at);
                    ConstantPool.MemberRef ref = cp.memberRef(index, at);
                    methodCalls.add(new ParsedClass.MethodCall(
                        ref.owner(), ref.name(), ref.descriptor(), lineAt(lineNumbers, pc)));
                    addMemberReference(referencedClassNames, ref);
                }
                case 0xba -> {
                    int index = operandU2(code, pc, at);
                    String descriptor = cp.invokeDynamicDescriptor(index, at);
                    referencedClassNames.addAll(DescriptorTypes.referencedClassNames(descriptor));
                }
                case 0xbb, 0xbd, 0xc0, 0xc1 -> {
                    int index = operandU2(code, pc, at);
                    referencedClassNames.add(cp.className(index, at));
                }
                case 0xc5 -> {
                    int index = operandU2(code, pc, at);
                    ensureOperand(code, pc, 3, at);
                    referencedClassNames.add(cp.className(index, at));
                }
                default -> { }
            }
            int next = instructionEnd(code, pc, opcode, at);
            pc = next;
        }
    }

    /** Line number = greatest LineNumberTable start_pc not greater than the call pc. */
    private static int lineAt(Map<Integer, Integer> lineNumbers, int pc) {
        if (lineNumbers == null || lineNumbers.isEmpty()) {
            return 0;
        }
        int bestPc = -1;
        int bestLine = 0;
        for (Map.Entry<Integer, Integer> entry : lineNumbers.entrySet()) {
            int startPc = entry.getKey();
            if (startPc <= pc && startPc > bestPc) {
                bestPc = startPc;
                bestLine = entry.getValue();
            }
        }
        return bestLine;
    }

    private static void addMemberReference(Set<String> referencedClassNames, ConstantPool.MemberRef ref) {
        referencedClassNames.add(ref.owner());
        List<String> descriptorTypes = DescriptorTypes.referencedClassNames(ref.descriptor());
        referencedClassNames.addAll(descriptorTypes);
    }

    private static int operandU1(byte[] code, int pc) {
        ensureOperand(code, pc, 1, "pc " + pc);
        return code[pc + 1] & 0xFF;
    }

    private static int operandU2(byte[] code, int pc, String context) {
        ensureOperand(code, pc, 2, context);
        return ((code[pc + 1] & 0xFF) << 8) | (code[pc + 2] & 0xFF);
    }

    private static void ensureOperand(byte[] code, int pc, int operandBytes, String context) {
        if (pc < 0 || pc + 1 + operandBytes > code.length) {
            throw new ClassFileAnalysisException(context + ": truncated instruction operands");
        }
    }

    private static int instructionEnd(byte[] code, int pc, int opcode, String context) {
        String at = context + "@" + pc;
        if (opcode == 0xaa) {
            return tableSwitchEnd(code, pc, at);
        }
        if (opcode == 0xab) {
            return lookupSwitchEnd(code, pc, at);
        }
        if (opcode == 0xc4) {
            ensureOperand(code, pc, 1, at);
            int modified = code[pc + 1] & 0xFF;
            if (modified == 0x84) {
                ensureOperand(code, pc, 5, at);
                return pc + 6;
            }
            if (isValidWideOpcode(modified)) {
                ensureOperand(code, pc, 3, at);
                return pc + 4;
            }
            throw new ClassFileAnalysisException(at + ": invalid wide opcode 0x" + Integer.toHexString(modified));
        }
        int operands = fixedOperandLength(opcode, at);
        ensureOperand(code, pc, operands, at);
        return pc + 1 + operands;
    }

    private static int tableSwitchEnd(byte[] code, int pc, String at) {
        int aligned = (pc + 4) & ~3;
        if (aligned + 12 > code.length) {
            throw new ClassFileAnalysisException(at + ": truncated tableswitch header");
        }
        int low = readInt(code, aligned + 4, at);
        int high = readInt(code, aligned + 8, at);
        if (high < low) {
            throw new ClassFileAnalysisException(at + ": tableswitch high < low");
        }
        long offsets = (long) high - (long) low + 1L;
        long end = (long) aligned + 12L + offsets * 4L;
        if (offsets > 65536 || end > code.length) {
            throw new ClassFileAnalysisException(at + ": tableswitch exceeds code length");
        }
        return (int) end;
    }

    private static int lookupSwitchEnd(byte[] code, int pc, String at) {
        int aligned = (pc + 4) & ~3;
        if (aligned + 8 > code.length) {
            throw new ClassFileAnalysisException(at + ": truncated lookupswitch header");
        }
        int npairs = readInt(code, aligned + 4, at);
        if (npairs < 0) {
            throw new ClassFileAnalysisException(at + ": negative lookupswitch npairs");
        }
        long end = (long) aligned + 8L + (long) npairs * 8L;
        if (npairs > 65536 || end > code.length) {
            throw new ClassFileAnalysisException(at + ": lookupswitch exceeds code length");
        }
        return (int) end;
    }

    private static int readInt(byte[] code, int offset, String at) {
        if (offset < 0 || offset + 4 > code.length) {
            throw new ClassFileAnalysisException(at + ": truncated switch operand");
        }
        return ((code[offset] & 0xFF) << 24)
            | ((code[offset + 1] & 0xFF) << 16)
            | ((code[offset + 2] & 0xFF) << 8)
            | (code[offset + 3] & 0xFF);
    }

    private static boolean isValidWideOpcode(int opcode) {
        return (opcode >= 0x15 && opcode <= 0x19)
            || (opcode >= 0x36 && opcode <= 0x3a)
            || opcode == 0xa9;
    }

    private static int fixedOperandLength(int opcode, String at) {
        if (opcode < 0 || opcode > 0xc9) {
            throw new ClassFileAnalysisException(at + ": invalid opcode 0x" + Integer.toHexString(opcode));
        }
        if (opcode == 0x10 || opcode == 0x12 || (opcode >= 0x15 && opcode <= 0x19)
            || (opcode >= 0x36 && opcode <= 0x3a) || opcode == 0xa9 || opcode == 0xbc) {
            return 1;
        }
        if ((opcode >= 0x11 && opcode <= 0x14)
            || (opcode >= 0x84 && opcode <= 0x84)
            || (opcode >= 0x99 && opcode <= 0xa8)
            || (opcode >= 0xb2 && opcode <= 0xb8)
            || (opcode >= 0xbb && opcode <= 0xbd)
            || opcode == 0xc0 || opcode == 0xc1
            || opcode == 0xc6 || opcode == 0xc7) {
            return 2;
        }
        if (opcode == 0xb9 || opcode == 0xba || opcode == 0xc5) {
            return 3;
        }
        if (opcode == 0xc8 || opcode == 0xc9) {
            return 4;
        }
        // Remaining opcodes in 0x00..0xc9 are operand-less (load/store_n constants,
        // stack ops, arithmetic, conversions, returns, array ops, monitor ops).
        return 0;
    }
}
