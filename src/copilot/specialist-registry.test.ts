import assert from "node:assert/strict";
import test from "node:test";

import {
  buildFollowupEmailReviewPrompt,
  buildKnowledgeBaseCurationPrompt,
  listSpecialistDefinitions,
  resolveSpecialistSessionPlan,
  resolveSpecialistSessionPlanForRequest,
  selectSpecialistForRequest,
} from "./specialist-registry.js";

test("specialist registry exposes the expected starter specialists", () => {
  assert.deepEqual(
    listSpecialistDefinitions().map((specialist) => specialist.id),
    ["followup-email-review", "workspace-research", "document-prep", "knowledge-base-curation"],
  );
});

test("specialist selection detects outlook-heavy fallback requests", () => {
  const specialist = selectSpecialistForRequest("Please review my Outlook inbox and named folders.");
  assert.equal(specialist?.id, "followup-email-review");
});

test("working-directory specialists fail closed when no working dir is provided", () => {
  const result = resolveSpecialistSessionPlan({
    specialistId: "document-prep",
    request: "Draft a QBR deck from the latest notes.",
  });

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.match(result.message, /requires a working directory/i);
  }
});

test("working-directory specialists preserve the delegated request as the initial prompt", () => {
  const result = resolveSpecialistSessionPlan({
    specialistId: "document-prep",
    workingDir: "C:\\Temp\\docs",
    request: "Draft a concise QBR deck from the latest notes.",
  });

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.equal(result.value.specialist.id, "document-prep");
    assert.equal(result.value.initialPrompt, "Draft a concise QBR deck from the latest notes.");
    assert.equal(result.value.workingDir.toLowerCase(), "c:\\temp\\docs");
    assert.equal(result.value.skipWorkIqPrime, false);
  }
});

test("request-based specialist routing resolves the matching specialist plan", () => {
  const result = resolveSpecialistSessionPlanForRequest({
    request: "Draft a concise QBR deck from the latest notes.",
    workingDir: "C:\\Temp\\docs",
  });

  assert.equal(result?.ok, true);
  if (result?.ok) {
    assert.equal(result.value.specialist.id, "document-prep");
    assert.equal(result.value.initialPrompt, "Draft a concise QBR deck from the latest notes.");
  }
});

test("request-based specialist routing detects asset-generation work", () => {
  const result = resolveSpecialistSessionPlanForRequest({
    request: "Generate a stakeholder status update asset from the latest notes.",
    workingDir: "C:\\Temp\\docs",
  });

  assert.equal(result?.ok, true);
  if (result?.ok) {
    assert.equal(result.value.specialist.id, "document-prep");
  }
});

test("request-based specialist routing detects Obsidian meeting-note work", () => {
  const result = resolveSpecialistSessionPlanForRequest({
    request: "Review the Obsidian meeting notes and update the knowledge base.",
    workingDir: "C:\\Temp\\docs",
  });

  assert.equal(result?.ok, true);
  if (result?.ok) {
    assert.equal(result.value.specialist.id, "knowledge-base-curation");
  }
});

test("request-based specialist routing returns undefined when no specialist matches", () => {
  const result = resolveSpecialistSessionPlanForRequest({
    request: "Please just run the generic refactor task.",
    workingDir: "C:\\Temp\\repo",
  });

  assert.equal(result, undefined);
});

test("followup email review prompt keeps the run review-first and machine-readable", () => {
  const prompt = buildFollowupEmailReviewPrompt({
    request: "Review the executive follow-up backlog in Outlook.",
    mode: "auto_flag_strict",
    executionShape: "folder_exhaustive",
  });

  assert.match(prompt, /Requested mode: auto_flag_strict\./);
  assert.match(prompt, /Requested execution shape: folder_exhaustive\./);
  assert.match(prompt, /Do not mutate Outlook directly/i);
  assert.match(prompt, /machine-readable candidate\/action plan/i);
});

test("knowledge-base curation prompt enforces retrieval-first vault behavior", () => {
  const prompt = buildKnowledgeBaseCurationPrompt({
    request: "Turn yesterday's meeting notes into structured project context.",
  });

  assert.match(prompt, /canonical work knowledge base/i);
  assert.match(prompt, /Retrieve existing context first/i);
  assert.match(prompt, /summary, decisions, action items, follow-ups/i);
  assert.match(prompt, /proposal-first for writes outside approved vault zones/i);
});
