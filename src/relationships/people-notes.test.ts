import assert from "node:assert/strict";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { after, before, beforeEach, describe, test } from "node:test";

const testRoot = join(process.cwd(), ".test-workspaces", "people-notes");
const testHome = join(testRoot, "home");
const testVault = join(testRoot, "vault");
const peopleDir = join(testVault, "50 People");

type PeopleNotesModule = typeof import("./people-notes.js");
type DbModule = typeof import("../store/db.js");
type WorkContextModule = typeof import("../store/work-context.js");

let peopleNotes: PeopleNotesModule;
let storeDb: DbModule;
let workContext: WorkContextModule;

before(async () => {
  rmSync(testRoot, { recursive: true, force: true });
  mkdirSync(peopleDir, { recursive: true });

  process.env.USERPROFILE = testHome;
  process.env.HOME = testHome;
  process.env.OBSIDIAN_VAULT_PATH = testVault;

  peopleNotes = await import("./people-notes.js");
  storeDb = await import("../store/db.js");
  workContext = await import("../store/work-context.js");
  storeDb.getDb();
});

beforeEach(() => {
  rmSync(testVault, { recursive: true, force: true });
  mkdirSync(peopleDir, { recursive: true });
  const db = storeDb.getDb();
  db.exec("DELETE FROM contacts");
});

after(() => {
  storeDb.closeDb();
  rmSync(testRoot, { recursive: true, force: true });
});

function makeNote(frontmatter: string, body = "# Jane Doe\n\nNotes here.\n"): string {
  return `---\n${frontmatter}\n---\n${body}`;
}

function writePeopleNote(relativePath: string, content: string): string {
  const absolutePath = join(testVault, relativePath);
  mkdirSync(dirname(absolutePath), { recursive: true });
  writeFileSync(absolutePath, content, "utf-8");
  return absolutePath;
}

function makeContact(
  overrides: Partial<import("../store/work-context.js").ContactRecord> = {},
): import("../store/work-context.js").ContactRecord {
  return {
    id: overrides.id ?? 1,
    name: overrides.name ?? "Jane Doe",
    email: overrides.email ?? "jane.doe@contoso.com",
    account_id: overrides.account_id ?? null,
    role: overrides.role ?? "customer",
    relationship: overrides.relationship ?? "Account Lead",
    priority: overrides.priority ?? "high",
    health_score: overrides.health_score ?? 84,
    health_updated_at: overrides.health_updated_at ?? "2026-07-25T00:00:00Z",
    cadence_days: overrides.cadence_days ?? 14,
    last_interaction: overrides.last_interaction ?? "2026-07-25T08:00:00Z",
    notes: overrides.notes ?? null,
    metadata_json: overrides.metadata_json ?? null,
    staleness_threshold_days: overrides.staleness_threshold_days ?? 21,
    created_at: overrides.created_at ?? "2026-07-01T00:00:00Z",
    updated_at: overrides.updated_at ?? "2026-07-25T00:00:00Z",
  };
}

// ─── M2.3 Additional spec coverage ──────────────────────────────────────────

describe("M2.3 parsePeopleNoteFrontmatter — edge cases", () => {
  test("parses partial frontmatter with only name and type", () => {
    const content = makeNote(`type: people\nname: Minimal Person`);
    const fm = peopleNotes.parsePeopleNoteFrontmatter(content);

    assert.ok(fm !== null, "should return an object for minimal frontmatter");
    assert.equal(fm.name, "Minimal Person");
    assert.equal(fm.type, "people");
  });

  test("does not throw on malformed YAML — returns gracefully", () => {
    const content = makeNote("{{{{bad: [[[yaml\n::::");
    assert.doesNotThrow(() => {
      peopleNotes.parsePeopleNoteFrontmatter(content);
    }, "parsePeopleNoteFrontmatter must not throw on malformed YAML");
  });

  test("returns null for empty content", () => {
    assert.equal(peopleNotes.parsePeopleNoteFrontmatter(""), null);
  });
});

describe("M2.3 serializePeopleNoteFrontmatter — optional field handling", () => {
  test("omits undefined optional fields from output", () => {
    const yaml = peopleNotes.serializePeopleNoteFrontmatter({ type: "people", name: "Min Person" });
    assert.ok(!yaml.includes("email:"), "email should be absent when undefined");
    assert.ok(!yaml.includes("topics:"), "topics should be absent when undefined");
    assert.ok(!yaml.includes("aliases:"), "aliases should be absent when undefined");
  });

  test("produces YAML that roundtrips through parse", () => {
    const original: import("./people-notes.js").PeopleNoteFrontmatter = {
      type: "people",
      name: "Roundtrip Person",
      email: "rt@example.com",
      topics: ["azure", "teams"],
      aliases: ["RT"],
    };
    const yaml = peopleNotes.serializePeopleNoteFrontmatter(original);
    const reparsed = peopleNotes.parsePeopleNoteFrontmatter(`${yaml}\nbody`);

    assert.ok(reparsed !== null, "reparsed result should not be null");
    assert.equal(reparsed.name, original.name);
    assert.equal(reparsed.email, original.email);
    assert.deepEqual(reparsed.topics, original.topics);
  });
});

