import { describe, expect, test } from "bun:test";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { Result, Schema } from "effect";
import {
  extractResourceProviderManifest,
  isSafeId,
  ResourceProviderManifestSchema,
  validateResourceProvider,
} from "jive-abstract-resource-provider";
import * as providerModule from "./index";
import {
  classifier,
  type ClassificationResult,
  type ClassifierComponentApi,
  type ClassifierQuestion,
} from "./index";

type AssertEqual<Actual, Expected> =
  (<T>() => T extends Actual ? 1 : 2) extends (<T>() => T extends Expected ? 1 : 2) ? true : false;

const assertType = <Check extends true>(_proof?: Check): void => {};

describe("classifier resource type and model id", () => {
  test("parses case-sensitive model ids and rejects unsafe input", () => {
    const { classifier: resourceType } = classifier.resourceTypes;
    const parsed = resourceType.id.parse("Jev-v1.2_beta");
    expect(parsed).not.toBeNull();
    expect(parsed!.id).toBe("Jev-v1.2_beta");
    expect(parsed!.reach).toBe("jev-v1.2_beta");
    expect(parsed!.parts).toEqual({ model: "Jev-v1.2_beta" });
    expect(isSafeId(parsed!)).toBe(true);

    expect(resourceType.id.parse(".hidden")).toBeNull();
    expect(resourceType.id.parse("-leading")).toBeNull();
    expect(resourceType.id.parse("a/b")).toBeNull();
    expect(resourceType.id.parse("*")).toBeNull();

    expect(resourceType.createdIn.read({})).toBeNull();
    expect(resourceType.createdIn.write({}, parsed!)).toEqual({});
    expect(resourceType.listedIn.read({})).toBe("everything");
    expect(resourceType.idAfter(parsed!, {})).toBe("unchanged");
  });
});

describe("jive-abstract-resource-provider contract validation", () => {
  test("extractResourceProviderManifest discovers classifier as the single provider export", () => {
    const extracted = extractResourceProviderManifest({
      packageName: "jive-resource-provider-classifier",
      entry: providerModule,
    });
    expect(Result.isSuccess(extracted)).toBe(true);
    if (Result.isFailure(extracted)) return;

    const manifest = extracted.success;
    expect(manifest.kind).toBe("classifier");
    expect(manifest.exportName).toBe("classifier");
    expect(manifest.resourceTypes.map((rt) => rt.name)).toEqual(["classifier"]);
    expect(manifest.resourceTypes.map((rt) => rt.module)).toEqual(["classifiers"]);
    expect(manifest.resourceTypes[0]!.permissions).toEqual(["read", "classify"]);
    expect(manifest.resourceTypes[0]!.idParts).toEqual(["model"]);
    expect(manifest.resourceTypes[0]!.operations.map((op) => ({ name: op.name, requires: op.requires }))).toEqual([
      { name: "classify", requires: "classify" },
    ]);

    expect(() =>
      Schema.decodeUnknownSync(ResourceProviderManifestSchema, { onExcessProperty: "error" })(manifest),
    ).not.toThrow();
  });

  test("validateResourceProvider succeeds directly on classifier", () => {
    const validated = validateResourceProvider({
      provider: classifier,
      exportName: "classifier",
      packageName: "jive-resource-provider-classifier",
    });
    expect(Result.isSuccess(validated)).toBe(true);
  });
});

describe("ClassifierComponentApi and exported types", () => {
  test("type-checks component modules, classify operation, and exported types", () => {
    type Api = ClassifierComponentApi;
    assertType<AssertEqual<keyof Api, "connection" | "classifiers">>();
    assertType<
      AssertEqual<keyof Api["classifiers"], "create" | "get" | "list" | "update" | "remove" | "classify">
    >();
    assertType<
      AssertEqual<FunctionArgs<Api["classifiers"]["classify"]>["questions"], Record<string, ClassifierQuestion>>
    >();
    assertType<
      AssertEqual<
        FunctionReturnType<Api["classifiers"]["classify"]>,
        ClassificationResult | { status: "refused"; reason: string }
      >
    >();
  });
});
