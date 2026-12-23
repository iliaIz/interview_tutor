package com.tngtech.archunit.core.importer;

import java.io.ByteArrayInputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.util.Arrays;

/**
 * Bounds-checked sequential reader over class-file bytes. Every read fails
 * closed with {@link ClassFileAnalysisException} instead of wrapping around
 * or producing partial data.
 */
final class ClassFileReader {
    private final byte[] data;
    private final String context;
    private int pos;

    ClassFileReader(byte[] data, String context) {
        if (data == null) {
            throw new ClassFileAnalysisException(context + ": bytes are null");
        }
        this.data = data;
        this.context = context;
    }

    boolean hasRemaining() {
        return pos < data.length;
    }

    int remaining() {
        return data.length - pos;
    }

    private void require(int count, String what) {
        if (count < 0 || count > data.length - pos) {
            throw new ClassFileAnalysisException(context + ": truncated while reading " + what
                + " at offset " + pos + " (need " + count + ", have " + (data.length - pos) + ")");
        }
    }

    int u1() {
        require(1, "u1");
        return data[pos++] & 0xFF;
    }

    int u2() {
        require(2, "u2");
        int value = ((data[pos] & 0xFF) << 8) | (data[pos + 1] & 0xFF);
        pos += 2;
        return value;
    }

    int s4() {
        require(4, "s4");
        int value = ((data[pos] & 0xFF) << 24)
            | ((data[pos + 1] & 0xFF) << 16)
            | ((data[pos + 2] & 0xFF) << 8)
            | (data[pos + 3] & 0xFF);
        pos += 4;
        return value;
    }

    long u4() {
        require(4, "u4");
        long value = ((long) (data[pos] & 0xFF) << 24)
            | ((long) (data[pos + 1] & 0xFF) << 16)
            | ((long) (data[pos + 2] & 0xFF) << 8)
            | (long) (data[pos + 3] & 0xFF);
        pos += 4;
        return value;
    }

    byte[] bytes(int count) {
        require(count, "bytes");
        byte[] out = Arrays.copyOfRange(data, pos, pos + count);
        pos += count;
        return out;
    }

    void skip(int count) {
        require(count, "skip");
        pos += count;
    }

    ClassFileReader slice(long length, String what) {
        if (length < 0 || length > Integer.MAX_VALUE) {
            throw new ClassFileAnalysisException(context + ": invalid length " + length + " for " + what);
        }
        return new ClassFileReader(bytes((int) length), context + "." + what);
    }

    String modifiedUtf8(int length) {
        byte[] raw = bytes(length);
        byte[] prefixed = new byte[length + 2];
        prefixed[0] = (byte) (length >>> 8);
        prefixed[1] = (byte) length;
        System.arraycopy(raw, 0, prefixed, 2, length);
        try (DataInputStream in = new DataInputStream(new ByteArrayInputStream(prefixed))) {
            return in.readUTF();
        } catch (IOException e) {
            throw new ClassFileAnalysisException(context + ": invalid modified UTF-8 at offset " + pos, e);
        }
    }
}
