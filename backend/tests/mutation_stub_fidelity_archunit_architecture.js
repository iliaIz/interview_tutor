/**
 * Spec 75 4.6 (T22): architecture-level ArchUnit fidelity from compiled bytecode.
 * Proves onion/layered rules, deterministic slice-cycle paths, import options,
 * and fail-closed malformed bytecode analysis work through the real pipeline.
 */
const CASE3_FILES = [
  {
    path: 'src/test/java/com/stubs/adv/arch/ArchitectureRulesTest.java',
    content: `package com.stubs.adv.arch;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.library.Architectures;
import com.tngtech.archunit.library.OnionArchitecture;
import com.tngtech.archunit.library.dependencies.SlicesRuleDefinition;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.assertTrue;
public class ArchitectureRulesTest {
    private JavaClasses classes(String root) {
        return new ClassFileImporter().importPackages(root);
    }
    private OnionArchitecture onion(String root) {
        return Architectures.onionArchitecture()
            .domainModels(root + "..domain..")
            .applicationServices(root + "..application..")
            .adapter("web", root + "..adapter.web..")
            .adapter("db", root + "..adapter.db..");
    }
    @Test
    public void onionAcceptsCleanLayersAndReportsOuterDependency() {
        onion("com.stubs.adv.arch.clean").check(classes("com.stubs.adv.arch.clean"));
        String message = "";
        try {
            onion("com.stubs.adv.arch.bad").check(classes("com.stubs.adv.arch.bad"));
        } catch (AssertionError expected) {
            message = expected.getMessage();
        }
        assertTrue(message.contains("LeakyDomain"), message);
        assertTrue(message.contains("OrderRepository"), message);
        assertTrue(message.contains("adapter:db"), message);
    }
    @Test
    public void layeredMayOnlyAccessAndMayNotAccessAnyLayerAreEnforced() {
        JavaClasses clean = classes("com.stubs.adv.arch.clean");
        Architectures.layeredArchitecture()
            .layer("Api").definedBy("com.stubs.adv.arch.clean.adapter.web..")
            .layer("Domain").definedBy("com.stubs.adv.arch.clean.domain..")
            .layer("Db").definedBy("com.stubs.adv.arch.clean.adapter.db..")
            .whereLayer("Api").mayOnlyAccessLayers("Domain")
            .whereLayer("Domain").mayNotAccessAnyLayer()
            .check(clean);
        String message = "";
        try {
            Architectures.layeredArchitecture()
                .layer("Api").definedBy("com.stubs.adv.arch.bad.adapter.web..")
                .layer("Domain").definedBy("com.stubs.adv.arch.bad.domain..")
                .layer("Db").definedBy("com.stubs.adv.arch.bad.adapter.db..")
                .whereLayer("Domain").mayNotAccessAnyLayer()
                .check(classes("com.stubs.adv.arch.bad"));
        } catch (AssertionError expected) {
            message = expected.getMessage();
        }
        assertTrue(message.contains("LeakyDomain"), message);
        assertTrue(message.contains("Layer Domain"), message);
    }
    @Test
    public void sliceCyclesReportExactPathAndAcyclicSlicesPass() {
        JavaClasses cyclic = classes("com.stubs.adv.arch.cycle");
        String message = "";
        try {
            SlicesRuleDefinition.slices().matching("com.stubs.adv.arch.cycle.(*)..")
                .should().beFreeOfCycles().check(cyclic);
        } catch (AssertionError expected) {
            message = expected.getMessage();
        }
        assertTrue(message.contains("billing -> shipping -> billing"), message);
        assertTrue(message.contains("BillingFacade"), message);
        String second = "";
        try {
            SlicesRuleDefinition.slices().matching("com.stubs.adv.arch.cycle.(*)..")
                .should().beFreeOfCycles().check(cyclic);
        } catch (AssertionError expected) {
            second = expected.getMessage();
        }
        assertTrue(message.equals(second), "cycle evidence must be deterministic");
        String direct = "";
        try {
            SlicesRuleDefinition.slices().matching("com.stubs.adv.arch.cycle.(*)..")
                .should().notDependOnEachOther().check(cyclic);
        } catch (AssertionError expected) {
            direct = expected.getMessage();
        }
        assertTrue(direct.contains("Slice <billing> depends on slice <shipping>"), direct);
        SlicesRuleDefinition.slices().matching("com.stubs.adv.arch.acyclic.(*)..")
            .should().beFreeOfCycles().check(classes("com.stubs.adv.arch.acyclic"));
    }
}`
  },
  {
    path: 'src/main/java/com/stubs/adv/arch/clean/domain/OrderPolicy.java',
    content: `package com.stubs.adv.arch.clean.domain;
public class OrderPolicy { public String id() { return "policy"; } }`
  },
  {
    path: 'src/main/java/com/stubs/adv/arch/clean/application/OrderService.java',
    content: `package com.stubs.adv.arch.clean.application;
import com.stubs.adv.arch.clean.domain.OrderPolicy;
public class OrderService { private final OrderPolicy policy = new OrderPolicy(); }`
  },
  {
    path: 'src/main/java/com/stubs/adv/arch/clean/adapter/web/OrderController.java',
    content: `package com.stubs.adv.arch.clean.adapter.web;
import com.stubs.adv.arch.clean.application.OrderService;
import com.stubs.adv.arch.clean.domain.OrderPolicy;
public class OrderController { private OrderService service; private OrderPolicy policy; }`
  },
  {
    path: 'src/main/java/com/stubs/adv/arch/clean/adapter/db/OrderRepository.java',
    content: `package com.stubs.adv.arch.clean.adapter.db;
public class OrderRepository { }`
  },
  {
    path: 'src/main/java/com/stubs/adv/arch/bad/domain/LeakyDomain.java',
    content: `package com.stubs.adv.arch.bad.domain;
import com.stubs.adv.arch.bad.adapter.db.OrderRepository;
public class LeakyDomain { private OrderRepository repository; }`
  },
  {
    path: 'src/main/java/com/stubs/adv/arch/bad/adapter/db/OrderRepository.java',
    content: `package com.stubs.adv.arch.bad.adapter.db;
public class OrderRepository { }`
  },
  {
    path: 'src/main/java/com/stubs/adv/arch/cycle/billing/BillingFacade.java',
    content: `package com.stubs.adv.arch.cycle.billing;
import com.stubs.adv.arch.cycle.shipping.DispatchJob;
public class BillingFacade { private DispatchJob job; }`
  },
  {
    path: 'src/main/java/com/stubs/adv/arch/cycle/shipping/DispatchJob.java',
    content: `package com.stubs.adv.arch.cycle.shipping;
import com.stubs.adv.arch.cycle.billing.BillingFacade;
public class DispatchJob { private BillingFacade facade; }`
  },
  {
    path: 'src/main/java/com/stubs/adv/arch/acyclic/alpha/AAlpha.java',
    content: `package com.stubs.adv.arch.acyclic.alpha;
import com.stubs.adv.arch.acyclic.beta.BBeta;
public class AAlpha { private BBeta beta; }`
  },
  {
    path: 'src/main/java/com/stubs/adv/arch/acyclic/beta/BBeta.java',
    content: `package com.stubs.adv.arch.acyclic.beta;
public class BBeta { }`
  }
];

