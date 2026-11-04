#!/usr/bin/env node

import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import path from "node:path";
import process from "node:process";
import { RAVEN_HEIGHT, RAVEN_PALETTE, RAVEN_ROWS, RAVEN_WIDTH } from "./raven-pixels.js";
import { formatCcsModels, formatCcsProviders, formatCcsStatus, readCcsSnapshot, setCcsModel, summarizeCcsConfig, switchCcsProvider } from "./ccs.js";
import { callCurrentModel, ModelCallError } from "./model.js";

export const VERSION = "0.1.0";
const WELCOME_BIRD_WIDTH = 42;

const palette = {
  accent: "\u001b[38;2;194;165;255m",
  soft: "\u001b[38;2;158;146;180m",
  ink: "\u001b[38;2;241;237;249m",
  green: "\u001b[38;2;130;220;177m",
  gold: "\u001b[38;2;238;196;132m",
  reset: "\u001b[0m",
};
const chromeTint = "\u001b[1;38;2;194;165;255m";
const messageBackground = "\u001b[48;2;54;48;72m\u001b[38;2;241;237;249m";

function color(value: string, tint: string): string {
  const enabled =
    process.stdout.isTTY &&
    process.env["NO_COLOR"] === undefined &&
    process.env["FORCE_COLOR"] !== "0";
  return enabled ? `${tint}${value}${palette.reset}` : value;
}

// The interface chrome stays visibly purple even when NO_COLOR is set for body text.
function chrome(value: string): string {
  const enabled = process.stdout.isTTY && process.env["FORCE_COLOR"] !== "0";
  return enabled ? `${chromeTint}${value}${palette.reset}` : value;
}

function highlightedMessage(value: string, width: number): string {
  const content = fit(`> ${value}`, width);
  const enabled = process.stdout.isTTY && process.env["FORCE_COLOR"] !== "0";
  return enabled ? `${messageBackground}${content}${palette.reset}` : content;
}

export function renderUserMessageLine(message: string, width = 68): string {
  const frameWidth = Math.max(40, Math.min(140, Math.floor(width)));
  return highlightedMessage(message, frameWidth);
}

export function renderUserMessage(message: string, width = 68): string {
  const frameWidth = Math.max(40, Math.min(140, Math.floor(width)));
  return [
    chrome("─".repeat(frameWidth)),
    renderUserMessageLine(message, frameWidth),
    chrome("─".repeat(frameWidth)),
  ].join("\n");
}

function escapeColor(hex: string, background: boolean): string {
  const red = parseInt(hex.slice(1, 3), 16);
  const green = parseInt(hex.slice(3, 5), 16);
  const blue = parseInt(hex.slice(5, 7), 16);
  return `\u001b[${background ? 48 : 38};2;${red};${green};${blue}m`;
}

/** Renders two image pixels per character without painting over the terminal background. */
export function getBirdArt(maxWidth = RAVEN_WIDTH): readonly string[] {
  const width = Math.max(1, Math.min(RAVEN_WIDTH, Math.floor(maxWidth)));
  let height = Math.max(2, Math.round(RAVEN_HEIGHT * width / RAVEN_WIDTH));
  if (height % 2 !== 0) height++;
  const colored = process.stdout.isTTY && process.env["NO_COLOR"] === undefined && process.env["FORCE_COLOR"] !== "0";
  const pixel = (x: number, y: number): string => {
    const sourceX = Math.min(RAVEN_WIDTH - 1, Math.floor(x * RAVEN_WIDTH / width));
    const sourceY = Math.min(RAVEN_HEIGHT - 1, Math.floor(y * RAVEN_HEIGHT / height));
    const index = RAVEN_ROWS[sourceY]?.[sourceX] ?? ".";
    return index === "." ? "" : RAVEN_PALETTE[parseInt(index, 16)] ?? "";
  };
  const result: string[] = [];
  for (let y = 0; y < height; y += 2) {
    let row = "";
    for (let x = 0; x < width; x++) {
      const top = pixel(x, y);
      const bottom = pixel(x, y + 1);
      if (!colored) {
        row += top && bottom ? "█" : top ? "▀" : bottom ? "▄" : " ";
      } else if (top && bottom) {
        row += `${escapeColor(top, false)}${escapeColor(bottom, true)}▀${palette.reset}`;
      } else if (top) {
        row += `${escapeColor(top, false)}▀${palette.reset}`;
      } else if (bottom) {
        row += `${escapeColor(bottom, false)}▄${palette.reset}`;
      } else {
        row += " ";
      }
    }
    result.push(row);
  }
  return result;
}

