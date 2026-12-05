"use strict";

const cp = require("child_process");
const fs = require("fs");
const path = require("path");
const vscode = require("vscode");
const { collectFiles, packFiles, redactSecrets, estimateTokens } = require("./packer");
const { CHECKOUT_URL, isPro, activateLicense } = require("./license");

async function promptProUpgrade(context, featureName) {
  const choice = await vscode.window.showInformationMessage(
    `ContextPack Pro unlocks ${featureName} — Early-bird $9.99 lifetime (67% off $29.99, includes all 9 TableSnap Studio tools on 5 devices).`,
    "Unlock All 9 Tools ($9.99)",
    "Enter License Key"
  );
  if (choice === "Unlock All 9 Tools ($9.99)") {
    vscode.env.openExternal(vscode.Uri.parse(CHECKOUT_URL));
  } else if (choice === "Enter License Key") {
    await runActivateLicense(context);
  }
}

async function runActivateLicense(context) {
  const key = await vscode.window.showInputBox({
    title: "ContextPack — Activate Pro License Key",
    prompt: "Paste your TableSnap Studio license key",
    ignoreFocusOut: true
  });
  if (!key) return;
  const res = await activateLicense(context, key);
  if (res.active) {
    vscode.window.showInformationMessage("ContextPack Pro activated! Smart Skeleton Mode, Git Diff PR Packer & File Exports unlocked.");
  } else {
    vscode.window.showErrorMessage(`License activation failed: ${res.error}`);
  }
}

function getWorkspaceRoot() {
  const folders = vscode.workspace.workspaceFolders;
  return folders && folders.length > 0 ? folders[0].uri.fsPath : "";
}

function resolveTargetPaths(uri, uris) {
  if (Array.isArray(uris) && uris.length > 0) return uris.map((u) => u.fsPath);
  if (uri && uri.fsPath) return [uri.fsPath];
  const root = getWorkspaceRoot();
  return root ? [root] : [];
}

