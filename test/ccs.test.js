import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { formatCcsModels, formatCcsProviders, formatCcsStatus, readCcsSnapshot, resolveCcsConnection, setCcsModel, switchCcsProvider } from "../src/ccs.ts";

test("missing CC Switch database is reported without throwing", () => {
  const snapshot = readCcsSnapshot(path.join(os.tmpdir(), "opencorax-missing-ccs.db"));
  assert.equal(snapshot.available, false);
  assert.match(formatCcsStatus(snapshot), /unavailable/);
});

test("CC Switch providers and models are read without exposing credentials", () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "opencorax-ccs-"));
  const databasePath = path.join(directory, "cc-switch.db");
  const db = new DatabaseSync(databasePath);
  db.exec("CREATE TABLE providers (id TEXT, app_type TEXT, name TEXT, category TEXT, website_url TEXT, is_current INTEGER, sort_index INTEGER, settings_config TEXT)");
  db.exec("CREATE TABLE model_pricing (model_id TEXT, display_name TEXT)");
  db.prepare("INSERT INTO providers VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run("one", "claude", "Demo", null, null, 1, 0, JSON.stringify({ env: { ANTHROPIC_MODEL: "claude-demo", ANTHROPIC_AUTH_TOKEN: "secret" } }));
  db.prepare("INSERT INTO model_pricing VALUES (?, ?)").run("claude-demo", "Claude Demo");
  db.close();
  const snapshot = readCcsSnapshot(databasePath);
  assert.equal(snapshot.available, true);
  assert.equal(snapshot.currentByApp.claude, "Demo");
  assert.deepEqual(snapshot.providers[0]?.configuredModels, ["claude-demo"]);
  assert.match(formatCcsProviders(snapshot), /claude-demo/);
  assert.match(formatCcsModels(snapshot), /claude-demo/);
  assert.doesNotMatch(formatCcsProviders(snapshot), /secret/);
  rmSync(directory, { recursive: true, force: true });
});

test("provider and model commands persist through CCS database updates", () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "opencorax-ccs-write-"));
  const databasePath = path.join(directory, "cc-switch.db");
  const db = new DatabaseSync(databasePath);
  db.exec("CREATE TABLE providers (id TEXT, app_type TEXT, name TEXT, category TEXT, website_url TEXT, is_current INTEGER, sort_index INTEGER, settings_config TEXT)");
  db.exec("CREATE TABLE model_pricing (model_id TEXT, display_name TEXT)");
  const settings = JSON.stringify({ env: { ANTHROPIC_AUTH_TOKEN: "secret", ANTHROPIC_BASE_URL: "https://example.test", ANTHROPIC_MODEL: "old-model" } });
  db.prepare("INSERT INTO providers VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run("one", "claude", "One", null, null, 1, 0, settings);
  db.prepare("INSERT INTO providers VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run("two", "claude", "Two", null, null, 0, 1, settings);
  db.close();
  const switched = switchCcsProvider("Two", "claude", databasePath);
  assert.equal(switched.current, true);
  const connection = setCcsModel("new-model", databasePath);
  assert.equal(connection.model, "new-model");
  assert.equal(resolveCcsConnection(databasePath)?.providerName, "Two");
  assert.equal(resolveCcsConnection(databasePath)?.model, "new-model");
  rmSync(directory, { recursive: true, force: true });
});
