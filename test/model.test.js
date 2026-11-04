import assert from "node:assert/strict";
import test from "node:test";
import { callModel, ModelCallError } from "../src/model.ts";

function response(body, ok = true, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

test("Anthropic connections send a messages request and extract text", async () => {
  let request;
  const text = await callModel("你好", {
    providerName: "Demo Claude",
    appType: "claude",
    baseUrl: "https://example.test",
    apiKey: "secret",
    model: "claude-demo",
    protocol: "anthropic",
  }, async (url, init) => {
    request = { url, init };
    return response({ content: [{ type: "text", text: "你好，我可以帮你。" }] });
  });
  assert.equal(text, "你好，我可以帮你。");
  assert.equal(request.url, "https://example.test/v1/messages");
  assert.match(request.init.headers["x-api-key"], /secret/);
  assert.match(request.init.body, /claude-demo/);
});

test("OpenAI responses connections extract output_text", async () => {
  const text = await callModel("hello", {
    providerName: "Demo OpenAI",
    appType: "codex",
    baseUrl: "https://example.test/v1",
    apiKey: "secret",
    model: "gpt-demo",
    protocol: "openai-responses",
  }, async (url) => {
    assert.equal(url, "https://example.test/v1/responses");
    return response({ output_text: "Hello from the model." });
  });
  assert.equal(text, "Hello from the model.");
});

test("provider failures become safe actionable errors", async () => {
  await assert.rejects(
    callModel("hello", { providerName: "Demo", appType: "claude", baseUrl: "https://example.test", apiKey: "secret", model: "demo", protocol: "anthropic" }, async () => response({ error: { message: "invalid api key" } }, false, 401)),
    (error) => error instanceof ModelCallError && /invalid api key/.test(error.message),
  );
});
