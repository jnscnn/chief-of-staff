import { existsSync } from "fs";
import { join, resolve } from "path";
import { chiefOfStaffProfile } from "../config.js";

export const FOLLOWUP_EMAIL_REVIEW_MODES = ["review_only", "auto_flag_strict"] as const;
export type FollowupEmailReviewMode = (typeof FOLLOWUP_EMAIL_REVIEW_MODES)[number];

export const FOLLOWUP_EMAIL_EXECUTION_SHAPES = ["semantic_triage", "folder_exhaustive"] as const;
export type FollowupEmailExecutionShape = (typeof FOLLOWUP_EMAIL_EXECUTION_SHAPES)[number];

export const SPECIALIST_IDS = [
  "followup-email-review",
  "workspace-research",
  "document-prep",
  "knowledge-base-curation",
] as const;
export type SpecialistId = (typeof SPECIALIST_IDS)[number];

// Keep the specialist manifest transport-aware so Max can later route a specialist
// through ACP-backed local/remote agents without rewriting the registry shape.
export type SpecialistTransport = "copilot-session";

export interface SpecialistDefinition {
  id: SpecialistId;
  name: string;
  description: string;
  transport: SpecialistTransport;
  defaultWorkerName: string;
  requiresWorkingDir?: boolean;
  skipWorkIqPrime?: boolean;
  preferredSkills?: readonly string[];
  triggerHints?: readonly RegExp[];
  mcpProfile?: {
    includeServerNames?: readonly string[];
    excludeServerNames?: readonly string[];
  };
  systemMessageAddendum?: string;
}

export interface ResolveSpecialistSessionPlanArgs {
  specialistId: SpecialistId;
  request?: string;
  workingDir?: string;
  mode?: FollowupEmailReviewMode;
  executionShape?: FollowupEmailExecutionShape;
}

export interface ResolveSpecialistSessionPlanForRequestArgs {
  request?: string;
  workingDir?: string;
}

export interface SpecialistSessionPlan {
  specialist: SpecialistDefinition;
  workingDir: string;
  initialPrompt?: string;
  skipWorkIqPrime: boolean;
}

const SPECIALIST_DEFINITIONS: Record<SpecialistId, SpecialistDefinition> = {
  "followup-email-review": {
    id: "followup-email-review",
    name: "Follow-up email review",
    description:
      "Outlook-heavy fallback specialist for exhaustive inbox and folder review when WorkIQ is unavailable, low-confidence, or incomplete.",
    transport: "copilot-session",
    defaultWorkerName: "followup-email-review",
    skipWorkIqPrime: true,
    preferredSkills: ["followup-ops", "inbox-triage"],
    triggerHints: [/\boutlook\b/iu, /\binbox\b/iu, /\bfolder\b/iu, /\bemail\b/iu],
    mcpProfile: {
      includeServerNames: ["playwright"],
    },
    systemMessageAddendum: [
      "Specialist posture:",
      "- You are the Outlook fallback specialist.",
      "- Keep delegated runs review-first unless Max later sends an already-approved execution payload.",
      "- Prefer exhaustive, evidence-backed email review over quick guesses.",
    ].join("\n"),
  },
  "workspace-research": {
    id: "workspace-research",
    name: "Workspace research",
    description:
      "Research specialist for Microsoft work context across WorkIQ, QMD, Todoist, and headless browser surfaces.",
    transport: "copilot-session",
    defaultWorkerName: "workspace-research",
    requiresWorkingDir: true,
    preferredSkills: ["chief-of-staff", "briefings", "inbox-triage"],
    triggerHints: [/\bresearch\b/iu, /\bbrief(ing)?\b/iu, /\bcontext\b/iu, /\bstatus\b/iu],
    systemMessageAddendum: [
      "Specialist posture:",
      "- You are the workspace research specialist.",
      "- Prefer WorkIQ for Microsoft 365 context, QMD for vault retrieval, and Todoist for task state.",
      "- Return concise evidence-backed findings that Max can relay or act on.",
    ].join("\n"),
  },
  "document-prep": {
    id: "document-prep",
    name: "Document prep",
    description:
      "Document and deck preparation specialist for drafts, briefings, spreadsheets, and presentation-oriented deliverables.",
    transport: "copilot-session",
    defaultWorkerName: "document-prep",
    requiresWorkingDir: true,
    preferredSkills: ["asset-generation", "notes-and-scaffolding", "chief-of-staff"],
    triggerHints: [
      /\bdocument\b/iu,
      /\bdraft\b/iu,
      /\bdeck\b/iu,
      /\bpresentation\b/iu,
      /\bspreadsheet\b/iu,
      /\basset\b/iu,
      /\bbrief\b/iu,
      /\bmemo\b/iu,
      /\bstatus update\b/iu,
      /\brecap\b/iu,
    ],
    mcpProfile: {
      includeServerNames: ["excel-mcp", "powerpoint", "ppt-mcp"],
    },
    systemMessageAddendum: [
      "Specialist posture:",
      "- You are the document preparation specialist.",
      "- Optimize for clean operator-ready drafts, decks, and structured working documents.",
      "- Stay proposal-first for writes outside approved zones and keep outputs easy for Max to review.",
    ].join("\n"),
  },
  "knowledge-base-curation": {
    id: "knowledge-base-curation",
    name: "Knowledge base curation",
    description:
      "Obsidian and QMD specialist for meeting-note promotion, vault routing, retrieval, and work knowledge-base upkeep.",
    transport: "copilot-session",
    defaultWorkerName: "knowledge-base-curation",
    requiresWorkingDir: true,
    preferredSkills: ["notes-and-scaffolding", "chief-of-staff", "followup-ops"],
    triggerHints: [
      /\bobsidian\b/iu,
      /\bqmd\b/iu,
      /\bmeeting notes?\b/iu,
      /\bknowledge base\b/iu,
      /\bvault\b/iu,
      /\bnotes?\b/iu,
    ],
    systemMessageAddendum: [
      "Specialist posture:",
      "- You are the Obsidian/QMD knowledge-base curation specialist.",
      "- Treat the work vault as the canonical memory layer for projects, people context, and meeting notes.",
      "- Prefer retrieval-first behavior: inspect existing project, people, and recent note surfaces before drafting new notes.",
      "- Route project meeting notes to project Meetings surfaces, relationship context to People notes, and only fall back to daily notes when no better home exists.",
      "- Keep raw mixed material out of the vault; distill only the work-relevant slice and stay proposal-first for out-of-zone writes.",
    ].join("\n"),
  },
};

