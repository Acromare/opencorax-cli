import assert from "node:assert/strict";
import test from "node:test";
import { getBirdArt, renderPrompt, renderUserMessage, renderWelcome, VERSION } from "../src/cli.ts";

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
  assert.match(output, /Not connected/);
  assert.match(output, /Prototype/);
  assert.equal(output.split("\n")[0]?.length, 68);
  assert.equal(output.split("\n").length, 28);
});

test("wide welcome uses the reference dashboard layout", () => {
  const output = renderWelcome("C:\\projects\\opencorax", 100);
  assert.match(output, /Tips for getting started/);
  assert.match(output, /What's new/);
  assert.doesNotMatch(output, /Hello! I'm OpenCorax/);
  assert.doesNotMatch(output, />  你好/);
  assert.match(output, /Ready to help/);
  const firstRow = output.split("\n")[0];
  assert.equal(firstRow?.length, 100);
});

test("the message prompt keeps a visible border and input marker", () => {
  const output = renderPrompt(60);
  assert.match(output, /\n> \n/);
  assert.match(output, /auto mode on/);
  assert.match(output, /shift\+tab to cycle/);
  assert.match(output, /\n/);
});

test("sent messages get a full-width distinction row", () => {
  const output = renderUserMessage("你好", 60);
  const rows = output.split("\n");
  assert.equal(rows.length, 3);
  assert.equal(rows[0]?.length, 60);
  assert.match(rows[1] ?? "", /^> 你好/);
  assert.equal(rows[2]?.length, 60);
});
