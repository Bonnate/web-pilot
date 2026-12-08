// Licensed under the Apache License, Version 2.0.
// Verifies the headed Chrome was launched WITHOUT --no-sandbox by inspecting
// the OS process command lines for our profile dir. Run: node scripts/sandbox-check.mjs
import { execFileSync } from "node:child_process";
import { BrowserController } from "../src/browser.mjs";

const controller = new BrowserController();
const opened = await controller.open({ browser: "chrome" });
console.log(`open: browser=${opened.browser} headless=${opened.headless}`);
const { repoRoot } = await import("../src/browser.mjs");
import path from "node:path";
const profileDir = process.env.BROWSER_CONTROL_PROFILE_DIR ?? path.join(repoRoot, "profile");
let out = "";
try {
  out = execFileSync(
    "powershell",
    ["-NoProfile", "-Command", "Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | Select-Object -ExpandProperty CommandLine"],
    { encoding: "utf8", timeout: 20000 },
  );
} catch (error) {
  console.error(`process-list failed: ${error.message}`);
  await controller.close();
  process.exit(1);
}
const ours = out.split(/\r?\n/).filter((line) => profileDir && line.includes(profileDir));
console.log(`chrome processes with our profile: ${ours.length}`);
if (!ours.length) {
  console.error("could not find our chrome process; full list head:");
  console.error(out.split(/\r?\n/).slice(0, 5).join("\n"));
  await controller.close();
  process.exit(1);
}
const withNoSandbox = ours.filter((line) => line.includes("--no-sandbox"));
console.log(`with --no-sandbox: ${withNoSandbox.length}`);
if (withNoSandbox.length) {
  console.error(withNoSandbox[0].slice(0, 600));
  await controller.close();
  process.exit(1);
}
console.log(`sample cmdline: ${ours[0].slice(0, 300)}...`);
await controller.close();
console.log("sandbox-check OK (no --no-sandbox)");
