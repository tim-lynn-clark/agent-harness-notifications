// omp adapter for cnw: turns omp agent events into cnw sounds.
//
// omp reports when a prompt is answered, so prompts are registered with
// `cnw notify --pending` and cancelled with `cnw resolve`. The same ~6 s gate
// Claude Code applies before its "still waiting" notification keeps a prompt
// you answer straight away silent.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

const PROMPT_GATE_MS = 6000;
const IDLE_REMINDER_MS = 60_000;

// The cnw commands a user runs by hand, each registered as /cnw:<name> like the plugin's
// skills/<name> in Claude Code. hook, notify, resolve and turn-end are the agents' own.
const USER_COMMANDS = [
  { name: "doctor", description: "Check the cnw setup (config, clips, audio player, spoken names, macOS visual signal) and show recent sound events" },
  { name: "play", description: "Play a category's configured sound: /cnw:play CATEGORY" },
  { name: "mute", description: "Silence cnw's sounds (visual signals stay on): /cnw:mute [DURATION], e.g. 45 (minutes), 45m or 2h; no duration mutes until /cnw:unmute" },
  { name: "unmute", description: "Turn cnw's sounds back on after /cnw:mute" },
  { name: "init", description: "Write the default cnw config file if none exists" },
  { name: "voices", description: "List the bundled voices, or hear one: /cnw:voices [play ID [CATEGORY]]" },
  { name: "kokoro", description: "Spoken names in the clips' voice: /cnw:kokoro install [--from DIR] | urls | remove" },
  { name: "visual", description: "On-screen signal and menu bar orb for waiting sessions (macOS): /cnw:visual install | uninstall | critters | preview [CATEGORY] [--critter ID]" },
];

type TimerHandle = unknown;
interface Ctx {
  agent?: { kind?: string };
  cwd?: string;
  sessionManager?: { getSessionId?: () => string };
  setTimeout?: (fn: () => void, ms: number) => TimerHandle;
  clearTimer?: (handle: TimerHandle) => void;
}
type Handler = (event: unknown, ctx: Ctx) => void;
interface ExtensionAPI {
  on(event: string, handler: Handler): void;
  registerCommand(
    name: string,
    command: { description: string; handler: (args: string, ctx: Ctx) => Promise<void> },
  ): void;
  sendMessage(message: { customType: string; content: string; display: boolean }): void;
}

function field(value: unknown, key: string): unknown {
  return value !== null && typeof value === "object" && key in value
    ? (value as Record<string, unknown>)[key]
    : undefined;
}

// The binary cnw's build script writes for this platform, relative to this file.
function cnwBinary(): string | undefined {
  const os = { darwin: "darwin", linux: "linux", win32: "windows" }[process.platform as string];
  const arch = { arm64: "arm64", x64: "amd64" }[process.arch as string];
  if (!os || !arch) return undefined;
  const exe = os === "windows" ? "cnw.exe" : "cnw";
  const path = fileURLToPath(new URL(`../bin/${os}-${arch}/${exe}`, import.meta.url));
  return existsSync(path) ? path : undefined;
}

// Runs cnw to completion and returns everything it printed. Commands report failures
// on stderr and exit non-zero, and the output matters most then. Streams decode as
// UTF-8 so a character split across two chunks stays whole.
function capture(bin: string, args: string[], cwd?: string): Promise<string> {
  const { promise, resolve } = Promise.withResolvers<string>();
  let out = "";
  const child = spawn(bin, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout?.setEncoding("utf8").on("data", (chunk: string) => (out += chunk));
  child.stderr?.setEncoding("utf8").on("data", (chunk: string) => (out += chunk));
  child.on("error", (err) => resolve(`cnw ${args.join(" ")}: ${err.message}`));
  child.on("close", () => resolve(out.trimEnd()));
  return promise;
}

// Splits what the user typed after a command into words, as a shell would for plain
// words, "double" or 'single' quoted words, and a leading ~ (no shell runs cnw here).
function splitArgs(line: string): string[] {
  return Array.from(line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g), ([, dq, sq, word]) => {
    if (word !== undefined && (word === "~" || word.startsWith("~/"))) return homedir() + word.slice(1);
    return dq ?? sq ?? word;
  });
}

// Final assistant message of a run: its stop reason and text.
function lastReply(event: unknown): { stopReason?: string; text: string } {
  const messages = field(event, "messages");
  if (!Array.isArray(messages)) return { text: "" };
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (field(m, "role") !== "assistant") continue;
    const content = field(m, "content");
    const text = Array.isArray(content)
      ? content
          .filter((b) => field(b, "type") === "text")
          .map((b) => String(field(b, "text") ?? ""))
          .join("\n")
      : "";
    const stopReason = field(m, "stopReason");
    return { stopReason: typeof stopReason === "string" ? stopReason : undefined, text };
  }
  return { text: "" };
}