export function listSpecialistDefinitions(): SpecialistDefinition[] {
  return SPECIALIST_IDS.map((id) => SPECIALIST_DEFINITIONS[id]);
}

export function getSpecialistDefinition(id: SpecialistId): SpecialistDefinition {
  return SPECIALIST_DEFINITIONS[id];
}

export function selectSpecialistForRequest(request: string): SpecialistDefinition | undefined {
  const normalized = request.trim();
  if (!normalized) {
    return undefined;
  }

  let bestMatch: SpecialistDefinition | undefined;
  let bestScore = 0;

  for (const specialist of listSpecialistDefinitions()) {
    const score = specialist.triggerHints?.reduce((count, hint) => count + (hint.test(normalized) ? 1 : 0), 0) ?? 0;
    if (score > bestScore) {
      bestMatch = specialist;
      bestScore = score;
    }
  }

  return bestMatch;
}

export function resolveSpecialistSessionPlan(
  args: ResolveSpecialistSessionPlanArgs,
): { ok: true; value: SpecialistSessionPlan } | { ok: false; message: string } {
  const specialist = getSpecialistDefinition(args.specialistId);
  const workingDir = resolveSpecialistWorkingDir(specialist, args.workingDir);
  if (!workingDir.ok) {
    return workingDir;
  }

  const initialPrompt = buildSpecialistInitialPrompt(args);
  if (initialPrompt && initialPrompt.trim().length === 0) {
    return {
      ok: false,
      message: `Specialist '${specialist.id}' needs a non-empty request when an initial prompt is provided.`,
    };
  }

  return {
    ok: true,
    value: {
      specialist,
      workingDir: workingDir.value,
      initialPrompt,
      skipWorkIqPrime: specialist.skipWorkIqPrime ?? false,
    },
  };
}

export function resolveSpecialistSessionPlanForRequest(
  args: ResolveSpecialistSessionPlanForRequestArgs,
): ({ ok: true; value: SpecialistSessionPlan } | { ok: false; message: string }) | undefined {
  const request = args.request?.trim();
  if (!request) {
    return undefined;
  }

  const specialist = selectSpecialistForRequest(request);
  if (!specialist) {
    return undefined;
  }

  return resolveSpecialistSessionPlan({
    specialistId: specialist.id,
    request,
    workingDir: args.workingDir,
  });
}