describe("M2.3 mergePeopleNoteFrontmatter — preservation", () => {
  test("preserves existing value when update field is absent", () => {
    const merged = peopleNotes.mergePeopleNoteFrontmatter(
      { type: "people", name: "Jane", role: "customer" },
      { priority: "high" },
    );
    assert.equal(merged.role, "customer", "role should be preserved when absent from updates");
    assert.equal(merged.priority, "high", "new field from update should be present");
  });
});

describe("M2.3 updatePeopleNoteFromContact — creation and preservation", () => {
  test("creates frontmatter block if note has no YAML delimiters", async () => {
    writePeopleNote(
      join("50 People", "No Frontmatter.md"),
      "# No Frontmatter\n\nJust a plain body.\n",
    );

    const changed = await peopleNotes.updatePeopleNoteFromContact(
      testVault,
      join("50 People", "No Frontmatter.md"),
      makeContact({ name: "No Frontmatter" }),
    );

    const content = readFileSync(join(testVault, "50 People", "No Frontmatter.md"), "utf-8");
    assert.equal(changed, true, "should return true when frontmatter is created");
    assert.ok(content.startsWith("---"), "file should start with YAML block");
    assert.ok(content.includes("type: people"), "frontmatter should include type: people");
  });

  test("preserves note body content below frontmatter", async () => {
    const body = "# Jane Doe\n\nThis is the body.\nIt must not be lost.\n";
    writePeopleNote(
      join("50 People", "Body Preserved.md"),
      makeNote("type: people\nname: Jane Doe", body),
    );

    await peopleNotes.updatePeopleNoteFromContact(
      testVault,
      join("50 People", "Body Preserved.md"),
      makeContact(),
    );

    const content = readFileSync(join(testVault, "50 People", "Body Preserved.md"), "utf-8");
    assert.ok(content.includes("This is the body."), "original body must be preserved");
    assert.ok(content.includes("It must not be lost."), "all body lines must survive");
  });
});

describe("M2.3 scanPeopleNotes — empty directory", () => {
  test("returns empty array when 50 People directory is empty", async () => {
    const results = await peopleNotes.scanPeopleNotes(testVault);
    assert.deepEqual(results, []);
  });

  test("identifies missing required fields (name)", async () => {
    writePeopleNote(
      join("50 People", "no-name.md"),
      makeNote("type: people"),
    );
    const results = await peopleNotes.scanPeopleNotes(testVault);
    const result = results.find((r) => r.filename.includes("no-name"));
    assert.ok(result, "should have a result for the file");
    assert.ok(result.missingFields.includes("name") || !result.hasStandardFrontmatter,
      "missing name should be flagged");
  });
});