const CASE4_FILES = [
  {
    path: 'src/test/java/com/stubs/adv/filtered/ImportOptionAndMalformedTest.java',
    content: `package com.stubs.adv.filtered;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileAnalysisException;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
public class ImportOptionAndMalformedTest {
    @Test
    public void doNotIncludeTestsFiltersCompiledTestClasses() {
        JavaClasses all = new ClassFileImporter().importPackages("com.stubs.adv.filtered");
        assertTrue(all.get("com.stubs.adv.filtered.ProductionService") != null);
        assertTrue(all.get("com.stubs.adv.filtered.ProductionServiceTest") != null);
        JavaClasses productionOnly = new ClassFileImporter()
            .withImportOption(new ImportOption.DoNotIncludeTests())
            .importPackages("com.stubs.adv.filtered");
        assertTrue(productionOnly.get("com.stubs.adv.filtered.ProductionService") != null);
        assertEquals(null, productionOnly.get("com.stubs.adv.filtered.ProductionServiceTest"));
        JavaClasses predefined = new ClassFileImporter()
            .withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
            .importPackages("com.stubs.adv.filtered");
        assertEquals(productionOnly.size(), predefined.size());
    }
    @Test
    public void malformedClassBytesFailClosedWithExplicitAnalysisError() {
        boolean rejected = false;
        try {
            ClassFileImporter.registerClassBytes("com.stubs.adv.Broken", new byte[]{1, 2, 3, 4});
        } catch (ClassFileAnalysisException e) {
            rejected = e.getMessage() != null
                && e.getMessage().startsWith("CLASS_FILE_ANALYSIS_ERROR: ");
        }
        assertTrue(rejected, "malformed bytes must never silently register or pass");
    }
}`
  },
  {
    path: 'src/main/java/com/stubs/adv/filtered/ProductionService.java',
    content: `package com.stubs.adv.filtered;
public class ProductionService { public String ping() { return "pong"; } }`
  },
  {
    path: 'src/test/java/com/stubs/adv/filtered/ProductionServiceTest.java',
    content: `package com.stubs.adv.filtered;
public class ProductionServiceTest { }`
  }
];

async function runArchUnitArchitectureFidelitySuite(harness) {
  console.log('  --- Architecture & import-option ArchUnit fidelity (Spec 75 4.6 / T22) ---');
  await harness('ArchUnit onion, layered and deterministic slice-cycle rules', CASE3_FILES);
  await harness('ArchUnit import options and fail-closed malformed bytes', CASE4_FILES);
}

module.exports = { runArchUnitArchitectureFidelitySuite };
