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

const ISO_DATE_TIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function loadManifest() {
  const raw = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  assert.equal(typeof raw, "object");
  assert.notEqual(raw, null);
  assert.equal(Array.isArray(raw), false);
  return raw;
}

function assertSchemaClosed(schema, location = "$") {
  assert.equal(typeof schema, "object", `${location}: schema must be an object`);
  assert.notEqual(schema, null, `${location}: schema must not be null`);
  assert.equal(Array.isArray(schema), false, `${location}: schema must not be an array`);
  if (schema.type === "object") {
    assert.equal(
      schema.additionalProperties,
      false,
      `${location}: object schema must set additionalProperties: false`,
    );
    assert.equal(
      typeof schema.properties,
      "object",
      `${location}: object schema must declare properties`,
    );
    assert.notEqual(schema.properties, null, `${location}: properties must not be null`);
    assert.equal(
      Array.isArray(schema.properties),
      false,
      `${location}: properties must not be an array`,
    );
    for (const [key, child] of Object.entries(schema.properties)) {
      assertSchemaClosed(child, `${location}.properties.${key}`);
    }
  } else if (schema.type === "array" && schema.items !== undefined) {
    assertSchemaClosed(schema.items, `${location}.items`);
  }
}

function assertMatchesSchema(value, schema, location = "$") {
  if (schema.enum !== undefined) {
    assert.ok(
      schema.enum.includes(value),
      `${location}: value ${JSON.stringify(value)} not in enum ${JSON.stringify(schema.enum)}`,
    );
  }
  switch (schema.type) {
    case "object": {
      assert.equal(typeof value, "object", `${location}: expected object`);
      assert.notEqual(value, null, `${location}: expected non-null object`);
      assert.equal(Array.isArray(value), false, `${location}: expected object, got array`);
      for (const reqKey of schema.required ?? []) {
        assert.ok(
          Object.prototype.hasOwnProperty.call(value, reqKey),
          `${location}: missing required property '${reqKey}'`,
        );
      }
      const props = schema.properties ?? {};
      if (schema.additionalProperties === false) {
        for (const key of Object.keys(value)) {
          assert.ok(
            Object.prototype.hasOwnProperty.call(props, key),
            `${location}: unexpected additional property '${key}'`,
          );
        }
      }
      for (const [key, propVal] of Object.entries(value)) {
        if (Object.prototype.hasOwnProperty.call(props, key)) {
          assertMatchesSchema(propVal, props[key], `${location}.${key}`);
        }
      }
      return;
    }
    case "array": {
      assert.ok(Array.isArray(value), `${location}: expected array`);
      if (schema.minItems !== undefined) {
        assert.ok(
          value.length >= schema.minItems,
          `${location}: array length ${value.length} < minItems ${schema.minItems}`,
        );
      }
      if (schema.items !== undefined) {
        value.forEach((item, index) => {
          assertMatchesSchema(item, schema.items, `${location}[${index}]`);
        });
      }
      return;
    }
    case "string": {
      assert.equal(typeof value, "string", `${location}: expected string`);
      if (schema.minLength !== undefined) {
        assert.ok(
          value.length >= schema.minLength,
          `${location}: string length ${value.length} < minLength ${schema.minLength}`,
        );
      }
      if (schema.pattern !== undefined) {
        assert.match(value, new RegExp(schema.pattern), `${location}: pattern mismatch`);
      }
      if (schema.format === "date-time") {
        assert.match(value, ISO_DATE_TIME_RE, `${location}: expected ISO-8601 date-time`);
        assert.ok(!Number.isNaN(Date.parse(value)), `${location}: invalid date-time`);
      }
      return;
    }
    case "integer": {
      assert.ok(Number.isInteger(value), `${location}: expected integer`);
      if (schema.minimum !== undefined) {
        assert.ok(value >= schema.minimum, `${location}: ${value} < minimum ${schema.minimum}`);
      }
      return;
    }
    case "number": {
      assert.ok(
        typeof value === "number" && Number.isFinite(value),
        `${location}: expected finite number`,
      );
      if (schema.minimum !== undefined) {
        assert.ok(value >= schema.minimum, `${location}: ${value} < minimum ${schema.minimum}`);
      }
      return;
    }
    case "boolean": {
      assert.equal(typeof value, "boolean", `${location}: expected boolean`);
      return;
    }
    default:
      assert.fail(`${location}: unsupported schema type ${JSON.stringify(schema.type)}`);
  }
}

function toJsonValue(value) {
  return JSON.parse(JSON.stringify(value));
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

    assert.equal(typeof op.outputSchema, "object", `${op.id}: missing outputSchema`);
    assert.notEqual(op.outputSchema, null, `${op.id}: outputSchema must not be null`);
    assert.ok(Object.keys(op.outputSchema).length > 0, `${op.id}: outputSchema must not be empty`);
    assertSchemaClosed(op.outputSchema, `${op.id}.outputSchema`);
  }
});