describe("people note frontmatter", () => {
  test("parsePeopleNoteFrontmatter parses standard fields and arrays", () => {
    const content = makeNote(`type: people
name: Jane Doe
aliases:
  - JD
  - Jane
email: jane.doe@contoso.com
priority: high
topics:
  - roadmap
  - cloud
last_interaction: "2026-07-24"`);

    const frontmatter = peopleNotes.parsePeopleNoteFrontmatter(content);

    assert.ok(frontmatter);
    assert.equal(frontmatter.type, "people");
    assert.equal(frontmatter.name, "Jane Doe");
    assert.deepEqual(frontmatter.aliases, ["JD", "Jane"]);
    assert.deepEqual(frontmatter.topics, ["roadmap", "cloud"]);
    assert.equal(frontmatter.last_interaction, "2026-07-24");
  });

  test("parsePeopleNoteFrontmatter returns null when no YAML block exists", () => {
    assert.equal(peopleNotes.parsePeopleNoteFrontmatter("# No frontmatter"), null);
  });

  test("serializePeopleNoteFrontmatter emits YAML block in canonical order", () => {
    const yaml = peopleNotes.serializePeopleNoteFrontmatter({
      type: "people",
      name: "Jane Doe",
      email: "jane.doe@contoso.com",
      aliases: ["JD"],
      topics: ["roadmap"],
      created: "2026-07-25",
    });

    assert.ok(yaml.startsWith("---\n"));
    assert.ok(yaml.includes("type: people"));
    assert.ok(yaml.includes("name: Jane Doe"));
    assert.ok(yaml.includes("aliases:\n  - JD"));
    assert.ok(yaml.includes("topics:\n  - roadmap"));
    assert.ok(yaml.includes("created: \"2026-07-25\""));
  });

  test("mergePeopleNoteFrontmatter unions arrays and ignores undefined overwrites", () => {
    const merged = peopleNotes.mergePeopleNoteFrontmatter(
      {
        type: "people",
        name: "Jane Doe",
        email: "old@contoso.com",
        aliases: ["JD"],
        topics: ["roadmap"],
      },
      {
        email: undefined,
        aliases: ["JD", "Jane"],
        topics: ["roadmap", "cloud"],
        priority: "high",
      },
    );

    assert.equal(merged.email, "old@contoso.com");
    assert.equal(merged.priority, "high");
    assert.deepEqual(merged.aliases, ["JD", "Jane"]);
    assert.deepEqual(merged.topics, ["roadmap", "cloud"]);
  });

  test("updatePeopleNoteFromContact updates the note and preserves custom fields", async () => {
    writePeopleNote(
      join("50 People", "Jane Doe.md"),
      makeNote(`type: people
name: Jane Doe
custom_field: keep-me`),
    );

    const changed = await peopleNotes.updatePeopleNoteFromContact(
      testVault,
      join("50 People", "Jane Doe.md"),
      makeContact(),
    );

    const updated = readFileSync(join(testVault, "50 People", "Jane Doe.md"), "utf-8");
    assert.equal(changed, true);
    assert.ok(updated.includes("email: jane.doe@contoso.com"));
    assert.ok(updated.includes("role: customer"));
    assert.ok(updated.includes("priority: high"));
    assert.ok(updated.includes("health_score: 84"));
    assert.ok(updated.includes("last_interaction: \"2026-07-25\""));
    assert.ok(updated.includes("custom_field: keep-me"));
  });

  test("updatePeopleNoteFromContact returns false when nothing but updated timestamp would change", async () => {
    writePeopleNote(
      join("50 People", "Jane Doe.md"),
      makeNote(`type: people
name: Jane Doe
email: jane.doe@contoso.com
role: customer
priority: high
health_score: 84
last_interaction: "2026-07-25"
created: "2026-07-25"`),
    );

    const changed = await peopleNotes.updatePeopleNoteFromContact(
      testVault,
      join("50 People", "Jane Doe.md"),
      makeContact({ last_interaction: "2026-07-25T09:30:00Z" }),
    );

    assert.equal(changed, false);
  });

  test("scanPeopleNotes audits files and matches contacts by exact email", async () => {
    const expectedId = workContext.upsertContact({
      name: "Jane Doe",
      email: "jane.doe@contoso.com",
      account_id: null,
      role: "customer",
      relationship: "Account Lead",
      priority: "high",
      last_interaction: "2026-07-25T08:00:00Z",
      notes: null,
      metadata_json: null,
    });

    writePeopleNote(
      join("50 People", "Client", "Jane Doe.md"),
      makeNote(`type: people
name: Jane Doe
email: jane.doe@contoso.com`),
    );
    writePeopleNote(
      join("50 People", "Client", "Legacy.md"),
      makeNote(`type: person
name: Legacy Person`),
    );

    const results = await peopleNotes.scanPeopleNotes(testVault);

    const standard = results.find((result) => result.filename.endsWith("Jane Doe.md"));
    const legacy = results.find((result) => result.filename.endsWith("Legacy.md"));

    assert.equal(results.length, 2);
    assert.ok(standard);
    assert.equal(standard?.hasStandardFrontmatter, true);
    assert.equal(standard?.contactMatch, expectedId);
    assert.deepEqual(standard?.missingFields, []);

    assert.ok(legacy);
    assert.equal(legacy?.hasStandardFrontmatter, false);
    assert.ok(legacy?.missingFields.includes("type"));
  });

  test("syncHealthToVault updates matched people notes with current health score", async () => {
    workContext.upsertContact({
      name: "Jane Doe",
      email: "jane.doe@contoso.com",
      account_id: null,
      role: "customer",
      relationship: "Account Lead",
      priority: "high",
      last_interaction: "2026-07-25T08:00:00Z",
      notes: null,
      metadata_json: null,
    });
    storeDb.getDb().prepare(`
      UPDATE contacts
      SET health_score = 91
      WHERE email = 'jane.doe@contoso.com'
    `).run();
    writePeopleNote(
      join("50 People", "Jane Doe.md"),
      makeNote("type: people\nname: Jane Doe\nemail: jane.doe@contoso.com"),
    );

    const updatedCount = await peopleNotes.syncHealthToVault();

    assert.equal(updatedCount, 1);
    const content = readFileSync(join(testVault, "50 People", "Jane Doe.md"), "utf-8");
    assert.ok(content.includes("health_score: 91"));
  });
});
