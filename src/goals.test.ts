import assert from "node:assert/strict";
import { test } from "node:test";
import { extractGoalsYaml, parseGoalsYaml } from "./goals.js";

test("parseGoalsYaml reads ranked priorities from goals.yaml", () => {
  const parsed = parseGoalsYaml(`
priorities:
  - name: "Team development"
    rank: 2
    description: "Upskill team on Azure AI"
    time_target: "20%"
  - name: "Contoso EBC"
    rank: 1
    description: "Close the Contoso deal by Q3"
    time_target: "30%"
`);

  assert.deepEqual(parsed.priorities, [
    {
      name: "Contoso EBC",
      rank: 1,
      description: "Close the Contoso deal by Q3",
      timeTarget: "30%",
    },
    {
      name: "Team development",
      rank: 2,
      description: "Upskill team on Azure AI",
      timeTarget: "20%",
    },
  ]);
});

test("extractGoalsYaml pulls YAML frontmatter from an Obsidian note", () => {
  const extracted = extractGoalsYaml(`---
priorities:
  - name: "Customer follow-through"
    rank: 1
    description: "Keep exec follow-through tight"
    time_target: "40%"
---
# Goals

Body text that Max should ignore.
`);

  assert.equal(extracted.sourceType, "frontmatter");
  assert.deepEqual(parseGoalsYaml(extracted.yaml).priorities, [
    {
      name: "Customer follow-through",
      rank: 1,
      description: "Keep exec follow-through tight",
      timeTarget: "40%",
    },
  ]);
});
