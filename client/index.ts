import { Resources } from "@jive-sh/workflow-platform";
import { Data, Effect, Option, pipe, Record, Schema } from "effect";

export interface YesNoQuestion {
  readonly type: "noul";
  readonly instructions: string | Readonly<Record<string, string>>;
}

export interface ChoiceQuestion<Label extends string = string> {
  readonly type: "choice";
  readonly instructions: string;
  /** Each label an answer may choose, with when to choose it; none for one that needs no explaining. */
  readonly criteria: Readonly<Record<Label, Option.Option<string>>>;
}

export type JevQuestion = YesNoQuestion | ChoiceQuestion;
export interface ChoiceAnswer<Label extends string = string> {
  readonly choice: Label;
  readonly confidence: number;
  readonly probabilities: Readonly<Record<Label, number>>;
}
export type AnswerOf<Q> = Q extends ChoiceQuestion<infer Label> ? ChoiceAnswer<Label> : Q extends YesNoQuestion ? number : never;

type Questions = Readonly<Record<string, JevQuestion>>;
type AnswersOf<Q extends Questions> = { readonly [Key in keyof Q]: AnswerOf<Q[Key]> };

export interface JevAnswers<Q extends Questions> {
  readonly answers: AnswersOf<Q>;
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
type Answer = typeof Answer.Type;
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

/** Questions as a connector gets them: `noul` is its `yesNo`, and a label that needs no explaining has null. */
const encodeQuestions = Schema.encodeSync(
  Schema.Record(
    Schema.String,
    Schema.Union([
      Schema.Struct({
        type: Schema.Literal("yesNo").transform("noul"),
        instructions: Schema.Union([Schema.String, Schema.Record(Schema.String, Schema.String)]),
      }),
      Schema.Struct({
        type: Schema.Literal("choice"),
        instructions: Schema.String,
        criteria: Schema.Record(Schema.String, Schema.OptionFromNullOr(Schema.String)),
      }),
    ]),
  ),
);

const isAnswerTo = (question: JevQuestion, answer: Answer): boolean => {
  if (question.type === "noul") return typeof answer === "number";
  const labels = Object.keys(question.criteria);
  return (
    typeof answer === "object" &&
    Object.hasOwn(question.criteria, answer.choice) &&
    labels.length === Object.keys(answer.probabilities).length &&
    labels.every((label) => Object.hasOwn(answer.probabilities, label))
  );
};

/** The questions with no answer, or with one of another kind than they ask for. */
const findUnanswered = (questions: Questions, answers: Readonly<Record<string, Answer>>): ReadonlyArray<string> =>
  Object.keys(Record.filter(questions, (question, key) => !Option.exists(Record.get(answers, key), (answer) => isAnswerTo(question, answer))));

const answersEvery = <Q extends Questions>(questions: Q, answers: Readonly<Record<string, Answer>>): answers is AnswersOf<Q> =>
  findUnanswered(questions, answers).length === 0;

/** The organization resolves the declared resource name to a model. */
export const classifierClient = ({ resource }: { readonly resource: string }) => ({
  ask: <Q extends Questions>({ state, questions }: { readonly state: unknown; readonly questions: Q }) =>
    Effect.gen(function* () {
      const resources = yield* Resources.Resources;
      const raw = yield* resources.call({
        resource,
        module: "classifiers",
        function: "classify",
        args: { state, questions: encodeQuestions(questions) },
      });
      const reply = yield* pipe(
        Schema.decodeUnknownEffect(Reply)(raw),
        Effect.mapError(() => new ClassificationFailed({ reason: "the classifier returned an invalid reply" })),
      );
      if (reply.status !== "classified") {
        return yield* Effect.fail(
          reply.status === "unavailable" ? new ClassifierUnavailable({ reason: reply.reason }) : new ClassificationFailed({ reason: reply.reason }),
        );
      }

      const answers = Record.filter(reply.answers, (_answer, key) => Object.hasOwn(questions, key));
      if (!answersEvery(questions, answers)) {
        return yield* Effect.fail(
          new ClassificationFailed({ reason: `the classifier returned an invalid answer for ${findUnanswered(questions, answers).join(", ")}` }),
        );
      }
      return { answers, model: reply.model, inputTokens: reply.inputTokens, outputTokens: reply.outputTokens };
    }),
});
