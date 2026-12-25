import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);

async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(new URL(path, root), "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
}

const [baseRights, overrides, discovered, updateLog] = await Promise.all([
  readJson("data/base-rights.json", []),
  readJson("data/overrides.json", { issues: {} }),
  readJson("data/discovered.json", []),
  readJson("data/update-log.json", {}),
]);

if (!Array.isArray(baseRights) || !Array.isArray(discovered)) {
  throw new Error("Base and discovered rights data must be arrays.");
}

const issues = overrides.issues ?? {};
const rightsById = new Map();

for (const issue of baseRights) {
  if (!issue.id) throw new Error("A base rights record is missing its id.");
  const merged = { ...issue, ...(issues[issue.id] ?? {}) };
  delete merged.sources;
  delete merged.source;
  rightsById.set(issue.id, merged);
}

for (const issue of discovered) {
  if (!issue.id) throw new Error("A discovered rights record is missing its id.");
  if (!rightsById.has(issue.id)) {
    const clean = { ...issue };
    delete clean.sources;
    delete clean.source;
    rightsById.set(issue.id, clean);
  } else {
    const merged = { ...rightsById.get(issue.id), ...(issues[issue.id] ?? {}) };
    delete merged.sources;
    delete merged.source;
    rightsById.set(issue.id, merged);
  }
}

const rights = [...rightsById.values()].sort((a, b) =>
  String(a.tradingStart ?? "9999-99-99").localeCompare(String(b.tradingStart ?? "9999-99-99")),
);

const output = {
  rights,
  updated_at: overrides.lastChecked ?? updateLog.lastRun ?? null,
  update_status: updateLog.status ?? "initial",
};

await writeFile(
  fileURLToPath(new URL("data/rights.json", root)),
  `${JSON.stringify(output, null, 2)}\n`,
);

console.log(`Built ${rights.length} rights records (${output.update_status}).`);