export default function cnwExtension(pi: ExtensionAPI): void {
  const bin = cnwBinary();

  for (const { name, description } of USER_COMMANDS) {
    pi.registerCommand(`cnw:${name}`, {
      description,
      handler: async (line, ctx) => {
        const args = [name, ...splitArgs(line)];
        const shown = "`" + ["cnw", name, line.trim()].filter(Boolean).join(" ") + "`";
        if (!bin) {
          const missing = `cnw has no binary for ${process.platform}-${process.arch} (a clone needs ./scripts/build.sh)`;
          pi.sendMessage({ customType: "cnw.command", content: `${shown}\n\n${missing}`, display: true });
          return;
        }
        // --from reads local archives, so only a plain install can download.
        if (name === "kokoro" && args[1] === "install" && !args.some((a) => /^--?from(=|$)/.test(a))) {
          const notice = `${shown}: unless Kokoro is already installed, this downloads ~376 MB and can take a few minutes.`;
          pi.sendMessage({ customType: "cnw.command", content: notice, display: true });
        }
        const out = (await capture(bin, args, ctx.cwd)) || "(done, no output)";
        pi.sendMessage({ customType: "cnw.command", content: `${shown}\n\n\`\`\`text\n${out}\n\`\`\``, display: true });
      },
    });
  }

  if (!bin) return; // not built for this platform: stay silent
  const fallbackSession = `omp-${process.pid}`;
  let idleTimer: { handle: TimerHandle; ctx: Ctx } | undefined;

  const run = (args: string[], stdin?: string): void => {
    try {
      const child = spawn(bin, args, { stdio: [stdin === undefined ? "ignore" : "pipe", "ignore", "ignore"] });
      child.on("error", () => {});
      if (stdin !== undefined) child.stdin?.end(stdin);
      child.unref();
    } catch {
      // A sound is never worth disturbing the session.
    }
  };
  const session = (ctx: Ctx): string => {
    try {
      return ctx.sessionManager?.getSessionId?.() || fallbackSession;
    } catch {
      return fallbackSession;
    }
  };
  const clearIdle = (): void => {
    if (idleTimer) idleTimer.ctx.clearTimer?.(idleTimer.handle);
    idleTimer = undefined;
  };
  // --cwd lets cnw announce the project and worktree after the clip.
  const prompt = (category: string, ctx: Ctx): void => {
    const dir = ctx.cwd ? ["--cwd", ctx.cwd] : [];
    run(["notify", category, "--session", session(ctx), ...dir, "--pending", "--after", String(PROMPT_GATE_MS)]);
  };
  const resolve = (ctx: Ctx): void => run(["resolve", "--session", session(ctx)]);

  // Subagents run headless; only the main agent's prompts and turns need you.
  const on = (event: string, handler: Handler): void =>
    pi.on(event, (e, ctx) => {
      if (ctx.agent?.kind !== "sub") handler(e, ctx);
    });

  on("tool_approval_requested", (_e, ctx) => prompt("permission", ctx));
  on("tool_approval_resolved", (_e, ctx) => resolve(ctx));
  on("tool_call", (e, ctx) => {
    if (field(e, "toolName") === "ask") prompt("question", ctx);
  });
  on("tool_execution_end", (e, ctx) => {
    if (field(e, "toolName") === "ask") resolve(ctx);
  });
  on("plan_review_requested", (_e, ctx) => prompt("plan_approval", ctx));
  on("plan_review_resolved", (_e, ctx) => resolve(ctx));

  on("agent_start", () => clearIdle());
  on("session_shutdown", (_e, ctx) => {
    clearIdle();
    resolve(ctx);
  });
  on("input", (_e, ctx) => {
    clearIdle();
    resolve(ctx);
  });

  on("agent_end", (e, ctx) => {
    if (field(e, "willContinue") === true) return; // more work is already scheduled
    const { stopReason, text } = lastReply(e);
    const sid = session(ctx);
    if (stopReason === "aborted") {
      resolve(ctx); // you interrupted it: no sound
      return;
    }
    const dir = ctx.cwd ? ["--cwd", ctx.cwd] : [];
    run(["turn-end", "--session", sid, ...dir, ...(stopReason === "error" ? ["--error"] : [])], text);
    clearIdle();
    const handle = ctx.setTimeout?.(() => {
      idleTimer = undefined;
      run(["notify", "idle_reminder", "--session", sid, ...dir]);
    }, IDLE_REMINDER_MS);
    if (handle !== undefined) idleTimer = { handle, ctx };
  });
}
