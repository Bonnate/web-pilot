// Licensed under the Apache License, Version 2.0.
// Headed proof: opens the real Chrome window, loads the pulse login page,
// takes a snapshot + screenshot, then closes. Run: node scripts/headed-proof.mjs [url]
import { BrowserController } from "../src/browser.mjs";

const url = process.argv[2] ?? "http://127.0.0.1:5320/login";
const controller = new BrowserController();
console.log(`opening headed window -> ${url}`);
const opened = await controller.open({ browser: "chrome", url });
console.log(`open: ${JSON.stringify(opened)}`);
const snapshot = await controller.snapshot(8000);
console.log(`snapshot bytes=${snapshot.bytes} truncated=${snapshot.truncated}`);
console.log(snapshot.snapshot.slice(0, 3000));
const shot = await controller.screenshot({ filename: "headed-proof.png" });
console.log(`screenshot: ${shot.path} (${shot.bytes} bytes) url=${shot.url}`);
await controller.close();
console.log("headed-proof OK (window closed)");
