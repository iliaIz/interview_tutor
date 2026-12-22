/**
 * Real-wire AssertJ stub fidelity cases (T19): AbstractAssert custom chains, extracting tuples,
 * all/any/noneSatisfy, description handling, Optional/Throwable and existing API compatibility.
 */
async function runAssertJStubFidelitySuite(harness) {
  await harness('AssertJ AbstractAssert custom domain assert chains and descriptions', [{
    path: 'src/test/java/com/stubs/AssertJAbstractAssertTest.java',
    content: `package com.stubs;

import org.assertj.core.api.AbstractAssert;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class AssertJAbstractAssertTest {
    public record Customer(String name, int age) {}

    public static class CustomerAssert extends AbstractAssert<CustomerAssert, Customer> {
        public CustomerAssert(Customer actual) {
            super(actual, CustomerAssert.class);
        }

        public CustomerAssert hasName(String expected) {
            isNotNull();
            if (!expected.equals(actual.name())) {
                failWithMessage("expected name <%s> but was <%s>", expected, actual.name());
            }
            return myself();
        }

        public CustomerAssert hasAge(int expected) {
            isNotNull();
            if (actual.age() != expected) {
                failWithMessage("expected age <%s> but was <%s>", expected, actual.age());
            }
            return myself();
        }
    }

    @Test
    void customAssertReturnsSelfTypeAcrossFluentChain() {
        Customer customer = new Customer("Alice", 30);
        CustomerAssert check = new CustomerAssert(customer)
            .as("customer %s", "Alice")
            .describedAs("described %s", "customer")
            .isNotNull()
            .hasName("Alice")
            .hasAge(30)
            .satisfies(c -> assertEquals("Alice", c.name()))
            .isEqualTo(customer);
        check.hasName("Alice");
    }

    @Test
    void customAssertFailureUsesDescriptionPrefix() {
        AssertionError error = assertThrows(AssertionError.class,
            () -> new CustomerAssert(new Customer("Bob", 20)).as("customer").hasName("Alice"));
        assertTrue(error.getMessage().contains("[customer] expected name <Alice> but was <Bob>"),
            "unexpected message: " + error.getMessage());
    }

    @Test
    void descriptionAndPreconditionAssertionsWork() {
        assertThat("abc").as("text").describedAs("described text").contains("b").hasSize(3).isNotEmpty();
        AssertionError error = assertThrows(AssertionError.class,
            () -> assertThat("abc").describedAs("value %d", 7).isEqualTo("xyz"));
        assertTrue(error.getMessage().contains("[value 7] expected: <xyz> but was: <abc>"),
            "unexpected message: " + error.getMessage());
    }
}`
  }]);

  await harness('AssertJ extracting tuples and satisfy variants', [{
    path: 'src/test/java/com/stubs/AssertJExtractingTest.java',
    content: `package com.stubs;

import java.util.List;
import java.util.Objects;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class AssertJExtractingTest {
    public record Person(String name, int age) {}

    public static class Employee {
        private final String name;
        private final String city;
        Employee(String name, String city) { this.name = name; this.city = city; }
        public String getName() { return name; }
        public String getCity() { return city; }
    }

    private final List<Person> people = List.of(
        new Person("Alice", 30), new Person("Bob", 25), new Person("Cara", 40));

    @Test
    void singleAndTupleExtractionVariants() {
        assertThat(people).extracting(Person::name).containsExactly("Alice", "Bob", "Cara");
        assertThat(people).extracting("name").containsExactly("Alice", "Bob", "Cara");
        assertThat(people).extracting("name", "age")
            .containsExactly(tuple("Alice", 30), tuple("Bob", 25), tuple("Cara", 40));
        assertThat(people).extracting(Person::name, Person::age)
            .containsExactlyInAnyOrder(tuple("Alice", 30), tuple("Bob", 25), tuple("Cara", 40));
        assertThat(people.get(0)).extracting(Person::name).isEqualTo("Alice");
        assertThat(people.get(0)).extracting("age").isEqualTo(30);
        assertThat(people.get(0)).extracting(Person::name, Person::age).containsExactly(tuple("Alice", 30));
    }

    @Test
    void propertyExtractionSupportsGettersAndFields() {
        List<Employee> employees = List.of(new Employee("Ada", "London"), new Employee("Grace", "NYC"));
        assertThat(employees).extracting("name").containsExactly("Ada", "Grace");
        assertThat(employees).extracting("city").containsExactly("London", "NYC");
        assertThat(employees).extracting(Employee::getName, Employee::getCity)
            .containsExactly(tuple("Ada", "London"), tuple("Grace", "NYC"));
    }

    @Test
    void satisfyVariantsPassAndAggregateFailures() {
        assertThat(people).allSatisfy(p -> assertThat(p.age()).isGreaterThan(20));
        assertThat(people).anySatisfy(p -> assertThat(p.name()).isEqualTo("Bob"));
        assertThat(people).noneSatisfy(p -> assertThat(p.age()).isLessThan(0));
        List<Person> partlyOld = List.of(
            new Person("Old", 50), new Person("Young", 10), new Person("Mid", 20));
        AssertionError allError = assertThrows(AssertionError.class,
            () -> assertThat(partlyOld).allSatisfy(p -> assertThat(p.age()).isGreaterThan(20)));
        assertTrue(allError.getMessage().contains("Young") && allError.getMessage().contains("Mid"),
            "allSatisfy must report every failing element: " + allError.getMessage());
        assertThrows(AssertionError.class,
            () -> assertThat(people).anySatisfy(p -> assertThat(p.age()).isGreaterThan(100)));
        AssertionError noneError = assertThrows(AssertionError.class,
            () -> assertThat(people).noneSatisfy(p -> assertThat(p.age()).isEqualTo(25)));
        assertTrue(noneError.getMessage().contains("Bob"));
    }

    @Test
    void existingCollectionAndObjectAssertionsStayCompatible() {
        assertThat(people).filteredOn(p -> p.age() >= 30).extracting(Person::name)
            .containsExactly("Alice", "Cara");
        assertThat(people).allMatch(p -> p.age() > 0);
        assertThat(people).anyMatch(p -> p.name().equals("Bob"));
        assertThat(people).noneMatch(p -> p.name().equals("Nobody"));
        assertThat(people.get(0)).satisfies(p -> assertThat(p.name()).isEqualTo("Alice"));
        assertThat(people.get(0)).matches(p -> p.age() == 30);
        assertThat(people.get(1)).isIn(people.get(0), people.get(1), people.get(2));
    }
}`
  }]);

  await harness('AssertJ Optional Throwable and existing fluent API compatibility', [{
    path: 'src/test/java/com/stubs/AssertJCompatibilityTest.java',
    content: `package com.stubs;

import java.math.BigDecimal;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.assertj.core.data.Offset;
import org.junit.jupiter.api.Test;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

public class AssertJCompatibilityTest {
    @Test
    void existingFluentAssertionsStayCompatible() {
        assertThat("abc").contains("a").startsWith("a").endsWith("c").hasSize(3).isNotBlank();
        assertThat("abc").doesNotContain("z").doesNotStartWith("z").doesNotEndWith("z").isNotEmpty();
        assertThat("Mixed").isEqualToIgnoringCase("mixed").containsIgnoringCase("IX");
        assertThat(new BigDecimal("10.50")).isEqualByComparingTo("10.5")
            .isGreaterThan(new BigDecimal("10")).isLessThan(new BigDecimal("11"));
        assertThat(true).isTrue();
        assertThat(false).isFalse();
        assertThat(10L).isGreaterThan(5L).isLessThan(20L).isGreaterThanOrEqualTo(10L);
        assertThat(3.5).isPositive().isCloseTo(3.5, Offset.offset(0.01));
        assertThat(0).isZero();
        assertThat(List.of("a", "b")).hasSize(2).contains("a").doesNotContain("z").containsExactly("a", "b");
        assertThat(Map.of("k", "v")).hasSize(1).containsKey("k").containsEntry("k", "v").isNotEmpty();
    }

    @Test
    void optionalAssertSupportsPresenceAndValueChecks() {
        assertThat(Optional.empty()).isEmpty();
        assertThat(Optional.of("x")).isPresent().isNotEmpty().contains("x").hasValue("x")
            .containsInstanceOf(String.class);
        assertThrows(AssertionError.class, () -> assertThat(Optional.empty()).contains("x"));
        assertThrows(AssertionError.class, () -> assertThat(Optional.of("x")).isEmpty());
    }

    @Test
    void throwableAssertAndThrowableOverloadSupportExistingStyle() {
        Throwable cause = new IllegalArgumentException("inner");
        RuntimeException outer = new RuntimeException("boom happened", cause);
        assertThat(outer).isInstanceOf(RuntimeException.class).hasMessage("boom happened")
            .hasMessageContaining("happened").hasMessageStartingWith("boom").hasCauseInstanceOf(IllegalArgumentException.class);
        assertThatCode(() -> { }).doesNotThrowAnyException();
        assertThatThrownBy(() -> { throw new IllegalStateException("bad state"); })
            .isExactlyInstanceOf(IllegalStateException.class).hasMessage("bad state");
        AssertionError failure = assertThrows(AssertionError.class, () -> assertThatCode(() -> {
            throw new RuntimeException("unexpected");
        }).doesNotThrowAnyException());
        assertTrue(failure.getMessage().contains("unexpected"));
        AssertionError npe = assertThrows(AssertionError.class, () -> assertThat((Object) null).isNotNull());
        assertTrue(npe.getMessage().contains("expected not null"));
    }
}`
  }]);
}

module.exports = { runAssertJStubFidelitySuite };