function visualLength(value: string): number {
  let length = 0;
  const visible = value.replace(/\x1B\[[0-?]*[ -/]*[@-~]/gu, "");
  for (const character of visible) {
    if (/\p{Mark}/u.test(character)) continue;
    length += /[\u1100-\u115f\u2329\u232a\u2e80-\ua4cf\uac00-\ud7af\uf900-\ufaff\ufe10-\ufe6f\uff00-\uff60\uffe0-\uffe6]/u.test(
      character,
    )
      ? 2
      : 1;
  }
  return length;
}

function fit(value: string, width: number): string {
  if (visualLength(value) <= width) {
    return value + " ".repeat(width - visualLength(value));
  }
  let clipped = "";
  let used = 0;
  for (const character of value) {
    const nextWidth = visualLength(character);
    if (used + nextWidth > width - 1) break;
    clipped += character;
    used += nextWidth;
  }
  return clipped + "…".repeat(width - used);
}

function frameRow(value: string, width: number): string {
  return `${chrome("│")} ${fit(value, width - 4)} ${chrome("│")}`;
}

function centeredFrameRow(value: string, width: number): string {
  const padding = Math.max(0, Math.floor((width - 4 - visualLength(value)) / 2));
  return frameRow(" ".repeat(padding) + value, width);
}

function centeredValue(value: string, width: number): string {
  const padding = Math.max(0, Math.floor((width - 4 - visualLength(value)) / 2));
  return " ".repeat(padding) + value;
}

function panel(lines: readonly string[], width: number): string[] {
  return [
    chrome(`╭${"─".repeat(width - 2)}╮`),
    ...lines.map((line) => frameRow(line, width)),
    chrome(`╰${"─".repeat(width - 2)}╯`),
  ];
}

function sideBySide(left: readonly string[], right: readonly string[], gap = 1): string[] {
  const height = Math.max(left.length, right.length);
  const leftWidth = visualLength(left[0] ?? "");
  const rightWidth = visualLength(right[0] ?? "");
  const blankLeft = " ".repeat(leftWidth);
  const blankRight = " ".repeat(rightWidth);
  const output: string[] = [];
  for (let index = 0; index < height; index++) {
    output.push(
      `${left[index] ?? blankLeft}${" ".repeat(gap)}${right[index] ?? blankRight}`,
    );
  }
  return output;
}

function renderCompactWelcome(projectPath: string, frameWidth: number): string {
  const innerWidth = frameWidth - 4;
  const birdArt = getBirdArt(Math.min(innerWidth, WELCOME_BIRD_WIDTH));
  const birdWidth = Math.max(...birdArt.map(visualLength));
  const separator = chrome(`├${"─".repeat(frameWidth - 2)}┤`);
  return [
    chrome(`╭${"─".repeat(frameWidth - 2)}╮`),
    frameRow("", frameWidth),
    centeredFrameRow(color("*", palette.gold), frameWidth),
    ...birdArt.map((row) =>
      frameRow(
        " ".repeat(Math.floor(Math.max(0, innerWidth - birdWidth) / 2)) + row,
        frameWidth,
      ),
    ),
    frameRow("", frameWidth),
    centeredFrameRow(color("O P E N C O R A X", palette.ink), frameWidth),
    centeredFrameRow(color("A coding assistant for your terminal", palette.soft), frameWidth),
    separator,
    frameRow(`PROJECT  ${path.basename(projectPath) || projectPath}`, frameWidth),
    frameRow(`MODEL    ${color("Not connected", palette.gold)}`, frameWidth),
    frameRow(`ACCOUNT  ${color("Not connected", palette.soft)}`, frameWidth),
    frameRow(`MODE     ${color("Prototype · local only", palette.green)}`, frameWidth),
    frameRow("", frameWidth),
    chrome(`╰${"─".repeat(frameWidth - 2)}╯`),
  ].join("\n");
}

export function renderWelcome(projectPath: string, width = 68): string {
  const frameWidth = Math.max(40, Math.min(140, Math.floor(width)));
  if (frameWidth < 86) return renderCompactWelcome(projectPath, frameWidth);

  const leftWidth = Math.max(30, Math.floor((frameWidth - 3) * 0.28));
  const rightWidth = frameWidth - leftWidth - 1;
  const birdArt = getBirdArt(Math.min(24, leftWidth - 4));
  const birdWidth = Math.max(...birdArt.map(visualLength));
  const leftContent = [
    centeredValue(color(`OpenCorax v${VERSION}`, palette.accent), leftWidth),
    "",
    ...birdArt.map((row) =>
      " ".repeat(Math.floor(Math.max(0, leftWidth - 4 - birdWidth) / 2)) + row,
    ),
    "",
    centeredValue(color("OpenCorax", palette.ink), leftWidth),
    centeredValue(color("Your AI Coding Terminal", palette.soft), leftWidth),
    "",
    color("!  Prototype · local only", palette.gold),
    `+  ${path.basename(projectPath) || projectPath}`,
    color("o  Ready to help", palette.green),
  ];
  const rightContent = [
    color(">  Tips for getting started", palette.accent),
    "Run /init to create an OPENCorax.md file with instructions for OpenCorax.",
    `Project directory: ${projectPath}`,
    "Keep related projects organized for the best experience.",
    "",
    "─".repeat(Math.max(1, rightWidth - 4)),
    "",
    color(">  What's new", palette.accent),
    `${color("-", palette.accent)}  Reference-inspired terminal dashboard`,
    `${color("-", palette.accent)}  Compact pixel raven with purple shading`,
    `${color("-", palette.accent)}  Slash commands remain available locally`,
  ];
  const contentHeight = Math.max(leftContent.length, rightContent.length);
  const paddedLeft = [...leftContent, ...Array(Math.max(0, contentHeight - leftContent.length)).fill("")];
  const paddedRight = [...rightContent, ...Array(Math.max(0, contentHeight - rightContent.length)).fill("")];
  const top = sideBySide(panel(paddedLeft, leftWidth), panel(paddedRight, rightWidth));
  return top.join("\n");
}

export function renderPrompt(width = 68): string {
  const frameWidth = Math.max(40, Math.min(140, Math.floor(width)));
  return [
    "",
    chrome("─".repeat(frameWidth)),
    chrome("> "),
    chrome("─".repeat(frameWidth)),
    `${color("▸ auto mode on", palette.gold)} ${color("(shift+tab to cycle)", palette.soft)}`,
  ].join("\n");
}

function promptPrefix(): string {
  return chrome("> ");
}

export function renderHelp(): string {
  return [
    "",
    color("  COMMANDS", palette.accent),
    "  /help     Show available commands",
    "  /status   Show local integration status",
    "  /providers List providers read from CC Switch",
    "  /models    List models; use /models <provider> to filter",
    "  /use       Set the current provider model",
    "  /provider  Switch the current provider",
    "  /config    Show or update safe CCS configuration",
    "  /login     Show CCS login/configuration guidance",
    "  /ccs       Refresh and show CC Switch status",
    "  /pwd      Show the current project directory",
    "  /login    Show account connection status",
    "  /clear    Clear the terminal and redraw the welcome panel",
    "  /exit     Close OpenCorax",
    "",
    color("  This prototype does not connect to a model or access project files.", palette.soft),
    "",
  ].join("\n");
}

export function renderStatus(projectPath: string, ccs = readCcsSnapshot()): string {
  return [
    "",
    `  PROJECT  ${projectPath}`,
    `  MODEL    ${color("Not connected", palette.gold)}`,
    `  ACCOUNT  ${color("Not connected", palette.soft)}`,
    `  ${formatCcsStatus(ccs)}`,
    "",
  ].join("\n");
}

function renderFooter(): string {
  return `${color("▸ auto mode on", palette.gold)} ${color("(shift+tab to cycle)", palette.soft)}\n`;
}

function renderLoginGuidance(snapshot: ReturnType<typeof readCcsSnapshot>): string {
  const providers = snapshot.providers.map((provider) => `  - ${provider.appType}: ${provider.name}${provider.current ? " (current)" : ""}`).join("\n");
  return `\n  CCS manages provider credentials locally.\n  Choose a provider in CCS, complete its login/API setup there, then run /ccs.\n\n${providers || "  No providers found."}\n\n`;
}

function renderConfig(): string {
  const config = summarizeCcsConfig();
  if (!config.available) return `\n  CCS config unavailable: ${config.error ?? "unknown error"}\n\n`;
  return [
    "",
    "  OpenCorax configuration (safe summary)",
    `  Provider  ${config.providerName}`,
    `  App       ${config.appType}`,
    `  Model     ${config.model}`,
    `  Protocol  ${config.protocol}`,
    `  Endpoint  ${config.baseUrl}`,
    "  Credentials are managed by CC Switch and are not displayed.",
    "",
  ].join("\n");
}

function printUsage(): void {
  process.stdout.write(
    [
      "OpenCorax CLI — local terminal interface prototype",
      "",
      "Usage: corax [--help] [--version]",
      "",
      "Run corax in an interactive terminal to open the bordered conversation prompt.",
      "",
    ].join("\n"),
  );
}

export async function startCli(): Promise<void> {
  const arguments_ = process.argv.slice(2);
  if (arguments_.some((argument) => argument === "--version" || argument === "-v")) {
    process.stdout.write(`corax ${VERSION}\n`);
    return;
  }
  if (arguments_.some((argument) => argument === "--help" || argument === "-h")) {
    printUsage();
    return;
  }
  if (!process.stdin.isTTY) {
    printUsage();
    return;
  }

  const projectPath = process.cwd();
  const width = Math.max(40, Math.min(140, process.stdout.columns ?? 100));
  let ccs = readCcsSnapshot();
  process.stdout.write(`\n${renderWelcome(projectPath, width)}\n`);
  process.stdout.write(`${chrome("─".repeat(width))}\n`);

  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: true,
  });
  prompt.on("SIGINT", () => prompt.close());
  prompt.setPrompt(promptPrefix());
  prompt.prompt();

  for await (const rawLine of prompt) {
    const message = rawLine.trim();
    if (message === "") {
      prompt.prompt();
      continue;
    }

    const [command, ...arguments_] = message.split(/\s+/u);
    const commandName = command?.toLocaleLowerCase() ?? "";
    switch (commandName) {
      case "/help":
      case "?":
        process.stdout.write(renderHelp());
        break;
      case "/status":
        ccs = readCcsSnapshot();
        process.stdout.write(renderStatus(projectPath, ccs));
        break;
      case "/providers":
        ccs = readCcsSnapshot();
        process.stdout.write(formatCcsProviders(ccs));
        break;
      case "/models":
        ccs = readCcsSnapshot();
        process.stdout.write(formatCcsModels(ccs, arguments_.join(" ") || undefined));
        break;
      case "/use":
        if (!arguments_.length) {
          process.stdout.write("\n  Usage: /use <model-id>\n\n");
          break;
        }
        try {
          const connection = setCcsModel(arguments_.join(" "));
          ccs = readCcsSnapshot();
          process.stdout.write(`\n  Model set to ${connection.model} for ${connection.providerName}.\n`);
        } catch (error) {
          process.stdout.write(`\n  ${color(error instanceof Error ? error.message : "Could not set model", palette.gold)}\n\n`);
        }
        break;
      case "/provider": {
        const requested = arguments_.join(" ");
        if (!requested) {
          process.stdout.write(formatCcsProviders(readCcsSnapshot()));
          break;
        }
        const separator = requested.indexOf(":");
        const requestedApp = separator > 0 ? requested.slice(0, separator) : undefined;
        const requestedName = separator > 0 ? requested.slice(separator + 1) : requested;
        try {
          const provider = switchCcsProvider(requestedName, requestedApp);
          ccs = readCcsSnapshot();
          process.stdout.write(`\n  Provider set to ${provider.name} (${provider.appType}).\n`);
        } catch (error) {
          process.stdout.write(`\n  ${color(error instanceof Error ? error.message : "Could not switch provider", palette.gold)}\n\n`);
        }
        break;
      }
      case "/config":
        if (arguments_[0]?.toLocaleLowerCase() === "model" && arguments_.slice(1).length) {
          try {
            const connection = setCcsModel(arguments_.slice(1).join(" "));
            process.stdout.write(`\n  Model set to ${connection.model} for ${connection.providerName}.\n\n`);
          } catch (error) {
            process.stdout.write(`\n  ${color(error instanceof Error ? error.message : "Could not update config", palette.gold)}\n\n`);
          }
        } else if (arguments_[0]?.toLocaleLowerCase() === "provider" && arguments_.slice(1).length) {
          try {
            const provider = switchCcsProvider(arguments_.slice(1).join(" "));
            process.stdout.write(`\n  Provider set to ${provider.name} (${provider.appType}).\n\n`);
          } catch (error) {
            process.stdout.write(`\n  ${color(error instanceof Error ? error.message : "Could not update config", palette.gold)}\n\n`);
          }
        } else {
          process.stdout.write(renderConfig());
        }
        break;
      case "/ccs":
        ccs = readCcsSnapshot();
        process.stdout.write(`${formatCcsStatus(ccs)}\n`);
        break;
      case "/pwd":
        process.stdout.write(`\n  ${projectPath}\n\n`);
        break;
      case "/login":
        ccs = readCcsSnapshot();
        process.stdout.write(renderLoginGuidance(ccs));
        break;
      case "/clear":
        process.stdout.write("\u001b[2J\u001b[H");
        process.stdout.write(`${renderWelcome(projectPath, width)}\n${chrome("─".repeat(width))}\n`);
        break;
      case "/exit":
      case "/quit":
        process.stdout.write("\n  Goodbye.\n");
        prompt.close();
        return;
      default:
        // Readline already echoed the submitted line; replace that line in place
        // so the user message gets a background without appearing twice.
        process.stdout.write(`\u001b[1A\r${renderUserMessageLine(message, width)}\u001b[K\r\n`);
        try {
          const result = await callCurrentModel(message);
          process.stdout.write(`\n  ${color(`${result.providerName} · ${result.model}`, palette.accent)}\n`);
          process.stdout.write(`\n${result.text}\n\n`);
        } catch (error) {
          const detail = error instanceof ModelCallError ? error.message : "Model request failed";
          process.stdout.write(`  ${color(detail, palette.gold)}\n`);
          process.stdout.write(`  ${color("Check /ccs and /providers, then try again.", palette.soft)}\n\n`);
        }
        break;
    }
    process.stdout.write(`${chrome("─".repeat(width))}\n${renderFooter()}`);
    prompt.prompt();
  }

  process.stdout.write("\n  Goodbye.\n");
}

const executedPath = process.argv[1];
if (
  executedPath !== undefined &&
  fileURLToPath(import.meta.url) === path.resolve(executedPath)
) {
  void startCli().catch((error: unknown) => {
    const detail = error instanceof Error ? error.message : "Unknown error";
    process.stderr.write(`corax: ${detail}\n`);
    process.exitCode = 1;
  });
}
