#!/usr/bin/env bun

// Single local verification gate: matches the required CI checks (`lint` and `test`).

import { spawnSync } from "node:child_process";

const STEPS = [
  { label: "lint", command: ["bun", "run", "lint"], env: {} },
  { label: "test", command: ["bun", "test"], env: {} },
  { label: "feature-map", command: ["bun", "run", "control", "map", "--check"], env: {} },
];

for (const step of STEPS) {
  console.log(`\n==> ${step.label}`);
  const result = spawnSync(step.command[0], step.command.slice(1), {
    stdio: "inherit",
    env: { ...process.env, ...step.env },
  });
  if (result.error) {
    console.error(result.error);
    process.exit(1);
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}