function resolveSpecialistWorkingDir(
  specialist: SpecialistDefinition,
  explicitWorkingDir: string | undefined,
): { ok: true; value: string } | { ok: false; message: string } {
  if (specialist.id === "followup-email-review") {
    return resolveFollowupAgentRoot();
  }

  const workingDir = explicitWorkingDir?.trim();
  if (workingDir) {
    return {
      ok: true,
      value: resolve(workingDir),
    };
  }

  if (specialist.requiresWorkingDir) {
    return {
      ok: false,
      message: `Specialist '${specialist.id}' requires a working directory.`,
    };
  }

  return {
    ok: true,
    value: process.cwd(),
  };
}

function buildSpecialistInitialPrompt(args: ResolveSpecialistSessionPlanArgs): string | undefined {
  const request = args.request?.trim();
  if (!request) {
    return undefined;
  }

  if (args.specialistId === "followup-email-review") {
    return buildFollowupEmailReviewPrompt({
      request,
      mode: args.mode ?? "review_only",
      executionShape: args.executionShape ?? "semantic_triage",
    });
  }

  if (args.specialistId === "knowledge-base-curation") {
    return buildKnowledgeBaseCurationPrompt({ request });
  }

  return request;
}

function resolveFollowupAgentRoot(): { ok: true; value: string } | { ok: false; message: string } {
  const configuredRoot = chiefOfStaffProfile.followupAgentRoot.trim();
  const resolvedDir = resolve(configuredRoot);
  const requiredPaths = [
    resolvedDir,
    join(resolvedDir, "SKILL.md"),
    join(resolvedDir, "references", "EMAIL_REVIEW_RUBRIC.md"),
    join(resolvedDir, "references", "EMAIL_REVIEW_EXECUTION_MODEL.md"),
    join(resolvedDir, "tools", "email-review-runner"),
  ];

  const missing = requiredPaths.filter((candidate) => !existsSync(candidate));
  if (missing.length > 0) {
    return {
      ok: false,
      message:
        `Followup-agent root '${resolvedDir}' is unavailable or incomplete. ` +
        "Set CHIEF_OF_STAFF_FOLLOWUP_AGENT_ROOT in ~/.max/.env to a repo that contains SKILL.md, references/, and tools/email-review-runner/.",
    };
  }

  return {
    ok: true,
    value: resolvedDir,
  };
}

export function buildFollowupEmailReviewPrompt(args: {
  request: string;
  mode: FollowupEmailReviewMode;
  executionShape: FollowupEmailExecutionShape;
}): string {
  const executionHint = args.executionShape === "folder_exhaustive"
    ? "Use the local tools/email-review-runner backend for folder-complete Outlook coverage."
    : "Start with semantic WorkIQ-style triage if it is healthy in this repo, but fall back to the local execution model if Outlook coverage is thin.";

  return [
    "You are acting as Max's Outlook fallback backend inside the local followup-agent repo.",
    "Read these files before acting:",
    "- SKILL.md §8 (Urgent Email Review)",
    "- references/EMAIL_REVIEW_RUBRIC.md",
    "- references/EMAIL_REVIEW_EXECUTION_MODEL.md",
    `Requested mode: ${args.mode}.`,
    `Requested execution shape: ${args.executionShape}.`,
    executionHint,
    "Safety requirements:",
    "- Keep this delegated run review-first by default.",
    "- Do not mutate Outlook directly from this worker unless Max later sends back an already-approved proposal payload for execution.",
    "- If you find strict flag candidates, return a concrete candidate/action plan Max can stage as `email` automation proposals.",
    "- Include machine-readable details that let Max stage the proposal without improvising the Outlook action later.",
    "- Use headless browser tooling only; never use live desktop/device control.",
    "User request:",
    args.request,
    "Return a concise grouped report and include any machine-readable candidate/action plan that would help Max stage follow-up email proposals.",
  ].join("\n");
}

export function buildKnowledgeBaseCurationPrompt(args: { request: string }): string {
  return [
    "You are acting as Max's Obsidian/QMD knowledge-base curation specialist.",
    "Default posture:",
    "- Treat Obsidian as the canonical work knowledge base, especially for project context, people context, and meeting notes.",
    "- Retrieve existing context first: prefer QMD over improvising, and look across project, people, daily-note, and reference surfaces before writing.",
    "- Route project-specific notes into existing project surfaces, especially `Meetings`, `Reference`, or `_index` notes when appropriate.",
    "- Convert meeting notes into structured outputs: summary, decisions, action items, follow-ups, and linked entities/tasks when evidence supports them.",
    "- Keep mixed or ambiguous material out of the vault unless you can safely distill only the work-relevant slice.",
    "- Stay proposal-first for writes outside approved vault zones.",
    "User request:",
    args.request,
    "Return concise, evidence-backed findings or a clear write proposal plan Max can stage without improvising.",
  ].join("\n");
}
