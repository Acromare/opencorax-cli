import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);

export type CcsApp = "claude" | "codex" | "gemini" | string;

export interface CcsProvider {
  id: string;
  name: string;
  appType: CcsApp;
  current: boolean;
  category: string | null;
  websiteUrl: string | null;
  configuredModels: string[];
}

export interface CcsModel {
  id: string;
  displayName: string;
}

export interface CcsSnapshot {
  available: boolean;
  sourcePath: string | null;
  error: string | null;
  providers: CcsProvider[];
  catalogModels: CcsModel[];
  currentByApp: Record<string, string>;
}

export interface CcsConnection {
  providerName: string;
  appType: CcsApp;
  baseUrl: string;
  apiKey: string;
  model: string;
  protocol: "anthropic" | "openai-responses" | "openai-chat";
}

export interface CcsConfigSummary {
  available: boolean;
  providerName: string | null;
  appType: string | null;
  model: string | null;
  protocol: string | null;
  baseUrl: string | null;
  sourcePath: string | null;
  error: string | null;
}

interface ProviderRow {
  id: string;
  app_type: string;
  name: string;
  category: string | null;
  website_url: string | null;
  is_current: number;
  settings_config: string;
}

function candidatePaths(): string[] {
  const home = os.homedir();
  return [
    process.env["CCS_DB_PATH"],
    path.join(home, ".cc-switch", "cc-switch.db"),
    path.join(home, ".ccswitch", "cc-switch.db"),
    path.join(home, "AppData", "Roaming", "cc-switch", "cc-switch.db"),
  ].filter((value): value is string => Boolean(value));
}

function findDatabase(): string | null {
  return candidatePaths().find((candidate) => existsSync(candidate)) ?? null;
}

function openDatabase(databasePath: string, write = false): import("node:sqlite").DatabaseSync {
  const { DatabaseSync } = require("node:sqlite") as typeof import("node:sqlite");
  const db = new DatabaseSync(databasePath, { readOnly: !write });
  if (write) db.exec("PRAGMA busy_timeout = 5000");
  return db;
}

