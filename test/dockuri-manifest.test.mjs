import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(TEST_DIR, "..");
const MANIFEST_PATH = path.join(REPO_ROOT, "src", "dockuri.json");
const EXPECTED_SCHEMA = "wellmanifest.dockuri/manifest/v1";
const EXPECTED_APP = "subactor-calendar";
const EXPECTED_VERSION = "1.0.0";
const EXPECTED_REPOSITORY = "https://github.com/subactor/calendar";
const EXPECTED_AUTHORITY = "catalog_only_no_execution_grant";
const EXPECTED_URI_PREFIX = "proc://subactor-calendar/";
const ALLOWED_EFFECTS = new Set(["pure"]);

function loadManifest() {
  const raw = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  assert.equal(typeof raw, "object");
  assert.notEqual(raw, null);
  assert.equal(Array.isArray(raw), false);
  return raw;
}

async function resolveRuntimeRef(runtimeRef) {
  const sepIndex = runtimeRef.indexOf(":");
  assert.ok(sepIndex > 0, `Invalid runtimeRef: ${runtimeRef}`);
  const relPath = runtimeRef.slice(0, sepIndex);
  const symbolName = runtimeRef.slice(sepIndex + 1);
  assert.ok(symbolName.length > 0, `Missing symbol in runtimeRef: ${runtimeRef}`);
  const fullPath = path.join(REPO_ROOT, ...relPath.split("/"));
  assert.ok(fs.existsSync(fullPath), `Missing source file: ${relPath}`);
  const mod = await import(pathToFileURL(fullPath).href);
  const target = mod[symbolName];
  assert.equal(typeof target, "function", `Symbol is not callable: ${runtimeRef}`);
  return target;
}

test("dockuri manifest structure and closed schemas", () => {
  const manifest = loadManifest();

  assert.equal(manifest.schema, EXPECTED_SCHEMA);
  assert.equal(manifest.app, EXPECTED_APP);
  assert.equal(manifest.version, EXPECTED_VERSION);
  assert.equal(manifest.repository, EXPECTED_REPOSITORY);
  assert.equal(manifest.authority, EXPECTED_AUTHORITY);
  assert.equal(manifest.grants_execution_authority, false);

  assert.ok(Array.isArray(manifest.operations));
  assert.equal(manifest.operations.length, 6);

  const seenIds = new Set();
  const seenUris = new Set();
  for (const op of manifest.operations) {
    assert.equal(typeof op, "object");
    assert.notEqual(op, null);

    assert.equal(typeof op.id, "string");
    assert.ok(op.id.length > 0);
    assert.equal(seenIds.has(op.id), false);
    seenIds.add(op.id);

    assert.equal(typeof op.uri, "string");
    assert.ok(op.uri.startsWith(EXPECTED_URI_PREFIX));
    assert.ok(op.uri.endsWith("/v1"));
    assert.equal(seenUris.has(op.uri), false);
    seenUris.add(op.uri);

    assert.equal(typeof op.description, "string");
    assert.ok(op.description.length > 0);

    assert.ok(Array.isArray(op.effects) && op.effects.length > 0);
    for (const effect of op.effects) {
      assert.ok(ALLOWED_EFFECTS.has(effect));
    }

    assert.equal(typeof op.runtimeRef, "string");
    const sepIndex = op.runtimeRef.indexOf(":");
    assert.ok(sepIndex > 0);
    const relPath = op.runtimeRef.slice(0, sepIndex);
    const symbolName = op.runtimeRef.slice(sepIndex + 1);
    assert.ok(fs.existsSync(path.join(REPO_ROOT, ...relPath.split("/"))));
    assert.ok(symbolName.length > 0);

    const schema = op.inputSchema;
    assert.equal(typeof schema, "object");
    assert.notEqual(schema, null);
    assert.equal(schema.type, "object");
    assert.equal(schema.additionalProperties, false);
    assert.equal(typeof schema.properties, "object");
    assert.notEqual(schema.properties, null);
    assert.equal(Array.isArray(schema.properties), false);
  }
});

test("dockuri runtimeRefs resolve and invoke all six pure operations", async () => {
  const manifest = loadManifest();
  const byId = new Map();
  for (const op of manifest.operations) {
    byId.set(op.id, await resolveRuntimeRef(op.runtimeRef));
  }

  const sampleSchedule = {
    id: "dockuri-demo",
    clockOwner: "systemd:demo.timer",
    target: { repository: "subactor/calendar", handler: "demo" },
    trigger: {
      kind: "interval",
      everyMs: 60_000,
      anchor: "2026-12-29T19:00:00.000Z",
    },
    policy: { graceMs: 60_000 },
  };
  const validated = byId.get("validate_calendar_schedule")(sampleSchedule);
  assert.deepEqual(validated, sampleSchedule);

  const keyFn = byId.get("compute_calendar_occurrence_key");
  const keyA = keyFn("dockuri-demo", "2026-12-29T19:01:00.000Z");
  const keyB = keyFn("dockuri-demo", "2026-12-29T19:01:00.000Z");
  assert.match(keyA, /^dockuri-demo:[a-f0-9]{24}$/);
  assert.equal(keyA, keyB);

  const due = byId.get("list_calendar_due_occurrences")(sampleSchedule, {
    after: "2026-12-29T19:00:00.000Z",
    observedAt: "2026-12-29T19:01:00.000Z",
  });
  assert.equal(due.length, 1);
  assert.equal(due[0].scheduledFor, "2026-12-29T19:01:00.000Z");

  const schedules = byId.get("list_calendar_fleet_schedules")();
  assert.ok(Array.isArray(schedules) && schedules.length > 0);
  for (const entry of schedules) {
    assert.ok(entry.id && entry.clockOwner && entry.target);
  }
  const sortedIds = schedules.map((entry) => entry.id);
  assert.deepEqual(
    sortedIds,
    [...sortedIds].sort((left, right) => left.localeCompare(right)),
  );

  const upcoming = byId.get("project_calendar_fleet_horizon")({
    from: new Date("2026-12-29T19:00:00.000Z"),
    withinMs: 3_600_000,
  });
  assert.ok(Array.isArray(upcoming) && upcoming.length > 0);
  for (let i = 1; i < upcoming.length; i += 1) {
    assert.ok(upcoming[i - 1].scheduledFor.valueOf() <= upcoming[i].scheduledFor.valueOf());
  }

  const duplicates = byId.get("detect_calendar_duplicate_processes")();
  assert.deepEqual(duplicates, []);
});
