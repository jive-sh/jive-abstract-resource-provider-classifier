import { v, type Infer } from "convex/values";
import { Option } from "effect";
import {
  defineResourceProvider,
  defineResourceType,
  OPERATION_DEFAULTS,
  segmentedId,
  type ComponentName,
  type ProviderComponentApi,
} from "jive-abstract-resource-provider";

const modelId = segmentedId({
  parts: [{ name: "model", allowed: /^[A-Za-z0-9][A-Za-z0-9._-]*$/ }],
  ignoresCase: false,
  reach: "model",
});

const question = v.union(
  v.object({ type: v.literal("yesNo"), instructions: v.union(v.string(), v.record(v.string(), v.string())) }),
  v.object({ type: v.literal("choice"), instructions: v.string(), criteria: v.record(v.string(), v.union(v.string(), v.null())) }),
);
const answer = v.union(v.number(), v.object({ choice: v.string(), confidence: v.number(), probabilities: v.record(v.string(), v.number()) }));
const result = v.union(
  v.object({
    status: v.literal("classified"),
    answers: v.record(v.string(), answer),
    model: v.string(),
    inputTokens: v.number(),
    outputTokens: v.number(),
  }),
  v.object({ status: v.literal("unavailable"), reason: v.string() }),
);

export type ClassifierQuestion = Infer<typeof question>;
export type ClassificationResult = Infer<typeof result>;

/** A model instance can be read or asked to classify. The system owns its lifecycle. */
export const classifier = defineResourceProvider({
  kind: "classifier",
  resourceTypes: {
    classifier: defineResourceType({
      module: "classifiers",
      label: "Classifiers",
      description: "Classification models a workflow asks questions of",
      spec: v.object({}),
      resource: v.object({ id: v.string() }),
      changes: v.object({}),
      parent: v.object({}),
      id: modelId,
      createdIn: { id: modelId, readId: () => Option.none(), write: (spec) => spec },
      listedIn: "everything",
      idAfterChanges: () => "unchanged",
      permissions: ["read", "classify"],
      requires: { get: "read", list: "read", create: "read", update: "read", remove: "read" },
      operations: {
        classify: { ...OPERATION_DEFAULTS, args: { state: v.any(), questions: v.record(v.string(), question) }, returns: result, requires: "classify" },
      },
    }),
  },
});

export type ClassifierComponentApi<Name extends ComponentName = ComponentName> = ProviderComponentApi<typeof classifier, Name>;
