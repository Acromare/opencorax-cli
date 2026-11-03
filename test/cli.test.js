import assert from "node:assert/strict";
import test from "node:test";
import { getBirdArt, renderConversation, renderPrompt, renderWelcome, VERSION } from "../src/cli.ts";

test("version uses a valid semantic version", () => {
  assert.match(VERSION, /^\d+\.\d+\.\d+$/);
});

test("raven art is composed of multiple stable lines", () => {
  const art = getBirdArt();
  assert.equal(art.length, 22);
  assert.ok(art.every((line) => line.length === 60));
  assert.ok(art.some((line) => line.includes("█")));
  const narrow = getBirdArt(36);
  assert.ok(narrow.every((line) => line.length === 36));
});

test("welcome panel includes honest integration states", () => {
  const output = renderWelcome("C:\\projects\\website", 68);
  assert.match(output, /website/);
  assert.match(output, /Opus 4\.1/);
  assert.match(output, /API Usage Billing/);
  assert.equal(output.split("\n")[2]?.length, 68);
  assert.equal(output.split("\n").length, 4);
});

test("conversation uses a framed Claude-style message layout", () => {
  const output = renderConversation("你好", 100);
  assert.match(output, />  你好/);
  assert.match(output, /Hello! I'm OpenCorax/);
  assert.match(output, /How can I help you today/);
  const firstRow = output.split("\n")[0];
  assert.equal(firstRow?.length, 100);
});

test("the message prompt keeps a visible border and input marker", () => {
  const output = renderPrompt(60);
  assert.match(output, />/);
  assert.match(output, /auto mode on/);
  assert.match(output, /shift\+tab to cycle/);
  assert.match(output, /\n/);
});
