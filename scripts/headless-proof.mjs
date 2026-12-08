// Licensed under the Apache License, Version 2.0.
// Headless fallback proof (server environments): opens headless Chromium,
// snapshots + screenshots the pulse login page, verifies no visible window needed.
// Run: node scripts/headless-proof.mjs [url]
import { BrowserController } from "../src/browser.mjs";

const url = process.argv[2] ?? "http://127.0.0.1:5320/login";
const controller = new BrowserController();
console.log(`opening HEADLESS chromium -> ${url}`);
const opened = await controller.open({ browser: "chromium", headless: true, url });
console.log(`open: ${JSON.stringify(opened)}`);
if (!opened.headless) throw new Error("not headless");
const snapshot = await controller.snapshot(4000);
console.log(`snapshot bytes=${snapshot.bytes} url=${snapshot.url}`);
console.log(snapshot.snapshot.slice(0, 1500));
const shot = await controller.screenshot({ filename: "headless-proof.png" });
console.log(`screenshot: ${shot.path} (${shot.bytes} bytes)`);
await controller.close();
console.log("headless-proof OK (server-safe, no window)");
