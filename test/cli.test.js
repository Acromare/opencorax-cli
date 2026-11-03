import assert from "node:assert/strict";
import test from "node:test";
import { getBirdArt, renderPrompt, renderWelcome, VERSION } from "../src/cli.ts";

test("version uses a valid semantic version", () => {
  assert.match(VERSION, /^\d+\.\d+\.\d+$/);
});

test("raven art is composed of multiple stable lines", () => {
  const art = getBirdArt();
  assert.equal(art.length, 10);
  assert.ok(art.some((line) => line.includes("◉")));
  assert.ok(art.some((line) => line.includes("❯")));
});

test("welcome panel includes honest integration states", () => {
  const output = renderWelcome("C:\\projects\\website", 68);
  assert.match(output, /website/);
  assert.match(output, /Not connected/);
  assert.match(output, /Prototype/);
  assert.equal(output.split("\n")[0]?.length, 68);
});

test("the message prompt keeps a visible border and input marker", () => {
  const output = renderPrompt(60);
  assert.match(output, /╭─ MESSAGE/);
  assert.match(output, /╰─❯/);
  assert.match(output, /\n/);
});
