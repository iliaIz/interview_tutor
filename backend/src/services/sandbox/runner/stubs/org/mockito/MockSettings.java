package org.mockito;

import org.mockito.quality.Strictness;
import org.mockito.stubbing.Answer;

/**
 * Fluent mock configuration object used by {@link Mockito#withSettings()}.
 */
public class MockSettings {
    Class<?>[] extraInterfaces = new Class<?>[0];
    String name;
    Object spiedInstance;
    Answer<?> defaultAnswer;
    Strictness strictness;

    public MockSettings extraInterfaces(Class<?>... extraInterfaces) {
        this.extraInterfaces = extraInterfaces != null ? extraInterfaces.clone() : new Class<?>[0];
        return this;
    }

    public MockSettings name(String name) {
        this.name = name;
        return this;
    }

    public MockSettings spiedInstance(Object instance) {
        this.spiedInstance = instance;
        return this;
    }

    @SuppressWarnings("rawtypes")
    public MockSettings defaultAnswer(Answer defaultAnswer) {
        this.defaultAnswer = defaultAnswer;
        return this;
    }

    public MockSettings serializable() {
        return this;
    }

    public MockSettings verboseLogging() {
        return this;
    }

    public MockSettings lenient() {
        this.strictness = Strictness.LENIENT;
        return this;
    }

    public MockSettings strictness(Strictness strictness) {
        this.strictness = strictness;
        return this;
    }
}
