# jive-resource-provider-classifier

The Jive resource provider for classifiers: models a workflow asks to pick among typed options, such as TypeSafe AI's
Jev. It defines what every classifier looks like to Jive: its resource type, the permissions a grant can give on it,
and the `classify` function a connector exposes for it. A connector for a real system, such as
`jive-connector-typesafe`, implements it, so a workflow step asks every classifier the same way, and the Jive app shows
the same name for classifiers on every classifier connector's page. It also ships a typed client a workflow step calls.

This package extends [`jive-abstract-resource-provider`](https://www.npmjs.com/package/jive-abstract-resource-provider),
which provides `defineResourceProvider`, `defineResourceType`, `segmentedId`, and the `jive-resource-provider` CLI.
Signing in, the gate that checks every call, and `defineConnector` belong to
[`jive-abstract-connector`](https://github.com/jive-sh/jive-abstract-connector).

## Resource types

| Type | Label | Module | Is | Permissions |
| --- | --- | --- | --- | --- |
| `classifier` | Classifiers | `classifiers` | A classification model a workflow asks questions of | `read` (get, list), `classify` (`classify`) |

The organization binds a workflow's named classifier to a model. The `classify` grant allows
`classifiers.classify`. The optional `read` grant allows model discovery with `get` and `list`. The outside system
manages creating, updating and removing models, so a connector refuses those.

The connector's `classify` function takes a model ID, JSON state, and named questions. A `yesNo` question returns the
probability of yes. A `choice` question returns the chosen label, its confidence, and the probability of each label.
One request covers all questions. The reply includes the model and token usage.

## Workflow steps

Install `@jive-sh/workflow-platform` `^2.2.0` or `^4.0.0` to use the workflow client.

Declare `skillJudge` in the workflow's `resources` and give the step access to it and the platform's
`Resources.Resources` service. The organization resolves `skillJudge` to the bound model.

```ts
import { Resources } from "@jive-sh/workflow-platform";
import { Option } from "effect";
import { classifierClient } from "jive-resource-provider-classifier/client/index.ts";

const resources = {
  skillJudge: { provider: "classifier", type: "classifier", permissions: ["classify"] },
};
const access = { services: [Resources.Resources], resources: ["skillJudge"] };

// Inside the step's run generator
const jev = classifierClient({ resource: "skillJudge" });
const result = yield* jev.ask({
  state: "Use the documented API.",
  questions: {
    route: { type: "choice", instructions: "Where should this go?", criteria: { keep: Option.none(), revise: Option.some("Needs changes") } },
    relevant: { type: "noul", instructions: "Does this apply?" },
  },
});
```

The client keeps the Jev `ask` input and result shape skill refinement uses, including its `noul` spelling. A label that
needs no explaining has `Option.none()` for its criterion, which the connector gets as null. The client reports
an outage of the outside system as `ClassifierUnavailable`, so the workflow can map it to its policy for outside
services. A refusal or an invalid reply fails with `ClassificationFailed`, and the platform's transport errors
propagate as `ResourceCallFailed`.

## Implementing it

A connector lists this provider with every other provider its account offers, under one sign-in:

```ts
import { defineConnector } from "jive-abstract-connector";
import { classifier } from "jive-resource-provider-classifier";

export const connector = defineConnector({ providers: [classifier], system });
```

Its component then exposes `ClassifierComponentApi`, and the connector's build fails when the component's functions
differ from it.

## Developing

```sh
bun install
bun run jive:cicd:get-config
bun run jive:cicd:build
bun run jive:cicd:audit
bun run validate
```
