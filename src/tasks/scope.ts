export type TodoistManagedBy = "max" | "user" | "unknown";
export type TodoistScopeClass = "managed" | "dedup-only" | "context-only";

export interface MicrosoftTodoistScopeInput {
  workspaceScope?: string | null;
  projectId?: string | null;
  projectName?: string | null;
  sectionName?: string | null;
  managedBy?: string | null;
  isCompleted?: boolean;
  isArchived?: boolean;
  rootProjectId: string;
  rootProjectName?: string | null;
  allowedProjectIds?: string[];
  allowedSectionNames?: string[];
}

export interface MicrosoftTodoistScopeClassification {
  scopeClass: TodoistScopeClass;
  managedBy: TodoistManagedBy;
  inScopeProjectBoundary: boolean;
  inAllowedLane: boolean;
  laneName: string | null;
  reasons: string[];
}

export function normalizeTodoistManagedBy(
  value: string | null | undefined,
  fallback: TodoistManagedBy = "unknown",
): TodoistManagedBy {
  switch (normalizeText(value)) {
    case "max":
      return "max";
    case "user":
      return "user";
    case "unknown":
      return "unknown";
    default:
      return fallback;
  }
}

export function classifyMicrosoftTodoistScope(
  args: MicrosoftTodoistScopeInput,
): MicrosoftTodoistScopeClassification {
  const reasons: string[] = [];
  const workspaceScope = normalizeText(args.workspaceScope);
  const managedBy = normalizeTodoistManagedBy(args.managedBy);
  const laneName = normalizeText(args.sectionName) ?? null;
  const inScopeProjectBoundary = isInScopeProjectBoundary(args, workspaceScope);
  const allowedLaneNames = new Set(
    (args.allowedSectionNames ?? []).map((section) => normalizeText(section)).filter((section): section is string => !!section),
  );
  const inAllowedLane = !!laneName && allowedLaneNames.has(laneName);

  if (workspaceScope !== "microsoft") {
    reasons.push("workspace is outside the Microsoft-managed scope");
    return {
      scopeClass: "context-only",
      managedBy,
      inScopeProjectBoundary,
      inAllowedLane,
      laneName,
      reasons,
    };
  }
  if (args.isCompleted || args.isArchived) {
    reasons.push("task is inactive");
    return {
      scopeClass: "context-only",
      managedBy,
      inScopeProjectBoundary,
      inAllowedLane,
      laneName,
      reasons,
    };
  }
  if (!inScopeProjectBoundary) {
    reasons.push("project is outside the Microsoft root boundary");
    return {
      scopeClass: "context-only",
      managedBy,
      inScopeProjectBoundary,
      inAllowedLane,
      laneName,
      reasons,
    };
  }
  if (!inAllowedLane) {
    reasons.push("section is outside the managed lane allowlist");
    return {
      scopeClass: "context-only",
      managedBy,
      inScopeProjectBoundary,
      inAllowedLane,
      laneName,
      reasons,
    };
  }
  if (managedBy === "max") {
    reasons.push("task is inside the Microsoft managed scope and owned by Max");
    return {
      scopeClass: "managed",
      managedBy,
      inScopeProjectBoundary,
      inAllowedLane,
      laneName,
      reasons,
    };
  }

  reasons.push("task is inside the Microsoft managed scope but not Max-managed");
  return {
    scopeClass: "dedup-only",
    managedBy,
    inScopeProjectBoundary,
    inAllowedLane,
    laneName,
    reasons,
  };
}

function isInScopeProjectBoundary(
  args: MicrosoftTodoistScopeInput,
  workspaceScope: string | undefined,
): boolean {
  const normalizedProjectId = normalizeOpaqueToken(args.projectId);
  const normalizedProjectName = normalizeText(args.projectName);
  const rootProjectId = normalizeOpaqueToken(args.rootProjectId);
  const rootProjectName = normalizeText(args.rootProjectName);
  const allowedProjectIds = new Set(
    [rootProjectId, ...(args.allowedProjectIds ?? []).map((projectId) => normalizeOpaqueToken(projectId))]
      .filter((projectId): projectId is string => !!projectId),
  );

  if (normalizedProjectId) {
    return allowedProjectIds.has(normalizedProjectId);
  }
  if (normalizedProjectName && rootProjectName) {
    return normalizedProjectName === rootProjectName;
  }
  return workspaceScope === "microsoft";
}

function normalizeText(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed.replace(/\s+/g, " ").toLowerCase() : undefined;
}

function normalizeOpaqueToken(value: string | null | undefined): string | undefined {
  const normalized = normalizeText(value);
  return normalized ? normalized.replace(/\s+/g, "") : undefined;
}
