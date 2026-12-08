// Licensed under the Apache License, Version 2.0.
// Opens the user's main Chrome profile when Chrome, or that profile, is closed.
import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// Chrome's own record of its profiles (directory names such as "Default" or "Profile 3").
export function chromeProfiles() {
  try {
    const file = path.join(process.env.LOCALAPPDATA, "Google", "Chrome", "User Data", "Local State");
    return JSON.parse(fs.readFileSync(file, "utf8")).profile ?? {};
  } catch {
    return {};
  }
}

// Browser processes without --user-data-dir are the everyday profile; test and
// automation windows always pass one.
const QUERY = "@(Get-CimInstance Win32_Process -Filter \"Name='chrome.exe'\" | Where-Object { $_.CommandLine -notmatch '--type=|--user-data-dir' }).Count";

const everydayChromeRunning = () => new Promise((resolve) => {
  execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", QUERY],
    { windowsHide: true, timeout: 10000 }, (error, stdout) => resolve(error ? true : Number(stdout.trim()) > 0));
});

export async function wakeChrome(profile) {
  if (process.platform !== "win32" || process.env.WEB_PILOT_NO_LAUNCH) return;
  const { last_used: lastUsed, last_active_profiles: open = [] } = chromeProfiles();
  const main = profile ?? lastUsed;
  if (await everydayChromeRunning() && (!main || open.includes(main))) return;
  const exe = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA]
    .filter(Boolean)
    .map((base) => path.join(base, "Google", "Chrome", "Application", "chrome.exe"))
    .find((file) => fs.existsSync(file));
  // Detached, so Chrome stays open when the AI tool that asked for it exits.
  if (exe) spawn(exe, main ? [`--profile-directory=${main}`] : [], { detached: true, stdio: "ignore" }).unref();
}
