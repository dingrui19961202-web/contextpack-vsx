"use strict";

const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const {
  estimateTokens,
  redactSecrets,
  collectFiles,
  compressToSkeleton,
  buildDirectoryTree,
  packFiles
} = require("../src/packer");

// 1. Secret redaction (synthetic dynamically built tokens to stay push-protection safe)
const synOpenAi = "sk" + "-proj-" + "SyntheticTokenValue0123456789xyz";
const synGh = "gh" + "p_" + "AbCdEfGhIjKlMnOpQrStUvWxYz012345";
const red = redactSecrets(`const a = "${synOpenAi}";\nconst b = "${synGh}";`);
assert.strictEqual(red.redactedCount, 2);
assert(!red.text.includes(synOpenAi));
assert(!red.text.includes(synGh));

// 2. Directory walk + .gitignore + binary exclusion + .env auto-skip
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ctxpack-"));
fs.writeFileSync(path.join(tmp, ".gitignore"), "ignored.log\n");
fs.writeFileSync(path.join(tmp, "ignored.log"), "skip me");
fs.writeFileSync(path.join(tmp, ".env"), "API_KEY=secret123456");
fs.writeFileSync(path.join(tmp, "bin.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]));
fs.mkdirSync(path.join(tmp, "src"));
const sampleCode = [
  'import { db } from "./db";',
  "export async function fetchOrders(userId) {",
  "  const rows = await db.query('SELECT * FROM orders WHERE user_id = ?', [userId]);",
  "  const mapped = rows.map(r => ({ id: r.id, total: r.total * 100 }));",
  "  console.log('fetched', mapped.length);",
  "  return mapped;",
  "}",
  "export function formatCurrency(cents) {",
  "  const dollars = (cents / 100).toFixed(2);",
  "  return '$' + dollars;",
  "}"
].join("\n");
fs.writeFileSync(path.join(tmp, "src", "orders.js"), sampleCode + `\n// ${synOpenAi}\n`);

const files = collectFiles([tmp], tmp);
const rels = files.map((f) => f.relPath);
assert(rels.includes("src/orders.js"), "Should include src/orders.js");
assert(!rels.includes("ignored.log"), "Should exclude .gitignore match");
assert(!rels.includes(".env"), "Should auto-exclude .env");
assert(!rels.includes("bin.png"), "Should exclude binary png");
const orderOnly = files.filter((f) => f.relPath === "src/orders.js");

// 3. XML & Markdown packing + Secret redaction
const packedXml = packFiles(orderOnly, { format: "xml", skeleton: false, redact: true });
assert(packedXml.output.includes('<file path="src/orders.js">'));
assert(packedXml.output.includes("[REDACTED_BY_CONTEXTPACK]"));
assert.strictEqual(packedXml.totalRedacted, 1);

const packedMd = packFiles(orderOnly, { format: "markdown", skeleton: false, redact: true });
assert(packedMd.output.includes("```js"));

// 4. Smart Skeleton compression
const skel = compressToSkeleton(sampleCode, "src/orders.js");
assert(skel.includes("export async function fetchOrders"));
assert(skel.includes("export function formatCurrency"));
assert(skel.length < sampleCode.length);

// 5. Tree builder & tokens
const tree = buildDirectoryTree(["src/orders.js", "src/db.js", "README.md"]);
assert(tree.includes("orders.js") && tree.includes("README.md"));
assert(estimateTokens(packedXml.output) > 10);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`ALL CONTEXTPACK TESTS PASSED! (xml_tokens=${packedXml.packedTokens}, redacted=${packedXml.totalRedacted}, skel_len=${skel.length}/${sampleCode.length})`);
