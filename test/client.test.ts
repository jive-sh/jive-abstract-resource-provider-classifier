import { expect, spyOn, test } from "bun:test";
import { Resources } from "@jive-sh/workflow-platform";
import { Resources as LegacyResources } from "workflow-platform-2";
import { Effect, Option } from "effect";
import { classifierClient } from "../client/index";

const client = classifierClient({ resource: "skillJudge" });
const input = {
  state: { text: "Use the documented API." },
  questions: {
    applicable: { type: "noul", instructions: { question: "Does this apply?" } },
    route: { type: "choice", instructions: "Which route?", criteria: { keep: Option.none(), revise: Option.some("Needs changes") } },
  },
} as const;

const ask = (call: Resources.IResources["call"]) => client.ask(input).pipe(Effect.provideService(Resources.Resources, { call }));

test("uses the host platform's Resources service once without contacting a provider", async () => {
  expect(Resources.Resources === LegacyResources.Resources).toBe(Option.exists(Option.fromUndefinedOr(Bun.env["PLATFORM_V2"]), (flag) => flag === "1"));
  const fetch = spyOn(globalThis, "fetch").mockRejectedValue(new Error("unexpected provider request"));
  try {
    const failure = new Resources.ResourceCallFailed({ resource: "skillJudge", call: "classifiers.classify", cause: "offline" });
    let calls = 0;
    const reply = await Effect.runPromise(
      Effect.flip(
        ask(function* () {
          calls++;
          return yield* Effect.fail(failure);
        }),
      ),
    );
    expect(reply).toBe(failure);
    expect(calls).toBe(1);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});

test("calls the declared resource without a model id and reads the typed answers", async () => {
  const reply = await Effect.runPromise(
    ask(function* (request) {
      // As JSON, since a connector gets null for a label that needs no explaining.
      expect(JSON.stringify(request)).toBe(
        '{"resource":"skillJudge","module":"classifiers","function":"classify","args":{"state":{"text":"Use the documented API."},' +
          '"questions":{"applicable":{"type":"yesNo","instructions":{"question":"Does this apply?"}},' +
          '"route":{"type":"choice","instructions":"Which route?","criteria":{"keep":null,"revise":"Needs changes"}}}}}',
      );
      return {
        status: "classified",
        answers: { applicable: 0.99, route: { choice: "keep", confidence: 0.8, probabilities: { keep: 0.8, revise: 0.2 } } },
        model: "jev-version",
        inputTokens: 21,
        outputTokens: 2,
      };
    }),
  );
  const choice: "keep" | "revise" = reply.answers.route.choice;
  expect(choice).toBe("keep");
  expect(reply.answers.applicable).toBe(0.99);
  expect(reply.model).toBe("jev-version");
  expect(reply.inputTokens).toBe(21);
});

test("distinguishes a transient outage from a gate refusal", async () => {
  for (const [status, tag] of [
    ["unavailable", "ClassifierUnavailable"],
    ["refused", "ClassificationFailed"],
  ] as const) {
    const failure = await Effect.runPromise(
      Effect.flip(
        ask(function* () {
          return { status, reason: "blocked" };
        }),
      ),
    );
    expect(failure).toMatchObject({ _tag: tag, reason: "blocked" });
  }
});

test("rejects a reply with a choice outside the requested labels", async () => {
  const failure = await Effect.runPromise(
    Effect.flip(
      ask(function* () {
        return {
          status: "classified",
          answers: { applicable: 0.99, route: { choice: "other", confidence: 0.8, probabilities: { keep: 0.8, revise: 0.2 } } },
          model: "jev-version",
          inputTokens: 21,
          outputTokens: 2,
        };
      }),
    ),
  );
  expect(failure).toMatchObject({ _tag: "ClassificationFailed", reason: expect.stringContaining("route") });
});

const keep = { choice: "keep", confidence: 0.8, probabilities: { keep: 0.8, revise: 0.2 } } as const;
const replying = (answers: unknown) =>
  ask(function* () {
    return { status: "classified", answers, model: "jev-version", inputTokens: 21, outputTokens: 2 };
  });

test("answers what was asked and nothing else", async () => {
  const reply = await Effect.runPromise(replying({ unasked: 0.5, route: keep, applicable: 0.99 }));
  expect(reply).toEqual({ answers: { applicable: 0.99, route: keep }, model: "jev-version", inputTokens: 21, outputTokens: 2 });
});

test.each([
  { problem: "no answer", answers: { applicable: 0.99 }, question: "route" },
  { problem: "a probability for a choice", answers: { applicable: 0.99, route: 0.5 }, question: "route" },
  { problem: "a choice for a yes or no", answers: { applicable: keep, route: keep }, question: "applicable" },
  { problem: "a label with no probability", answers: { applicable: 0.99, route: { ...keep, probabilities: { keep: 1 } } }, question: "route" },
  { problem: "a probability of another label", answers: { applicable: 0.99, route: { ...keep, probabilities: { keep: 0.8, other: 0.2 } } }, question: "route" },
  { problem: "a label more", answers: { applicable: 0.99, route: { ...keep, probabilities: { keep: 0.8, revise: 0.1, other: 0.1 } } }, question: "route" },
])("fails on $problem, naming the question", async ({ answers, question }) => {
  const failure = await Effect.runPromise(Effect.flip(replying(answers)));
  expect(failure).toMatchObject({ _tag: "ClassificationFailed", reason: `the classifier returned an invalid answer for ${question}` });
});

test("fails on a probability that is none", async () => {
  const failure = await Effect.runPromise(Effect.flip(replying({ applicable: 1.5, route: keep })));
  expect(failure).toMatchObject({ _tag: "ClassificationFailed", reason: "the classifier returned an invalid reply" });
});