function activate(context) {
  const statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 94);
  statusBar.command = "contextpack.packActiveFile";
  statusBar.text = "$(package) ContextPack";
  statusBar.tooltip = "ContextPack — Pack files into secret-redacted AI prompts with exact token counts";
  statusBar.show();
  context.subscriptions.push(statusBar);

  function updateStatus(doc) {
    if (!doc || doc.uri.scheme !== "file") return;
    const tok = estimateTokens(doc.getText());
    statusBar.text = `$(package) ContextPack: ~${tok.toLocaleString()} tok`;
  }

  if (vscode.window.activeTextEditor) updateStatus(vscode.window.activeTextEditor.document);
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor((ed) => ed && updateStatus(ed.document)),
    vscode.workspace.onDidSaveTextDocument((doc) => updateStatus(doc))
  );

  context.subscriptions.push(
    vscode.commands.registerCommand("contextpack.packSelectionToClipboard", async (uri, uris) => {
      const targets = resolveTargetPaths(uri, uris);
      if (targets.length === 0) return vscode.window.showWarningMessage("Open a workspace or select files first.");
      const root = getWorkspaceRoot() || path.dirname(targets[0]);
      const files = collectFiles(targets, root, { maxFiles: 120 });
      if (files.length === 0) return vscode.window.showWarningMessage("No readable text/code files found in selection.");
      const fmtPick = await vscode.window.showQuickPick(
        [
          { label: "Claude / Cursor XML (<file path=\"...\">)", value: "xml" },
          { label: "Clean Markdown Code Blocks (```lang)", value: "markdown" }
        ],
        { placeHolder: `Pack ${files.length} file(s) with automatic secret redaction` }
      );
      if (!fmtPick) return;
      const res = packFiles(files, { format: fmtPick.value, skeleton: false, redact: true });
      await vscode.env.clipboard.writeText(res.output);
      const secNote = res.totalRedacted > 0 ? ` · ${res.totalRedacted} secret(s) auto-redacted` : "";
      if (!isPro(context) && res.packedTokens >= 2000) {
        vscode.window.showInformationMessage(
          `ContextPack copied ${res.fileCount} file(s) (~${res.packedTokens.toLocaleString()} tokens${secNote}) to clipboard.`,
          "Cut Tokens ~65% w/ Skeleton Mode ($9.99)"
        ).then((pick) => {
          if (pick) vscode.env.openExternal(vscode.Uri.parse(CHECKOUT_URL));
        });
      } else {
        vscode.window.showInformationMessage(`ContextPack copied ${res.fileCount} file(s) (~${res.packedTokens.toLocaleString()} tokens${secNote}) to clipboard.`);
      }
    }),

    vscode.commands.registerCommand("contextpack.packActiveFile", async () => {
      const ed = vscode.window.activeTextEditor;
      if (!ed) return vscode.window.showWarningMessage("Open a file first.");
      const root = getWorkspaceRoot();
      const rel = root ? path.relative(root, ed.document.fileName).replace(/\\/g, "/") : path.basename(ed.document.fileName);
      const res = packFiles([{ absPath: ed.document.fileName, relPath: rel, content: ed.document.getText() }], { format: "xml", redact: true });
      await vscode.env.clipboard.writeText(res.output);
      const secNote = res.totalRedacted > 0 ? ` (${res.totalRedacted} secret redacted)` : "";
      vscode.window.showInformationMessage(`Copied ${rel} (~${res.packedTokens.toLocaleString()} tokens${secNote}) to clipboard.`);
    }),

    vscode.commands.registerCommand("contextpack.packSkeletonMode", async (uri, uris) => {
      if (!isPro(context)) {
        return promptProUpgrade(context, "Smart Code Skeleton Mode (60–80% Token Compression)");
      }
      const targets = resolveTargetPaths(uri, uris);
      if (targets.length === 0) return vscode.window.showWarningMessage("Select a folder or open a workspace first.");
      const root = getWorkspaceRoot() || path.dirname(targets[0]);
      const files = collectFiles(targets, root, { maxFiles: 400 });
      const res = packFiles(files, { format: "xml", skeleton: true, redact: true });
      await vscode.env.clipboard.writeText(res.output);
      vscode.window.showInformationMessage(
        `ContextPack Skeleton copied ${res.fileCount} file(s): ~${res.packedTokens.toLocaleString()} tokens (saved ${res.savedPct}% vs ${res.originalTokens.toLocaleString()} raw tokens).`
      );
    }),

    vscode.commands.registerCommand("contextpack.packGitDiff", async () => {
      if (!isPro(context)) {
        return promptProUpgrade(context, "1-Click Git Diff + Changed Files AI PR Review Packer");
      }
      const root = getWorkspaceRoot();
      if (!root) return vscode.window.showWarningMessage("Open a Git workspace first.");
      try {
        const diff = cp.execSync("git diff HEAD", { cwd: root, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
        const status = cp.execSync("git status --short", { cwd: root, encoding: "utf8" });
        const red = redactSecrets(`<git_pr_context>\n<git_status>\n${status.trim()}\n</git_status>\n<git_diff>\n${diff.trim()}\n</git_diff>\n</git_pr_context>\n`);
        await vscode.env.clipboard.writeText(red.text);
        vscode.window.showInformationMessage(`Copied Git diff (~${estimateTokens(red.text).toLocaleString()} tokens, ${red.redactedCount} secret(s) redacted) for AI PR review.`);
      } catch (err) {
        vscode.window.showErrorMessage(`ContextPack Git diff failed: ${err.message}`);
      }
    }),

    vscode.commands.registerCommand("contextpack.exportBundleFile", async (uri, uris) => {
      if (!isPro(context)) {
        return promptProUpgrade(context, "Full Repo XML / Markdown Bundle File Export");
      }
      const targets = resolveTargetPaths(uri, uris);
      const root = getWorkspaceRoot() || path.dirname(targets[0]);
      const files = collectFiles(targets, root, { maxFiles: 500 });
      const res = packFiles(files, { format: "xml", skeleton: false, redact: true });
      const outPath = path.join(root, "contextpack-bundle.xml");
      fs.writeFileSync(outPath, res.output, "utf8");
      const doc = await vscode.workspace.openTextDocument(outPath);
      await vscode.window.showTextDocument(doc);
      vscode.window.showInformationMessage(`Exported ${res.fileCount} file(s) (~${res.packedTokens.toLocaleString()} tokens) to contextpack-bundle.xml.`);
    }),

    vscode.commands.registerCommand("contextpack.activateLicense", () => runActivateLicense(context))
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
