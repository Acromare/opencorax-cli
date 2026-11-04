import type { CcsConnection } from "./ccs.js";
import { resolveCcsConnection } from "./ccs.js";

export class ModelCallError extends Error {}

type FetchLike = typeof fetch;

function endpoint(baseUrl: string, suffix: string): string {
  const normalized = baseUrl.replace(/\/+$/, "");
  return normalized.endsWith("/v1") ? `${normalized}${suffix}` : `${normalized}/v1${suffix}`;
}

async function readError(response: Response): Promise<string> {
  const body = await response.text().catch(() => "");
  if (!body) return `HTTP ${response.status}`;
  try {
    const parsed: unknown = JSON.parse(body);
    if (parsed && typeof parsed === "object") {
      const record = parsed as Record<string, unknown>;
      const error = record["error"];
      if (typeof error === "string") return error;
      if (error && typeof error === "object" && typeof (error as Record<string, unknown>)["message"] === "string") return (error as Record<string, string>)["message"];
      if (typeof record["message"] === "string") return record["message"];
    }
  } catch {
    // Keep a short text response when the provider did not return JSON.
  }
  return body.slice(0, 240);
}

function extractText(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const record = payload as Record<string, unknown>;
  if (typeof record["output_text"] === "string") return record["output_text"];
  const choices = record["choices"];
  if (Array.isArray(choices)) {
    const content = (choices[0] as Record<string, unknown> | undefined)?.["message"];
    if (content && typeof content === "object" && typeof (content as Record<string, unknown>)["content"] === "string") return (content as Record<string, string>)["content"];
  }
  const content = record["content"];
  if (Array.isArray(content)) return content.map((part) => part && typeof part === "object" && typeof (part as Record<string, unknown>)["text"] === "string" ? (part as Record<string, string>)["text"] : "").join("");
  const output = record["output"];
  if (Array.isArray(output)) {
    const parts = output.flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const content = (item as Record<string, unknown>)["content"];
      return Array.isArray(content) ? content : [];
    });
    return parts.map((part) => part && typeof part === "object" && typeof (part as Record<string, unknown>)["text"] === "string" ? (part as Record<string, string>)["text"] : "").join("");
  }
  return "";
}

export async function callModel(message: string, connection: CcsConnection, fetchImpl: FetchLike = fetch): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120_000);
  try {
    let url: string;
    let body: Record<string, unknown>;
    let headers: Record<string, string>;
    if (connection.protocol === "anthropic") {
      url = endpoint(connection.baseUrl, "/messages");
      headers = { "content-type": "application/json", "x-api-key": connection.apiKey, "anthropic-version": "2023-06-01" };
      body = { model: connection.model, max_tokens: 4096, messages: [{ role: "user", content: message }] };
    } else if (connection.protocol === "openai-responses") {
      url = endpoint(connection.baseUrl, "/responses");
      headers = { "content-type": "application/json", authorization: `Bearer ${connection.apiKey}` };
      body = { model: connection.model, input: message };
    } else {
      url = endpoint(connection.baseUrl, "/chat/completions");
      headers = { "content-type": "application/json", authorization: `Bearer ${connection.apiKey}` };
      body = { model: connection.model, messages: [{ role: "user", content: message }] };
    }
    const response = await fetchImpl(url, { method: "POST", headers, body: JSON.stringify(body), signal: controller.signal });
    if (!response.ok) throw new ModelCallError(`Model request failed: ${await readError(response)}`);
    const text = extractText(await response.json());
    if (!text.trim()) throw new ModelCallError("Model returned an empty response");
    return text.trim();
  } catch (error) {
    if (error instanceof ModelCallError) throw error;
    if (error instanceof Error && error.name === "AbortError") throw new ModelCallError("Model request timed out after 120 seconds");
    throw new ModelCallError(`Model request failed: ${error instanceof Error ? error.message : "Unknown network error"}`);
  } finally {
    clearTimeout(timeout);
  }
}

export async function callCurrentModel(message: string, fetchImpl: FetchLike = fetch): Promise<{ text: string; providerName: string; model: string }> {
  const connection = resolveCcsConnection();
  if (!connection) throw new ModelCallError("No current CCS provider with a usable API configuration was found");
  return { text: await callModel(message, connection, fetchImpl), providerName: connection.providerName, model: connection.model };
}
