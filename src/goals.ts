import { existsSync, readFileSync } from "fs";
import { extname, resolve } from "path";
import { z } from "zod";
import { chiefOfStaffProfile } from "./config.js";

const goalPrioritySchema = z.object({
  name: z.string().trim().min(1),
  rank: z.number().int().positive(),
  description: z.string().trim().min(1),
  timeTarget: z.string().trim().min(1),
});

const goalsDocumentSchema = z.object({
  priorities: z.array(goalPrioritySchema),
});

export type GoalPriority = z.infer<typeof goalPrioritySchema>;
export type GoalsDocument = z.infer<typeof goalsDocumentSchema>;

export interface GoalsSnapshot {
  sourcePath: string;
  sourceType: "yaml" | "frontmatter";
  exists: boolean;
  priorities: GoalPriority[];
}

function stripQuotes(value: string): string {
  return value.trim().replace(/^["']|["']$/g, "").trim();
}

function parseField(line: string): { key: string; value: string } | null {
  const match = line.match(/^([A-Za-z0-9_-]+):\s*(.+?)\s*$/);
  if (!match) {
    return null;
  }

  return {
    key: match[1],
    value: stripQuotes(match[2]),
  };
}

export function extractGoalsYaml(content: string): { yaml: string; sourceType: "yaml" | "frontmatter" } {
  const normalized = content.replace(/\r\n/g, "\n");
  const frontmatterMatch = normalized.match(/^---\n([\s\S]*?)\n---(?:\n|$)/);
  if (frontmatterMatch) {
    return {
      yaml: frontmatterMatch[1],
      sourceType: "frontmatter",
    };
  }

  return {
    yaml: normalized,
    sourceType: "yaml",
  };
}

export function parseGoalsYaml(content: string): GoalsDocument {
  const normalized = content.replace(/\r\n/g, "\n");
  const lines = normalized.split("\n");
  const priorities: Array<Record<string, string>> = [];
  let inPriorities = false;
  let current: Record<string, string> | null = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    if (!inPriorities) {
      if (trimmed === "priorities:") {
        inPriorities = true;
      }
      continue;
    }

    if (/^- /.test(trimmed)) {
      if (current) {
        priorities.push(current);
      }
      current = {};
      const inlineField = parseField(trimmed.slice(2));
      if (inlineField) {
        current[inlineField.key] = inlineField.value;
      }
      continue;
    }

    if (!rawLine.startsWith(" ") && !rawLine.startsWith("\t")) {
      break;
    }

    if (!current) {
      continue;
    }

    const field = parseField(trimmed);
    if (field) {
      current[field.key] = field.value;
    }
  }

  if (current) {
    priorities.push(current);
  }

  const parsed = goalsDocumentSchema.parse({
    priorities: priorities.map((priority) => ({
      name: priority.name ?? "",
      rank: Number(priority.rank),
      description: priority.description ?? "",
      timeTarget: priority.time_target ?? priority.timeTarget ?? "",
    })),
  });

  return {
    priorities: [...parsed.priorities].sort((left, right) => left.rank - right.rank),
  };
}

export function getGoals(goalsPath = chiefOfStaffProfile.goalsPath): GoalsSnapshot {
  const sourcePath = resolve(goalsPath);
  const markdownLike = extname(sourcePath).toLowerCase() === ".md";

  if (!existsSync(sourcePath)) {
    return {
      sourcePath,
      sourceType: markdownLike ? "frontmatter" : "yaml",
      exists: false,
      priorities: [],
    };
  }

  const content = readFileSync(sourcePath, "utf-8");
  const extracted = extractGoalsYaml(content);
  const parsed = parseGoalsYaml(extracted.yaml);

  return {
    sourcePath,
    sourceType: markdownLike ? "frontmatter" : extracted.sourceType,
    exists: true,
    priorities: parsed.priorities,
  };
}
