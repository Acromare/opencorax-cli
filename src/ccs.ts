import { existsSync } from "node:fs";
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

export function readCcsSnapshot(databasePath = findDatabase()): CcsSnapshot {
  if (!databasePath) {
    return { available: false, sourcePath: null, error: "CC Switch database was not found", providers: [], catalogModels: [], currentByApp: {} };
  }
  try {
    // node:sqlite ships with current Node releases; load lazily so older Node
    // versions can still run OpenCorax and report CCS as unavailable.
    const { DatabaseSync } = require("node:sqlite") as typeof import("node:sqlite");
    const db = new DatabaseSync(databasePath, { readOnly: true });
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
  const providers = snapshot.providers.filter((provider) => !appType || provider.appType === appType);
  const configured = [...new Set(providers.flatMap((provider) => provider.configuredModels))];
  const ids = configured.length ? configured : snapshot.catalogModels.map((model) => model.id);
  const shown = ids.slice(0, 40);
  const suffix = ids.length > shown.length ? `\n  ... and ${ids.length - shown.length} more in CCS catalog` : "";
  return `\n  Models${appType ? ` (${appType})` : ""} · ${ids.length} available\n${shown.map((id) => `  - ${id}`).join("\n")}${suffix}\n\n`;
}
