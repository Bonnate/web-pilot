// Licensed under the Apache License, Version 2.0.
import fs from "node:fs";
import { probeEnvironment } from "../src/browser.mjs";

const env = probeEnvironment();
const problems = [];
console.log(`node: ${env.node}`);
console.log(`default browser: ${env.browserDefault}`);
console.log(`chrome: ${env.chromeExe ?? "NOT FOUND"}`);
console.log(`firefox: ${env.firefoxExe ?? "NOT FOUND"}`);
console.log(`edge: ${env.edgeExe ?? "NOT FOUND"}`);
if (!env.chromeExe && !env.firefoxExe && !env.edgeExe) {
  problems.push("no installed Chrome/Firefox/Edge found; only Playwright-bundled Chromium fallback is available");
}
for (const dir of [env.profileDir, env.outputDir]) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    console.log(`writable: ${dir}`);
  } catch (error) {
    problems.push(`cannot create ${dir}: ${error.message}`);
  }
}
try {
  await import("playwright");
  console.log("playwright: import OK");
} catch (error) {
  problems.push(`playwright import failed: ${error.message}`);
}
if (problems.length) {
  console.error(`doctor FAILED:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log("doctor OK");
