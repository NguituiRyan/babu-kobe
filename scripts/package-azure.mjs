// Builds Babu Kobe and packs a ready-to-run zip for Azure App Service (Linux,
// Node 22): dist/, public/, package.json, package-lock.json and the production
// node_modules. App Service then only runs `npm start`; nothing is built on
// the server (set SCM_DO_BUILD_DURING_DEPLOYMENT=false, see DEPLOY.md).
//
//   npm run package:azure        -> deploy/babukobe.zip
//
// Every dependency is plain JavaScript, so node_modules installed on Windows
// or macOS runs unchanged on Linux.

import { execFileSync, execSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "deploy");
const stage = path.join(out, "stage");
const zip = path.join(out, "babukobe.zip");
const win = process.platform === "win32";
const npm = (args, cwd) => execSync(`npm ${args.join(" ")}`, { cwd, stdio: "inherit" });

console.log("Building...");
npm(["run", "build"], root);

rmSync(out, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
for (const f of ["dist", "public", "package.json", "package-lock.json"]) cpSync(path.join(root, f), path.join(stage, f), { recursive: true });
rmSync(path.join(stage, "public", "app.js.map"), { force: true });

console.log("Installing production dependencies into the package...");
npm(["ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"], stage);

// No .env, data or secrets ever go in the zip: settings live in App Service.
for (const f of [".env", "data"]) if (existsSync(path.join(stage, f))) throw new Error(`refusing to pack ${f}`);

console.log("Zipping...");
// bsdtar (Windows 10+, macOS) writes zips; on Linux fall back to zip.
const tar = win ? path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
try {
  execFileSync(tar, ["-a", "-c", "-f", zip, "-C", stage, "."], { stdio: "inherit" });
} catch {
  execFileSync("zip", ["-qr", zip, "."], { cwd: stage, stdio: "inherit" });
}
rmSync(stage, { recursive: true, force: true });
console.log(`\nReady: ${path.relative(root, zip)} (${(statSync(zip).size / 1e6).toFixed(1)} MB)`);
console.log("Deploy: az webapp deploy -g <resource-group> -n <app-name> --src-path deploy/babukobe.zip --type zip");
