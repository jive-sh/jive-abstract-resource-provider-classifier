# Jive classification provider

A workflow binds a resource of provider and type `classifier` to a model id. Its `classify` grant allows `classifiers.classify`. The optional `read` grant allows model discovery with `get` and `list`. The external system manages model creation, updates, and removal.

The classify operation accepts a model id, JSON state, and named questions. A `yesNo` question returns the probability of yes. A `choice` question returns the selected label, confidence, and probabilities by label. Multiple questions share one request and its model and usage metadata.

## Workflow steps

Declare the resource in the workflow and list it alongside `Resources` in the step's access. Install `@jive-sh/workflow-platform` 1.12.0 or newer. Use the resource name from the workflow declaration and the model id from its binding.

```ts
import { classifierClient } from "jive-abstract-connector-classifier/client/index.ts";

const jev = classifierClient({ resource: "skillJudge", model: "jev-latest" });
const result = yield* jev.ask({
  state: "Use the documented API.",
  questions: {
    route: { type: "choice", instructions: "Where should this go?", criteria: { keep: null, revise: "Needs changes" } },
    relevant: { type: "noul", instructions: "Does this apply?" },
  },
});
```

The client preserves the Jev `ask` input and result shape used by skill refinement, including its `noul` spelling. It reports an upstream outage as `ClassifierUnavailable` so the workflow can map it to its existing outside-service policy. A refusal or invalid reply fails with `ClassificationFailed`, and the platform's transport errors propagate as `ResourceCallFailed`.

The published abstract includes the `jive-connector-classifier` CLI to scaffold, build, and audit implementations.
