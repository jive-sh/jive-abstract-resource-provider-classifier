import { Resources } from "@jive-sh/workflow-platform";
import { Data, Effect, Schema } from "effect";

export interface YesNoQuestion {
  readonly type: "noul";
  readonly instructions: string | Readonly<Record<string, string>>;
}

export interface ChoiceQuestion<Label extends string = string> {
  readonly type: "choice";
  readonly instructions: string;
  readonly criteria: Readonly<Record<Label, string | null>>;
}

export type JevQuestion = YesNoQuestion | ChoiceQuestion;
export interface ChoiceAnswer<Label extends string = string> {
  readonly choice: Label;
  readonly confidence: number;
  readonly probabilities: Readonly<Record<Label, number>>;
}
export type AnswerOf<Q> = Q extends ChoiceQuestion<infer Label> ? ChoiceAnswer<Label> : Q extends YesNoQuestion ? number : never;

export interface JevAnswers<Q extends Readonly<Record<string, JevQuestion>>> {
  readonly answers: { readonly [Key in keyof Q]: AnswerOf<Q[Key]> };
  readonly model: string;
  readonly inputTokens: number;
  readonly outputTokens: number;
}

export class ClassificationFailed extends Data.TaggedError("ClassificationFailed")<{ readonly reason: string }> {}
export class ClassifierUnavailable extends Data.TaggedError("ClassifierUnavailable")<{ readonly reason: string }> {}

const Probability = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 }));
const Answer = Schema.Union([
  Probability,
  Schema.Struct({ choice: Schema.String, confidence: Probability, probabilities: Schema.Record(Schema.String, Probability) }),
]);
const Reply = Schema.Union([
  Schema.Struct({
    status: Schema.Literal("classified"),
    answers: Schema.Record(Schema.String, Answer),
    model: Schema.String,
    inputTokens: Schema.Finite,
    outputTokens: Schema.Finite,
  }),
  Schema.Struct({ status: Schema.Literals(["refused", "unavailable"]), reason: Schema.String }),
]);

/** Bind the workflow's declared resource name and the model id named by its grant. */
export const classifierClient = ({ resource, model }: { readonly resource: string; readonly model: string }) => ({
  ask: <Q extends Readonly<Record<string, JevQuestion>>>({ state, questions }: { readonly state: unknown; readonly questions: Q }) =>
    Effect.gen(function* () {
      const resources = yield* Resources.Resources;
      const raw = yield* resources.call({
        resource,
        module: "classifiers",
        function: "classify",
        args: {
          id: model,
          state,
          questions: Object.fromEntries(Object.entries(questions).map(([key, question]) => [
            key, question.type === "noul" ? { ...question, type: "yesNo" } : question,
          ])),
        },
      });
      const reply = yield* Schema.decodeUnknownEffect(Reply)(raw).pipe(
        Effect.mapError(() => new ClassificationFailed({ reason: "the classifier returned an invalid reply" })),
      );
      if (reply.status !== "classified") {
        return yield* Effect.fail(reply.status === "unavailable"
          ? new ClassifierUnavailable({ reason: reply.reason })
          : new ClassificationFailed({ reason: reply.reason }));
      }

      for (const [key, question] of Object.entries(questions)) {
        const answer = Object.hasOwn(reply.answers, key) ? reply.answers[key] : undefined;
        if (question.type === "noul" && typeof answer === "number") continue;
        if (question.type === "choice" && typeof answer === "object"
          && Object.hasOwn(question.criteria, answer.choice)
          && Object.keys(question.criteria).length === Object.keys(answer.probabilities).length
          && Object.keys(question.criteria).every((label) => Object.hasOwn(answer.probabilities, label))) continue;
        return yield* Effect.fail(new ClassificationFailed({ reason: `the classifier returned an invalid answer for ${key}` }));
      }
      const answers = Object.fromEntries(Object.keys(questions).map((key) => [key, reply.answers[key]]));
      return { answers: answers as JevAnswers<Q>["answers"], model: reply.model, inputTokens: reply.inputTokens, outputTokens: reply.outputTokens };
    }),
});