function parseJson(value: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed !== null && typeof parsed === "object" ? parsed as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function configuredModels(settingsConfig: string): string[] {
  const config = parseJson(settingsConfig);
  const models = new Set<string>();
  const env = config["env"];
  if (env && typeof env === "object") {
    for (const [key, value] of Object.entries(env as Record<string, unknown>)) {
      if (/model/i.test(key) && typeof value === "string" && value.trim()) models.add(value.trim());
    }
  }
  const text = typeof config["config"] === "string" ? config["config"] : "";
  for (const match of text.matchAll(/(?:^|\n)\s*model\s*=\s*["']([^"']+)["']/gi)) {
    if (match[1]) models.add(match[1]);
  }
  return [...models];
}

function tomlValue(config: string, key: string): string | null {
  const match = config.match(new RegExp(`(?:^|\\n)\\s*${key}\\s*=\\s*["']([^"']+)["']`, "i"));
  return match?.[1]?.trim() || null;
}

export function resolveCcsConnection(databasePath = findDatabase()): CcsConnection | null {
  if (!databasePath) return null;
  try {
    const db = openDatabase(databasePath);
    const rows = db.prepare("SELECT app_type, name, is_current, settings_config FROM providers WHERE is_current = 1 ORDER BY CASE app_type WHEN 'claude' THEN 0 WHEN 'codex' THEN 1 ELSE 2 END").all() as unknown as Array<{ app_type: string; name: string; settings_config: string }>;
    db.close();
    for (const row of rows) {
      const config = parseJson(row.settings_config);
      const env = config["env"] && typeof config["env"] === "object" ? config["env"] as Record<string, unknown> : {};
      const auth = config["auth"] && typeof config["auth"] === "object" ? config["auth"] as Record<string, unknown> : {};
      const toml = typeof config["config"] === "string" ? config["config"] : "";
      if (row.app_type === "claude" && typeof env["ANTHROPIC_AUTH_TOKEN"] === "string" && typeof env["ANTHROPIC_BASE_URL"] === "string") {
        const model = typeof env["ANTHROPIC_MODEL"] === "string" ? env["ANTHROPIC_MODEL"] : typeof env["ANTHROPIC_DEFAULT_SONNET_MODEL"] === "string" ? env["ANTHROPIC_DEFAULT_SONNET_MODEL"] : "claude-sonnet-4-5";
        return { providerName: row.name, appType: row.app_type, baseUrl: env["ANTHROPIC_BASE_URL"], apiKey: env["ANTHROPIC_AUTH_TOKEN"], model, protocol: "anthropic" };
      }
      if (row.app_type === "codex" && typeof auth["OPENAI_API_KEY"] === "string") {
        const baseUrl = tomlValue(toml, "base_url");
        const model = tomlValue(toml, "model");
        if (baseUrl && model) {
          const wireApi = tomlValue(toml, "wire_api");
          return { providerName: row.name, appType: row.app_type, baseUrl, apiKey: auth["OPENAI_API_KEY"], model, protocol: wireApi === "responses" ? "openai-responses" : "openai-chat" };
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function readCcsSnapshot(databasePath = findDatabase()): CcsSnapshot {
  if (!databasePath) {
    return { available: false, sourcePath: null, error: "CC Switch database was not found", providers: [], catalogModels: [], currentByApp: {} };
  }
  try {
    // node:sqlite ships with current Node releases; load lazily so older Node
    // versions can still run OpenCorax and report CCS as unavailable.
    const db = openDatabase(databasePath);
    const providers = (db.prepare("SELECT id, app_type, name, category, website_url, is_current, settings_config FROM providers ORDER BY app_type, sort_index, name").all() as unknown as ProviderRow[])
      .map((row) => ({ id: row.id, name: row.name, appType: row.app_type, current: row.is_current === 1, category: row.category, websiteUrl: row.website_url, configuredModels: configuredModels(row.settings_config) }));
    const catalogModels = (db.prepare("SELECT model_id, display_name FROM model_pricing ORDER BY display_name, model_id").all() as unknown as Array<{ model_id: string; display_name: string }>)
      .map((row) => ({ id: row.model_id, displayName: row.display_name }));
    const currentByApp: Record<string, string> = {};
    for (const provider of providers) if (provider.current) currentByApp[provider.appType] = provider.name;
    db.close();
    return { available: true, sourcePath: databasePath, error: null, providers, catalogModels, currentByApp };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Unknown database error";
    return { available: false, sourcePath: databasePath, error: detail, providers: [], catalogModels: [], currentByApp: {} };
  }
}

function settingsPathForDatabase(databasePath: string): string {
  return path.join(path.dirname(databasePath), "settings.json");
}

function writeCurrentSetting(databasePath: string, appType: string, providerName: string): void {
  const settingsPath = settingsPathForDatabase(databasePath);
  if (!existsSync(settingsPath)) return;
  const parsed: Record<string, unknown> = JSON.parse(readFileSync(settingsPath, "utf8"));
  const key = appType === "claude" ? "currentProviderClaude" : appType === "codex" ? "currentProviderCodex" : null;
  if (!key) return;
  parsed[key] = providerName;
  writeFileSync(settingsPath, `${JSON.stringify(parsed, null, 2)}\n`, "utf8");
}

function withWriteDatabase<T>(databasePath: string, callback: (db: import("node:sqlite").DatabaseSync) => T): T {
  const backupPath = `${databasePath}.opencorax-backup`;
  copyFileSync(databasePath, backupPath);
  const db = openDatabase(databasePath, true);
  try {
    db.exec("BEGIN IMMEDIATE");
    const result = callback(db);
    db.exec("COMMIT");
    db.close();
    return result;
  } catch (error) {
    try { db.exec("ROLLBACK"); } catch { /* preserve the original failure */ }
    db.close();
    throw error;
  }
}

export function switchCcsProvider(name: string, appType?: string, databasePath = findDatabase()): CcsProvider {
  if (!databasePath) throw new Error("CC Switch database was not found");
  const db = openDatabase(databasePath);
  const rows = db.prepare("SELECT id, app_type, name, category, website_url, is_current, settings_config FROM providers ORDER BY app_type, name").all() as unknown as ProviderRow[];
  db.close();
  const matches = rows.filter((row) => row.name.toLocaleLowerCase() === name.toLocaleLowerCase() && (!appType || row.app_type === appType));
  if (matches.length === 0) throw new Error(`Provider not found: ${name}`);
  if (matches.length > 1) throw new Error(`Provider name is ambiguous; use /provider ${matches[0]?.app_type}:${name}`);
  const target = matches[0];
  withWriteDatabase(databasePath, (writeDb) => {
    writeDb.prepare("UPDATE providers SET is_current = 0 WHERE app_type = ?").run(target.app_type);
    writeDb.prepare("UPDATE providers SET is_current = 1 WHERE id = ? AND app_type = ?").run(target.id, target.app_type);
  });
  writeCurrentSetting(databasePath, target.app_type, target.name);
  return { id: target.id, name: target.name, appType: target.app_type, current: true, category: target.category, websiteUrl: target.website_url, configuredModels: configuredModels(target.settings_config) };
}

export function setCcsModel(model: string, databasePath = findDatabase()): CcsConnection {
  if (!databasePath) throw new Error("CC Switch database was not found");
  const connection = resolveCcsConnection(databasePath);
  if (!connection) throw new Error("No current CCS provider with a usable API configuration was found");
  const db = openDatabase(databasePath);
  const row = db.prepare("SELECT id, app_type, settings_config FROM providers WHERE name = ? AND app_type = ? AND is_current = 1").get(connection.providerName, connection.appType) as unknown as { id: string; app_type: string; settings_config: string } | undefined;
  db.close();
  if (!row) throw new Error(`Current provider not found: ${connection.providerName}`);
  const settings = parseJson(row.settings_config);
  if (connection.protocol === "anthropic") {
    const env = settings["env"] && typeof settings["env"] === "object" ? settings["env"] as Record<string, unknown> : {};
    env["ANTHROPIC_MODEL"] = model;
    settings["env"] = env;
  } else {
    const config = typeof settings["config"] === "string" ? settings["config"] : "";
    const replaced = /(^|\n)\s*model\s*=\s*["'][^"']*["']/i.test(config)
      ? config.replace(/(^|\n)(\s*model\s*=\s*)["'][^"']*["']/i, `$1$2"${model}"`)
      : `model = "${model}"\n${config}`;
    settings["config"] = replaced;
  }
  withWriteDatabase(databasePath, (writeDb) => {
    writeDb.prepare("UPDATE providers SET settings_config = ? WHERE id = ? AND app_type = ?").run(JSON.stringify(settings), row.id, row.app_type);
  });
  return { ...connection, model };
}

export function summarizeCcsConfig(databasePath = findDatabase()): CcsConfigSummary {
  if (!databasePath) return { available: false, providerName: null, appType: null, model: null, protocol: null, baseUrl: null, sourcePath: null, error: "CC Switch database was not found" };
  try {
    const connection = resolveCcsConnection(databasePath);
    return connection ? { available: true, providerName: connection.providerName, appType: connection.appType, model: connection.model, protocol: connection.protocol, baseUrl: connection.baseUrl, sourcePath: databasePath, error: null } : { available: false, providerName: null, appType: null, model: null, protocol: null, baseUrl: null, sourcePath: databasePath, error: "No usable current provider" };
  } catch (error) {
    return { available: false, providerName: null, appType: null, model: null, protocol: null, baseUrl: null, sourcePath: databasePath, error: error instanceof Error ? error.message : "Unknown CCS error" };
  }
}

export function formatCcsStatus(snapshot: CcsSnapshot): string {
  if (!snapshot.available) return `CC Switch  unavailable${snapshot.error ? ` (${snapshot.error})` : ""}`;
  const current = Object.entries(snapshot.currentByApp).map(([app, name]) => `${app}=${name}`).join(", ") || "no active provider";
  return `CC Switch  connected · ${current}`;
}

export function formatCcsProviders(snapshot: CcsSnapshot): string {
  if (!snapshot.available) return `\n  ${formatCcsStatus(snapshot)}\n`;
  const rows = snapshot.providers.map((provider) => {
    const marker = provider.current ? "*" : " ";
    const models = provider.configuredModels.length ? ` · ${provider.configuredModels.join(", ")}` : "";
    return `  ${marker} ${provider.appType.padEnd(8)} ${provider.name}${models}`;
  });
  return `\n  CC Switch providers\n${rows.join("\n")}\n\n`;
}

export function formatCcsModels(snapshot: CcsSnapshot, appType?: string): string {
  if (!snapshot.available) return `\n  ${formatCcsStatus(snapshot)}\n`;
  const filter = appType?.toLocaleLowerCase();
  const providers = snapshot.providers.filter((provider) => !filter || provider.appType.toLocaleLowerCase() === filter || provider.name.toLocaleLowerCase() === filter || provider.id.toLocaleLowerCase() === filter);
  const configured = [...new Set(providers.flatMap((provider) => provider.configuredModels))];
  const ids = configured.length ? configured : snapshot.catalogModels.map((model) => model.id);
  const shown = ids.slice(0, 40);
  const suffix = ids.length > shown.length ? `\n  ... and ${ids.length - shown.length} more in CCS catalog` : "";
  return `\n  Models${appType ? ` (${appType})` : ""} · ${ids.length} available\n${shown.map((id) => `  - ${id}`).join("\n")}${suffix}\n\n`;
}
