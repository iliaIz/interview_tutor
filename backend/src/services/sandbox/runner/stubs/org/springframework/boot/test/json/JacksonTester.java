package org.springframework.boot.test.json;

import com.fasterxml.jackson.core.JsonGenerator;
import com.fasterxml.jackson.databind.JsonSerializer;
import com.fasterxml.jackson.databind.annotation.JsonSerialize;

import java.io.IOException;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.lang.reflect.RecordComponent;
import java.util.HashMap;
import java.util.Map;

public class JacksonTester<T> {

    public static void initFields(Object testInstance, Object mapper) {
        if (testInstance == null) return;
        for (Field f : testInstance.getClass().getDeclaredFields()) {
            if (f.getType().equals(JacksonTester.class)) {
                f.setAccessible(true);
                try {
                    f.set(testInstance, new JacksonTester<>());
                } catch (Exception ignored) {}
            }
        }
    }

    public JsonContent<T> write(T value) throws IOException {
        Map<String, Object> map = new HashMap<>();
        StringBuilder json = new StringBuilder("{");
        boolean first = true;

        if (value != null && value.getClass().isRecord()) {
            for (RecordComponent rc : value.getClass().getRecordComponents()) {
                String name = rc.getName();
                Method getter = rc.getAccessor();
                getter.setAccessible(true);
                Object fieldVal;
                try {
                    fieldVal = getter.invoke(value);
                } catch (Exception e) {
                    continue;
                }
                if (fieldVal == null) continue;

                JsonSerialize js = getter.getAnnotation(JsonSerialize.class);
                if (js == null) {
                    try {
                        Field f = value.getClass().getDeclaredField(name);
                        js = f.getAnnotation(JsonSerialize.class);
                    } catch (Exception ignored) {}
                }

                Object rendered;
                boolean raw = isRaw(fieldVal);
                if (js != null && js.using() != null && js.using() != JsonSerializer.None.class) {
                    String[] holder = new String[1];
                    boolean[] rawHolder = new boolean[1];
                    try {
                        JsonSerializer serializer = js.using().getDeclaredConstructor().newInstance();
                        JsonGenerator gen = new JsonGenerator() {
                            public void writeString(String text) { holder[0] = text; }
                            public void writeNumber(double v) { holder[0] = String.valueOf(v); rawHolder[0] = true; }
                            public void writeNumber(long v) { holder[0] = String.valueOf(v); rawHolder[0] = true; }
                            public void writeNumber(int v) { holder[0] = String.valueOf(v); rawHolder[0] = true; }
                            public void writeBoolean(boolean v) { holder[0] = String.valueOf(v); rawHolder[0] = true; }
                            public void writeNull() { holder[0] = null; }
                        };
                        serializer.serialize(fieldVal, gen, null);
                    } catch (Exception e) {
                        if (e instanceof RuntimeException re) throw re;
                        throw new IOException(e);
                    }
                    rendered = holder[0];
                    raw = rawHolder[0];
                    if (rendered == null) continue;
                } else {
                    rendered = fieldVal;
                }

                if (!first) json.append(",");
                json.append("\"").append(name).append("\":");
                if (raw) {
                    json.append(rendered);
                } else {
                    json.append("\"").append(escape(String.valueOf(rendered))).append("\"");
                }
                map.put(name, rendered);
                first = false;
            }
        }
        json.append("}");
        return new JsonContent<>(json.toString(), map);
    }

    private static boolean isRaw(Object value) {
        return value instanceof Number || value instanceof Boolean;
    }

    private static String escape(String text) {
        return text.replace("\\", "\\\\").replace("\"", "\\\"");
    }
}
