const fs = require("fs");
const vm = require("vm");

const inputPath = process.argv[2];

if (!inputPath) {
  throw new Error("Provide a CSV file path.");
}

function loadWindowData(path) {
  const context = { window: {} };
  vm.createContext(context);
  vm.runInContext(fs.readFileSync(path, "utf8"), context);
  return context.window;
}

function canonicalName(name) {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "")
    .replace(/ai$/, "");
}

function slugify(name) {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function initials(name) {
  const value = name
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((word) => word[0])
    .join("")
    .slice(0, 3)
    .toUpperCase();

  return value || name.slice(0, 3).toUpperCase();
}

function colorFor(value) {
  const palette = ["#0ea5e9", "#16a34a", "#7c3aed", "#f97316", "#ec4899", "#2563eb", "#111827"];
  let hash = 0;

  for (const character of value) {
    hash = (hash * 31 + character.charCodeAt(0)) | 0;
  }

  return palette[Math.abs(hash) % palette.length];
}

function parseRows(path) {
  return fs
    .readFileSync(path, "utf8")
    .trim()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => {
      const cells = line.split(",");
      return {
        category: cells[1].trim(),
        name: cells[2].trim(),
        url: cells[3].trim(),
        pricing: cells[4].trim(),
        description: cells.slice(5).join(",").trim()
      };
    });
}

const incoming = new Map();

for (const row of parseRows(inputPath)) {
  const key = canonicalName(row.name);
  const item = incoming.get(key) || { ...row, categories: new Set(), tags: new Set() };
  item.categories.add(row.category);
  item.tags.add(row.category.replace(/^AI\s+/i, "").toLowerCase());
  incoming.set(key, item);
}

const catalogWindow = loadWindowData("ai-catalog.js");
const detailWindow = loadWindowData("ai-details.js");
const catalog = [...catalogWindow.aiTools];
const details = { ...detailWindow.aiToolDetails };
const toolByName = new Map(catalog.map((tool) => [canonicalName(tool.name), tool]));
const usedSlugs = new Set(catalog.map((tool) => tool.slug));
let added = 0;
let enriched = 0;

for (const item of incoming.values()) {
  const categories = [...item.categories].sort();
  const tags = [...item.tags].sort();
  let tool = toolByName.get(canonicalName(item.name));

  if (tool) {
    tool.categories = [...new Set([...(tool.categories || []), ...categories])].sort();
    tool.tags = [...new Set([...(tool.tags || []), ...tags])].sort();
    tool.pricing = tool.pricing || item.pricing;
    tool.platforms = [...new Set([...(tool.platforms || []), "Web"])];

    if (!details[tool.slug]) {
      details[tool.slug] = {
        note: item.description,
        best: categories.join(", "),
        tip: "Start with a small task before using it in a larger workflow."
      };
    }

    enriched++;
    continue;
  }

  let slug = slugify(item.name);
  let suffix = 2;

  while (usedSlugs.has(slug)) {
    slug = `${slugify(item.name)}-${suffix++}`;
  }

  tool = {
    slug,
    name: item.name,
    short: initials(item.name),
    type: categories[0],
    color: colorFor(categories[0]),
    url: item.url,
    categories,
    pricing: item.pricing,
    platforms: ["Web"],
    tags
  };

  catalog.push(tool);
  toolByName.set(canonicalName(item.name), tool);
  usedSlugs.add(slug);
  details[slug] = {
    note: item.description,
    best: categories.join(", "),
    tip: "Start with a small task before using it in a larger workflow."
  };
  added++;
}

fs.writeFileSync(
  "ai-catalog.js",
  `window.aiTools=${JSON.stringify(catalog)};\nconst visibleAiNames=new Set();\nwindow.aiTools=window.aiTools.filter((tool)=>{const key=tool.name.toLowerCase().replace(/[^a-z0-9]+/g,'');if(visibleAiNames.has(key))return false;visibleAiNames.add(key);return true;});\n`
);
fs.writeFileSync("ai-details.js", `window.aiToolDetails=${JSON.stringify(details)};\n`);

console.log(`Processed ${incoming.size} unique rows: ${added} added, ${enriched} enriched.`);
