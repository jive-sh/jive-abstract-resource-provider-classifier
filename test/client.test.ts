import { expect, test } from "bun:test";
import { Resources } from "@jive-sh/workflow-platform";
import { Effect } from "effect";
import { classifierClient } from "../client/index";

const client = classifierClient({ resource: "skillJudge", model: "jev-latest" });
const input = {
  state: { text: "Use the documented API." },
  questions: {
    applicable: { type: "noul", instructions: { question: "Does this apply?" } },
    route: { type: "choice", instructions: "Which route?", criteria: { keep: null, revise: "Needs changes" } },
  },
} as const;

const ask = (call: Resources.IResources["call"]) => client.ask(input).pipe(Effect.provideService(Resources.Resources, { call }));

test("calls the declared resource with a model id and reads the typed answers", async () => {
  const reply = await Effect.runPromise(ask(function* (request) {
    expect(request).toEqual({
      resource: "skillJudge",
      module: "classifiers",
      function: "classify",
      args: { id: "jev-latest", state: input.state, questions: { ...input.questions, applicable: { ...input.questions.applicable, type: "yesNo" } } },
    });
    return {
      status: "classified",
      answers: { applicable: 0.99, route: { choice: "keep", confidence: 0.8, probabilities: { keep: 0.8, revise: 0.2 } } },
      model: "jev-version",
      inputTokens: 21,
      outputTokens: 2,
    };
  }));
  const choice: "keep" | "revise" = reply.answers.route.choice;
  expect(choice).toBe("keep");
  expect(reply.answers.applicable).toBe(0.99);
  expect(reply.model).toBe("jev-version");
  expect(reply.inputTokens).toBe(21);
});

test("distinguishes a transient outage from a gate refusal", async () => {
  for (const [status, tag] of [["unavailable", "ClassifierUnavailable"], ["refused", "ClassificationFailed"]] as const) {
    const failure = await Effect.runPromise(Effect.flip(ask(function* () { return { status, reason: "blocked" }; })));
    expect(failure).toMatchObject({ _tag: tag, reason: "blocked" });
  }
});

test("rejects a reply with a choice outside the requested labels", async () => {
  const failure = await Effect.runPromise(Effect.flip(ask(function* () {
    return {
      status: "classified",
      answers: { applicable: 0.99, route: { choice: "other", confidence: 0.8, probabilities: { keep: 0.8, revise: 0.2 } } },
      model: "jev-version",
      inputTokens: 21,
      outputTokens: 2,
    };
  })));
  expect(failure).toMatchObject({ _tag: "ClassificationFailed", reason: expect.stringContaining("route") });
});