test("dockuri runtimeRefs resolve and invoke all six pure operations", async () => {
  const manifest = loadManifest();
  const byId = new Map();
  const outputSchemas = new Map();
  for (const op of manifest.operations) {
    byId.set(op.id, await resolveRuntimeRef(op.runtimeRef));
    outputSchemas.set(op.id, op.outputSchema);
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
  assertMatchesSchema(
    toJsonValue(validated),
    outputSchemas.get("validate_calendar_schedule"),
    "validate_calendar_schedule",
  );

  const keyFn = byId.get("compute_calendar_occurrence_key");
  const keyA = keyFn("dockuri-demo", "2026-12-29T19:01:00.000Z");
  const keyB = keyFn("dockuri-demo", "2026-12-29T19:01:00.000Z");
  assert.match(keyA, /^dockuri-demo:[a-f0-9]{24}$/);
  assert.equal(keyA, keyB);
  assertMatchesSchema(
    toJsonValue(keyA),
    outputSchemas.get("compute_calendar_occurrence_key"),
    "compute_calendar_occurrence_key",
  );

  const due = byId.get("list_calendar_due_occurrences")(sampleSchedule, {
    after: "2026-12-29T19:00:00.000Z",
    observedAt: "2026-12-29T19:01:00.000Z",
  });
  assert.equal(due.length, 1);
  assert.equal(due[0].scheduledFor, "2026-12-29T19:01:00.000Z");
  assertMatchesSchema(
    toJsonValue(due),
    outputSchemas.get("list_calendar_due_occurrences"),
    "list_calendar_due_occurrences",
  );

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
  assertMatchesSchema(
    toJsonValue(schedules),
    outputSchemas.get("list_calendar_fleet_schedules"),
    "list_calendar_fleet_schedules",
  );

  const upcoming = byId.get("project_calendar_fleet_horizon")({
    from: new Date("2026-12-29T19:00:00.000Z"),
    withinMs: 3_600_000,
  });
  assert.ok(Array.isArray(upcoming) && upcoming.length > 0);
  for (let i = 1; i < upcoming.length; i += 1) {
    assert.ok(upcoming[i - 1].scheduledFor.valueOf() <= upcoming[i].scheduledFor.valueOf());
  }
  assertMatchesSchema(
    toJsonValue(upcoming),
    outputSchemas.get("project_calendar_fleet_horizon"),
    "project_calendar_fleet_horizon",
  );

  const detectDuplicates = byId.get("detect_calendar_duplicate_processes");
  const duplicates = detectDuplicates();
  assert.deepEqual(duplicates, []);
  assertMatchesSchema(
    toJsonValue(duplicates),
    outputSchemas.get("detect_calendar_duplicate_processes"),
    "detect_calendar_duplicate_processes(empty)",
  );

  const syntheticDuplicates = detectDuplicates([
    {
      id: "dup-job",
      clockOwner: "systemd:a.timer",
      target: { repository: "subactor/calendar", handler: "run" },
    },
    {
      id: "dup-job",
      clockOwner: "control:scheduler",
      target: { repository: "subactor/calendar", handler: "run" },
    },
  ]);
  assert.equal(syntheticDuplicates.length, 2);
  assert.deepEqual(
    syntheticDuplicates.map((item) => item.kind),
    ["duplicate_target_two_clocks", "duplicate_id"],
  );
  assertMatchesSchema(
    toJsonValue(syntheticDuplicates),
    outputSchemas.get("detect_calendar_duplicate_processes"),
    "detect_calendar_duplicate_processes(synthetic)",
  );
});

test("dockuri outputSchema validator rejects undeclared and missing properties", () => {
  const manifest = loadManifest();
  const validateOp = manifest.operations.find((op) => op.id === "validate_calendar_schedule");
  assert.ok(validateOp);

  const baseSchedule = {
    id: "dockuri-demo",
    clockOwner: "systemd:demo.timer",
    target: { repository: "subactor/calendar", handler: "demo" },
    trigger: {
      kind: "interval",
      everyMs: 60_000,
      anchor: "2026-12-29T19:00:00.000Z",
    },
  };

  assert.throws(
    () =>
      assertMatchesSchema(
        { ...baseSchedule, unexpectedField: true },
        validateOp.outputSchema,
        "negative.extra",
      ),
    /unexpected additional property 'unexpectedField'/,
  );

  const { clockOwner: _omitted, ...missingRequired } = baseSchedule;
  assert.throws(
    () =>
      assertMatchesSchema(
        missingRequired,
        validateOp.outputSchema,
        "negative.missing",
      ),
    /missing required property 'clockOwner'/,
  );
});
