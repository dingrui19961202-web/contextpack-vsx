"use strict";

const fs = require("fs");
const path = require("path");

const DEFAULT_IGNORE_DIRS = new Set([
  "node_modules", ".git", "dist", "build", ".next", ".nuxt", "out", "coverage",
  "__pycache__", ".venv", "venv", "target", "vendor", ".idea", ".vscode-test"
]);

const BINARY_EXTS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".bmp", ".svgz",
  ".pdf", ".zip", ".gz", ".tar", ".7z", ".rar", ".vsix", ".whl",
  ".exe", ".dll", ".so", ".dylib", ".bin", ".wasm", ".pyc", ".class",
  ".mp3", ".mp4", ".wav", ".mov", ".avi", ".ttf", ".woff", ".woff2", ".eot",
  ".sqlite", ".db", ".xlsx", ".xls", ".docx", ".pptx"
]);

const SECRET_PATTERNS = [
  /\b(sk-(?:proj-|ant-api\d*-)?[A-Za-z0-9_-]{20,})\b/g,
  /\b(gh[pousr]_[A-Za-z0-9]{24,})\b/g,
  /\b(AIza[0-9A-Za-z_-]{35})\b/g,
  /\b(AKIA[0-9A-Z]{16})\b/g,
  /\b(xox[baprs]-[0-9A-Za-z-]{16,})\b/g,
  /\b((?:postgres|postgresql|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s]+:[^@\s]+@[^\s"']+)\b/gi,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g
];

function estimateTokens(text) {
  const s = String(text || "");
  if (!s) return 0;
  // Standard BPE approximation: ~3.6 chars/token for mixed code + XML
  return Math.max(1, Math.ceil(s.length / 3.6));
}

function redactSecrets(text) {
  let redacted = 0;
  let out = String(text || "");
  for (const re of SECRET_PATTERNS) {
    re.lastIndex = 0;
    out = out.replace(re, () => {
      redacted++;
      return "[REDACTED_BY_CONTEXTPACK]";
    });
  }
  return { text: out, redactedCount: redacted };
}

function isBinaryBuffer(buf) {
  const len = Math.min(buf.length, 4096);
  for (let i = 0; i < len; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function parseGitignorePatterns(rootDir) {
  const gi = path.join(rootDir, ".gitignore");
  if (!fs.existsSync(gi)) return [];
  const raw = fs.readFileSync(gi, "utf8");
  return raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#") && !l.startsWith("!"))
    .map((l) => l.replace(/\/$/, ""));
}

function matchesSimpleIgnore(relPath, patterns) {
  const norm = relPath.replace(/\\/g, "/");
  const segs = norm.split("/");
  for (const p of patterns) {
    if (!p) continue;
    if (p.startsWith("*.")) {
      if (norm.endsWith(p.slice(1))) return true;
    } else if (segs.includes(p) || norm === p || norm.startsWith(p + "/")) {
      return true;
    }
  }
  return false;
}

function collectFiles(targetPaths, rootDir, options = {}) {
  const maxFileBytes = options.maxFileBytes || 256 * 1024;
  const maxFiles = options.maxFiles || 250;
  const ignorePatterns = rootDir ? parseGitignorePatterns(rootDir) : [];
  const out = [];
  const seen = new Set();

  function walk(p) {
    if (out.length >= maxFiles) return;
    let st;
    try {
      st = fs.statSync(p);
    } catch {
      return;
    }
    if (st.isDirectory()) {
      const base = path.basename(p);
      if (DEFAULT_IGNORE_DIRS.has(base)) return;
      const rel = rootDir ? path.relative(rootDir, p) : base;
      if (rel && matchesSimpleIgnore(rel, ignorePatterns)) return;
      let entries;
      try {
        entries = fs.readdirSync(p, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
      } catch {
        return;
      }
      for (const e of entries) {
        walk(path.join(p, e.name));
        if (out.length >= maxFiles) break;
      }
    } else if (st.isFile()) {
      const real = path.resolve(p);
      if (seen.has(real)) return;
      seen.add(real);
      const ext = path.extname(p).toLowerCase();
      if (BINARY_EXTS.has(ext)) return;
      if (st.size > maxFileBytes) return;
      const rel = rootDir ? path.relative(rootDir, p).replace(/\\/g, "/") : path.basename(p);
      if (matchesSimpleIgnore(rel, ignorePatterns)) return;
      // Never auto-include raw .env files unless explicitly passed as a single file
      if (path.basename(p).toLowerCase().startsWith(".env") && !path.basename(p).toLowerCase().includes("example")) {
        if (targetPaths.length > 1 || (targetPaths.length === 1 && fs.statSync(targetPaths[0]).isDirectory())) {
          return;
        }
      }
      let buf;
      try {
        buf = fs.readFileSync(p);
      } catch {
        return;
      }
      if (isBinaryBuffer(buf)) return;
      out.push({ absPath: p, relPath: rel, content: buf.toString("utf8") });
    }
  }

  for (const tp of targetPaths) walk(tp);
  return out;
}

function compressToSkeleton(content, relPath) {
  const ext = path.extname(relPath).toLowerCase();
  const codeExts = new Set([".js", ".jsx", ".ts", ".tsx", ".mjs", ".cjs", ".py", ".go", ".rs", ".java", ".cs", ".cpp", ".c", ".h"]);
  if (!codeExts.has(ext)) return content;

  const lines = content.split(/\r?\n/);
  const kept = [];
  let skipped = 0;

  const sigRe = ext === ".py"
    ? /^\s*(import |from |class |def |async def |@|if __name__)/
    : /^(import |export |function |async function |class |interface |type |enum |public |private |protected |func |struct |impl |trait |fn |module\.exports)/;

  for (const line of lines) {
    if (sigRe.test(line) || line.trim() === "" && kept.length > 0 && kept[kept.length - 1] !== "") {
      if (skipped > 0) {
        kept.push(`  // ... (${skipped} lines)`);
        skipped = 0;
      }
      kept.push(line);
    } else {
      skipped++;
    }
  }
  if (skipped > 0) {
    kept.push(`  // ... (${skipped} lines)`);
  }
  return kept.join("\n").trim();
}

function buildDirectoryTree(relPaths) {
  const root = {};
  for (const rp of relPaths) {
    const parts = rp.replace(/\\/g, "/").split("/");
    let cur = root;
    for (const part of parts) {
      cur[part] = cur[part] || {};
      cur = cur[part];
    }
  }
  const lines = [];
  function render(node, prefix = "") {
    const keys = Object.keys(node).sort();
    keys.forEach((k, idx) => {
      const last = idx === keys.length - 1;
      lines.push(`${prefix}${last ? "└── " : "├── "}${k}`);
      if (Object.keys(node[k]).length > 0) {
        render(node[k], prefix + (last ? "    " : "│   "));
      }
    });
  }
  render(root);
  return lines.join("\n");
}

function packFiles(files, options = {}) {
  const format = options.format || "xml"; // "xml" | "markdown"
  const skeleton = Boolean(options.skeleton);
  const redact = options.redact !== false;

  let totalRedacted = 0;
  let originalTokens = 0;
  const tree = buildDirectoryTree(files.map((f) => f.relPath));
  const chunks = [];

  if (format === "xml") {
    chunks.push("<codebase_context>");
    chunks.push(`<directory_tree>\n${tree}\n</directory_tree>`);
    chunks.push("<files>");
  } else {
    chunks.push("# Codebase Context\n\n## Directory Tree\n```text\n" + tree + "\n```\n\n## Files");
  }

  for (const f of files) {
    originalTokens += estimateTokens(f.content);
    let body = skeleton ? compressToSkeleton(f.content, f.relPath) : f.content;
    if (redact) {
      const r = redactSecrets(body);
      body = r.text;
      totalRedacted += r.redactedCount;
    }
    if (format === "xml") {
      chunks.push(`<file path="${f.relPath}">\n${body}\n</file>`);
    } else {
      const lang = path.extname(f.relPath).replace(/^\./, "") || "text";
      chunks.push(`### \`${f.relPath}\`\n\`\`\`${lang}\n${body}\n\`\`\``);
    }
  }

  if (format === "xml") {
    chunks.push("</files>");
    chunks.push("</codebase_context>");
  }

  const output = chunks.join("\n\n") + "\n";
  const packedTokens = estimateTokens(output);
  return {
    output,
    fileCount: files.length,
    originalTokens,
    packedTokens,
    totalRedacted,
    savedPct: originalTokens > 0 ? Math.max(0, Math.round((1 - packedTokens / originalTokens) * 100)) : 0
  };
}

module.exports = {
  estimateTokens,
  redactSecrets,
  collectFiles,
  compressToSkeleton,
  buildDirectoryTree,
  packFiles
};
