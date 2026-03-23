import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { MAX_HOME } from "../paths.js";

export const GOAL_PRIORITIES = ["critical", "high", "normal", "low"] as const;
export type GoalPriority = typeof GOAL_PRIORITIES[number];

export interface Goal {
  id: string;
  title: string;
  priority: GoalPriority;
  deadline?: string;
  description?: string;
}

export interface GoalPriorities {
  critical: Goal[];
  high: Goal[];
  normal: Goal[];
  low: Goal[];
}

function parseSimpleYamlList(content: string): Goal[] {
  const normalized = content.replace(/\r\n/g, "\n").trim();
  if (!normalized) {
    return [];
  }

  const lines = normalized.split("\n");
  const goals: Goal[] = [];
  let current: Partial<Goal> | undefined;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      continue;
    }

    if (trimmed.startsWith("- ")) {
      if (current?.id && current.title && current.priority) {
        goals.push(current as Goal);
      }
      current = {};
      const inline = trimmed.slice(2);
      const separator = inline.indexOf(":");
      if (separator > 0) {
        const key = inline.slice(0, separator).trim();
        const value = inline.slice(separator + 1).trim().replace(/^["']|["']$/g, "");
        assignGoalField(current, key, value);
      }
      continue;
    }

    if (!current) {
      return [];
    }

    const separator = trimmed.indexOf(":");
    if (separator <= 0) {
      return [];
    }
    const key = trimmed.slice(0, separator).trim();
    const value = trimmed.slice(separator + 1).trim().replace(/^["']|["']$/g, "");
    assignGoalField(current, key, value);
  }

  if (current?.id && current.title && current.priority) {
    goals.push(current as Goal);
  }

  return goals.filter((goal) => GOAL_PRIORITIES.includes(goal.priority));
}

function assignGoalField(target: Partial<Goal>, key: string, value: string): void {
  switch (key) {
    case "id":
      target.id = value;
      break;
    case "title":
      target.title = value;
      break;
    case "priority":
      if (GOAL_PRIORITIES.includes(value as GoalPriority)) {
        target.priority = value as GoalPriority;
      }
      break;
    case "deadline":
      target.deadline = value || undefined;
      break;
    case "description":
      target.description = value || undefined;
      break;
  }
}

export function loadGoals(goalsPath = join(MAX_HOME, "goals.yaml")): Goal[] {
  const resolvedPath = resolve(goalsPath);
  if (!existsSync(resolvedPath)) {
    return [];
  }

  try {
    return parseSimpleYamlList(readFileSync(resolvedPath, "utf-8"));
  } catch {
    return [];
  }
}

export function getGoalPriorities(goals: Goal[] = loadGoals()): GoalPriorities {
  return goals.reduce<GoalPriorities>((acc, goal) => {
    acc[goal.priority].push(goal);
    return acc;
  }, {
    critical: [],
    high: [],
    normal: [],
    low: [],
  });
}
