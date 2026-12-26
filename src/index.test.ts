import { describe, expect, expectTypeOf, test } from "bun:test";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { Option, Result, Schema } from "effect";
import {
  extractResourceProviderManifest,
  isSafeId,
  ResourceProviderManifestSchema,
  validateResourceProvider,
  type OperationDefinition,
} from "jive-abstract-resource-provider";
import * as providerModule from "./index";
import {
  classifier,
  type ClassificationResult,
  type ClassifierComponentApi,
  type ClassifierQuestion,
} from "./index";

const { classifier: resourceType } = classifier.resourceTypes;
const jev = { id: "Jev-v1.2_beta", reach: "jev-v1.2_beta", parts: { model: "Jev-v1.2_beta" } };

describe("classifier resource type and model id", () => {
  test("parses case-sensitive model ids and rejects unsafe input", () => {
    expect(resourceType.id.parseId("Jev-v1.2_beta")).toEqual(Option.some(jev));
    expect(isSafeId(jev)).toBe(true);
    for (const text of [".hidden", "-leading", "a/b", "*"]) expect(resourceType.id.parseId(text)).toEqual(Option.none());

    expect(resourceType.createdIn.readId({})).toEqual(Option.none());
    expect(resourceType.createdIn.write({}, jev)).toEqual({});
    expect(resourceType.listedIn).toBe("everything");
    expect(resourceType.idAfterChanges(jev, {})).toBe("unchanged");
  });
});

describe("jive-abstract-resource-provider contract validation", () => {
  const source = { packageName: "jive-resource-provider-classifier", maybeConfiguredKind: Option.none() };

  test("extractResourceProviderManifest discovers classifier as the single provider export", () => {
    const manifest = Result.getOrThrow(extractResourceProviderManifest({ ...source, entry: providerModule }));
    expect(manifest.kind).toBe("classifier");
    expect(manifest.exportName).toBe("classifier");
    expect(manifest.resourceTypes.map(({ name, module, idParts }) => ({ name, module, idParts }))).toEqual([
      { name: "classifier", module: "classifiers", idParts: Option.some(["model"]) },
    ]);

    const published = Schema.encodeSync(ResourceProviderManifestSchema)(manifest);
    expect(Schema.decodeUnknownSync(ResourceProviderManifestSchema, { onExcessProperty: "error" })(published)).toEqual(manifest);
  });

  test("validateResourceProvider succeeds directly on classifier", () => {
    const validated = validateResourceProvider({ ...source, provider: classifier, exportName: "classifier" });
    expect(Result.isSuccess(validated)).toBe(true);
  });
});

describe("ClassifierComponentApi and exported types", () => {
  test("type-checks component modules, classify operation, and exported types", () => {
    type Classifiers = ClassifierComponentApi["classifiers"];
    expectTypeOf<keyof ClassifierComponentApi>().toEqualTypeOf<"connection" | "classifiers">();
    expectTypeOf<keyof Classifiers>().toEqualTypeOf<"create" | "get" | "list" | "update" | "remove" | "classify">();
    expectTypeOf<FunctionArgs<Classifiers["classify"]>["questions"]>().toEqualTypeOf<Record<string, ClassifierQuestion>>();
    expectTypeOf<FunctionReturnType<Classifiers["classify"]>>().toEqualTypeOf<ClassificationResult | { status: "refused"; reason: string }>();
  });
});

describe("what a grant on a classifier is checked against", () => {
  test("a model is read back into the same id", () => {
    expect(resourceType.id.fromParts(jev.parts)).toEqual(Option.some(jev));
  });

  test.each(["", "*", "..", ".jev", "-jev", "_jev", "jev/1", "jev 1", "jev?1", "jev%31"])("%p names no model", (text) => {
    expect(resourceType.id.parseId(text)).toEqual(Option.none());
    expect(resourceType.id.fromParts({ model: text })).toEqual(Option.none());
  });

  test("asking a model needs classify, which reads none", () => {
    expect(resourceType.createdIn.id).toBe(resourceType.id);
    expect(resourceType.permissions).toEqual(["read", "classify"]);
    expect(resourceType.requires).toEqual({ create: "read", get: "read", list: "read", update: "read", remove: "read" });
    const definitions: Readonly<Record<string, OperationDefinition>> = resourceType.operations;
    expect(Object.entries(definitions).map(([name, { requires, authorizeOn, idArguments }]) => ({ name, requires, authorizeOn, idArguments }))).toEqual([
      { name: "classify", requires: "classify", authorizeOn: "resource", idArguments: [] },
    ]);
  });
});
