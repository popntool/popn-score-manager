// Sets the release number everywhere it is needed. Run from anywhere with Node.js:
//   node tools/set-version.mjs              next number for today in Japan (YYYYMMDD + 001, 002, …)
//   node tools/set-version.mjs 20270101001  this number
//   node tools/set-version.mjs --check      changes nothing; fails if something is out of step
//
// It rewrites every ?v= in js/ and index.html, the psm-app-version meta tag and version.json,
// and lists all startup modules in index.html so that browsers fetch them at the same time.
// Browsers treat a different ?v= as a different file, so all of them must match.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const ENTRIES = ["js/version-check.js", "js/app.js"]; // bootstrap.js loads these two itself.
const EXTERNAL = "js/eamusement-sync"; // Runs on the official site through users' bookmarklets.

const argument = process.argv[2];
const current = JSON.parse(read("version.json")).version;
const version = argument === "--check" ? current : argument || nextVersion(current);
if (!/^\d{11}$/.test(version)) throw new Error(`Release number must be YYYYMMDD + three digits: ${version}`);

function nextVersion(previous) {
  const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10).replaceAll("-", "");
  const count = previous.startsWith(today) ? Number(previous.slice(8)) + 1 : 1;
  return today + String(count).padStart(3, "0");
}

function scripts(directory) {
  return fs.readdirSync(path.join(root, directory), { withFileTypes: true }).flatMap((entry) => {
    const file = `${directory}/${entry.name}`;
    if (file === EXTERNAL) return [];
    return entry.isDirectory() ? scripts(file) : file.endsWith(".js") ? [file] : [];
  });
}

const withVersion = (text) => text.replace(/\?v=[\w.]+/g, `?v=${version}`);
const output = new Map(scripts("js").map((file) => [file, withVersion(read(file))]));

const startup = new Set();
(function follow(file) {
  if (startup.has(file)) return;
  if (!output.has(file)) throw new Error(`Imported file does not exist: ${file}`);
  startup.add(file);
  for (const [, target] of output.get(file).matchAll(/^(?:import|export|\}) ?[^;"]*?(?:from )?"(\.[^"?]+)[^"]*";/gm))
    follow(path.posix.join(path.posix.dirname(file), target));
  if (file === ENTRIES[0]) follow(ENTRIES[1]);
})(ENTRIES[0]);

const preload = [...startup].map((file) => `  <link rel="modulepreload" href="./${file}?v=${version}">\n`).join("");
output.set(
  "index.html",
  withVersion(read("index.html"))
    .replace(/(<meta name="psm-app-version" content=")\d+/, `$1${version}`)
    .replace(/(<!-- modulepreload:start .*-->\n)[^]*?( *<!-- modulepreload:end -->)/, (_, start, end) => start + preload + end),
);
output.set("version.json", `${JSON.stringify({ version }, null, 2)}\n`);

const changed = [...output].filter(([file, text]) => text !== read(file));
if (argument === "--check") {
  if (changed.length) {
    console.error(`Out of step with ${version}:\n${changed.map(([file]) => `  ${file}`).join("\n")}`);
    process.exitCode = 1;
  } else console.log(`Every file uses ${version}.`);
} else {
  for (const [file, text] of changed) fs.writeFileSync(path.join(root, file), text);
  console.log(`${current} -> ${version} (${changed.length} files, ${startup.size} startup modules)`);
}
