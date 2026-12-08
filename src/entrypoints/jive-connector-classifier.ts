import { providerAbstract } from "jive-abstract-connector/tools/provider-abstract.ts";
import { runResourceCli } from "jive-abstract-connector/tools/resource-cli/public/cli.ts";
import { name, version } from "../../package.json";
import { classifier } from "../index";

runResourceCli({
  abstract: providerAbstract({ packageName: name, provider: classifier, exportName: "classifier", componentApiType: "ClassifierComponentApi" }),
  version,
});
