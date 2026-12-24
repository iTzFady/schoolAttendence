#!/usr/bin/env node
/**
 * Runs the API and the Expo web app together from the repo root.
 * No extra dependency required: streams prefixed output and shuts both down on Ctrl+C.
 */
import { spawn } from "node:child_process";

const isWin = process.platform === "win32";
const shell = isWin;

const targets = [
  {
    name: "api",
    color: "\x1b[36m",
    command: "dotnet",
    args: ["run", "--project", "src/Iftiqad.Api", "--urls", "http://localhost:5080"],
  },
  {
    name: "web",
    color: "\x1b[35m",
    command: isWin ? "pnpm.cmd" : "pnpm",
    args: ["--dir", "mobile", "web"],
  },
];

const reset = "\x1b[0m";
const children = [];

function pipe(stream, name, color, target) {
  let buffer = "";
  stream.on("data", (chunk) => {
    buffer += chunk.toString();
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (line.trim().length) {
        target.write(`${color}[${name}]${reset} ${line}\n`);
      }
    }
  });
  stream.on("end", () => {
    if (buffer.trim().length) target.write(`${color}[${name}]${reset} ${buffer}\n`);
  });
}

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      try {
        if (isWin) spawn("taskkill", ["/pid", String(child.pid), "/f", "/t"]);
        else process.kill(-child.pid, "SIGTERM");
      } catch {
        child.kill("SIGTERM");
      }
    }
  }
  setTimeout(() => process.exit(code), 300);
}

for (const target of targets) {
  const child = spawn(target.command, target.args, {
    shell,
    detached: !isWin,
    env: { ...process.env, FORCE_COLOR: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  pipe(child.stdout, target.name, target.color, process.stdout);
  pipe(child.stderr, target.name, target.color, process.stderr);
  child.on("exit", (code) => {
    if (!shuttingDown && code && code !== 0) {
      console.error(`${target.color}[${target.name}]${reset} exited with code ${code}`);
      shutdown(code);
    }
  });
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
console.log("Starting Iftiqad API (http://localhost:5080) and Expo web...");
