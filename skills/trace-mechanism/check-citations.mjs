#!/usr/bin/env node
//
// check-citations.mjs -- re-opens every citation in a trace report and checks it.
//
// Usage:  node check-citations.mjs <report.md> --root <project root> [--scaffold]
//
// What exit 0 means: every cited file exists, every cited range is inside it, every
// citation is covered by an index row, and every index fragment is in its lines. It does
// NOT mean the sentences are right: a cited line can exist and still not say what the
// sentence claims. Reading each citation against its sentence stays the writer's job.
//
// Citations are inline code spans:
//   `path:12`  `path:12-18`  `path:12:5` (column ignored)
//   ranges may use - – — ~ － − ～ 〜
//   `<commit>:path:12-18`, `HEAD:path:12`, `<commit>~1:path:3`   read with `git show`,
//   relative to the project root even when that is a subdirectory of the repository
// A span counts as a citation when its path contains "/", or its extension is a known
// source or config extension, or it names a file that exists at the root (Dockerfile).
// A span with neither, such as `api.example.com:443`, is not a citation; it is listed as
// a warning ("names no file") so that a mistyped root-level name is still seen.
//
// The citation index is the table under a heading whose title starts (after optional
// numbering or "附錄 X" / "Appendix X") with 引用索引 or "Citation index", up to the next
// heading. First cell: exactly one citation. Second cell: fragments copied verbatim from
// those lines, as separate code spans (`a` … `b`) or one span split by " … ". Matching
// ignores whitespace. Citations anywhere else in the index section, such as a note
// column, are checked like citations in the text. An inline citation is covered by a row
// with exactly its text, or by a row for the same file and version whose range contains
// it AND one of whose fragments lies inside the inline citation's own lines.
//
// Errors (exit 1):
//   - cited file does not exist, or the range is outside it
//   - a citation of a secret file (see SECRET below); it is never opened
//   - an inline citation that no index row covers
//   - an index fragment that is not found in the row's lines
//   - an index row whose first cell holds more than one citation
// Warnings (exit code unaffected), each to be read by a person:
//   - index rows that cover no citation in the text
//   - lines of paragraphs, table rows and list items with no citation and no 推論 / 未確認
//     label (a URL counts as a source only outside code spans); checked line by line
//   - hedge words on a line with no 推論 / 未確認 label, cited or not
//   - codes the report defines (S2, 分支 C, 步驟 7) used with no bracket tying them to
//     other text; whether that text is really a name is not checked
//   - plain citations that may not read the version described: the file has
//     uncommitted changes, or the report also cites other commits (change mode)
//   - home-directory paths (/Users/<name>/, /home/<name>/, C:\Users\<name>\) anywhere in
//     the report, including headers and code blocks
//   - spans that look like a citation but name no file
//   - headings that mention 引用索引 but are not read as the index
// Sections about the report itself are not checked for sources (hedge words and bare
// codes still are): headings whose whole title, after optional numbering or "附錄 X", is
// 標頭, 範圍與圖例, 範圍, 圖例, 負向證據, 名詞對照, 名詞, Header, Scope and legends, Scope,
// Legend, Legends, Negative evidence or Glossary.
//
// --scaffold prints a draft index row for every inline citation no row covers, with the
// first non-blank cited line (up to 120 characters) as the fragment. Replace it with the
// part of the lines that supports the claim. Nothing is written to the report.
//
// Secret files are also refused when reached through a symlink, and --scaffold never
// prints a line that looks like it holds a secret value.
//
// Read-only: it reads files and runs git with optional locks off (`git show`,
// `git status --no-optional-locks`), so the analysed repository's index is not rewritten.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

function usage(msg) {
  if (msg) console.error(`check-citations: ${msg}`);
  console.error("usage: node check-citations.mjs <report.md> --root <project root> [--scaffold]");
  process.exit(2);
}

const argv = process.argv.slice(2);
const reportPath = argv[0];
const rootIdx = argv.indexOf("--root");
if (!reportPath || reportPath.startsWith("-") || rootIdx < 0 || !argv[rootIdx + 1]) usage();
const root = path.resolve(argv[rootIdx + 1]);
const scaffold = argv.includes("--scaffold");
if (!fs.existsSync(reportPath)) usage(`no such file: ${reportPath}`);

// git never takes optional locks or refreshes the index on our behalf.
const GIT_ENV = { ...process.env, GIT_OPTIONAL_LOCKS: "0" };
function git(args) {
  return execFileSync("git", ["--no-optional-locks", "-C", root, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    maxBuffer: 64 * 1024 * 1024,
    env: GIT_ENV,
  });
}

const LABELS = /\*\*(推論|未確認|Inferred|Unverified)\*\*/;
const HEDGES =
  /應該|可能|大概|通常|似乎|也許|一般來說|理論上|預期會|\b(probably|likely|usually|typically|presumably|should|might|may)\b/i;
const HEADING_PREFIX = String.raw`^#{1,6}\s+(?:(?:[\d.]+|[一二三四五六七八九十]+)[\s.．、]*)?(?:(?:附錄|appendix)\s*[A-Z\d一二三四五六七八九十]*[\s.:：、—–\-（(]*)?`;
const INDEX_HEADING = new RegExp(HEADING_PREFIX + "(引用索引|citation index)", "i");
const UNSOURCED_HEADING = new RegExp(
  HEADING_PREFIX +
    "(標頭|範圍與圖例|範圍|圖例|負向證據|名詞對照|名詞|header|scope and legends|scope|legends?|negative evidence|glossary)\\s*[)）:：.。]?\\s*$",
  "i"
);

// Secret files are never opened. Example and template files are not secrets, and are
// what a report should cite for configuration; public keys are not secrets either.
const SECRET = new RegExp(
  String.raw`(^|/)(` +
    [
      String.raw`\.env[^/]*`,
      String.raw`[^/]*\.env`,
      String.raw`\.envs?/.+`,
      String.raw`\.envrc`,
      String.raw`\.dev\.vars`,
      String.raw`[^/]*\.tfvars`,
      String.raw`[^/]*\.(pem|key|p12|pfx|jks|keystore|ppk|asc|gpg|kdbx)`,
      String.raw`id_(rsa|dsa|ecdsa|ed25519)[^/]*`,
      String.raw`\.git-credentials`,
      String.raw`\.npmrc`,
      String.raw`\.yarnrc(\.yml)?`,
      String.raw`\.netrc`,
      String.raw`\.pypirc`,
      String.raw`\.pgpass`,
      String.raw`\.htpasswd`,
      String.raw`\.?credentials[^/]*`,
      String.raw`secrets?(\.[^/]*)?`,
      String.raw`service-account[^/]*\.json`,
      String.raw`\.aws/[^/]+`,
      String.raw`\.ssh/[^/]+`,
      String.raw`\.docker/config\.json`,
      String.raw`\.kube/config`,
      String.raw`\.config/gh/hosts\.ya?ml`,
    ].join("|") +
    `)$`,
  "i"
);
const NOT_SECRET = /\.(example|sample|template|dist|pub)$/i;
const isSecret = (f) => {
  const p = f.replace(/\\/g, "/");
  return SECRET.test(p) && !NOT_SECRET.test(p);
};
// A line that looks like it holds a secret value is never printed by --scaffold, whatever
// file it comes from: the name list above cannot know every secret file.
// It looks for a literal value (a quoted string, or a long run that mixes letters and
// digits), not an expression such as `getToken(...)` or `process.env.X`.
const SECRET_LINE = new RegExp(
  [
    String.raw`-----BEGIN [A-Z ]*PRIVATE KEY`,
    String.raw`\b[\w-]*(password|passwd|secret|token|api[_-]?key|auth)[\w-]*["']?\s*[:=]\s*["'][^"'\s]{6,}["']`,
    String.raw`\b[\w-]*(password|passwd|secret|token|api[_-]?key|auth)[\w-]*\s*=\s*(?=[^\s"'.()]*\d)(?=[^\s"'.()]*[A-Za-z])[^\s"'.();,]{12,}\s*$`,
    String.raw`\b(sk-[A-Za-z0-9-]{12,}|ghp_[A-Za-z0-9]{20,}|xox[bp]-[A-Za-z0-9-]{10,}|AKIA[0-9A-Z]{16})`,
  ].join("|"),
  "i"
);
const HOME_ABS = /(\/Users\/|\/home\/)[^/\s`'"]+\/|[A-Za-z]:\\Users\\[^\\\s`'"]+\\/;

// Fenced code blocks (CommonMark: opening fence indented 0-3 spaces; the closing fence
// uses the same character, is at least as long, and carries nothing after it) are
// blanked so their contents are not read as claims.
const rawLines = fs.readFileSync(reportPath, "utf8").split(/\r?\n/);
const lines = [];
let fence = null;
let fenceLine = 0;
for (const l of rawLines) {
  if (fence) {
    const close = l.match(/^ {0,3}(`{3,}|~{3,})\s*$/);
    if (close && close[1][0] === fence[0] && close[1].length >= fence.length) fence = null;
    lines.push("");
    continue;
  }
  const open = l.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
  if (open && !(open[1][0] === "`" && open[2].includes("`"))) {
    fence = open[1];
    fenceLine = lines.length + 1;
    lines.push("");
    continue;
  }
  lines.push(l);
}
const fenceErrors = [];
if (fence) fenceErrors.push(`line ${fenceLine}: a code fence (${fence}) is never closed; everything after it was not checked`);
// A code span may run across a line break (Markdown allows it). Lines whose backticks do
// not pair up are joined with the following lines of the same paragraph, so a citation
// split over two lines is still seen.
const unpaired = (s) => s.replace(/(`+)[\s\S]*?[^`]\1(?!`)/g, " ").includes("`");
for (let i = 0; i < lines.length; i++) {
  if (!unpaired(lines[i])) continue;
  let j = i + 1;
  let joined = lines[i];
  while (j < lines.length && lines[j].trim() && !/^#{1,6}\s/.test(lines[j]) && unpaired(joined)) {
    joined += " " + lines[j];
    lines[j] = "";
    j++;
  }
  lines[i] = joined;
}

// Inline code spans of any backtick length.
function codeSpans(s) {
  const out = [];
  const re = /(`+)([\s\S]*?[^`])\1(?!`)/g;
  let m;
  while ((m = re.exec(s))) out.push(m[2].trim());
  return out;
}
const stripSpans = (s) => s.replace(/(`+)[\s\S]*?[^`]\1(?!`)/g, " ");

// `[rev:]path:start[-end][:col]`
const CITE =
  /^(?:((?:[0-9a-f]{7,40}|HEAD|[A-Za-z][\w./-]*?)(?:[~^]\d*)*):)?((?:~\/|\/)?[^\s:`]*[^\s:`/]):(\d+)(?:\s*[-–—~－−～〜]\s*(\d+))?(?::\d+)?$/;
const revOk = new Map();
function revResolves(rev) {
  if (!revOk.has(rev)) {
    try {
      git(["rev-parse", "--verify", "--quiet", `${rev}^{commit}`]);
      revOk.set(rev, true);
    } catch {
      revOk.set(rev, false);
    }
  }
  return revOk.get(rev);
}
const exists = (file) => {
  const p = file.startsWith("~/") ? path.join(os.homedir(), file.slice(2)) : path.isAbsolute(file) ? file : path.join(root, file);
  return fs.statSync(p, { throwIfNoEntry: false })?.isFile() ?? false;
};
// Extensions that make a span a citation even when the file is missing, so a mistyped
// `nope.js:1` is an error rather than something that is silently not a citation.
const CODE_EXT =
  /\.(?:[cm]?[jt]sx?|go|py|pyi|rb|java|kts?|cs|fs|vb|rs|php|swift|scala|ex|exs|erl|hs|ml|dart|zig|lua|pl|r|c|h|cc|cpp|hpp|m|mm|sql|json|jsonc|ya?ml|toml|ini|cfg|conf|properties|plist|md|mdx|rst|txt|csv|css|scss|sass|less|html?|vue|svelte|astro|sh|bash|zsh|fish|ps1|psm1|bat|cmd|proto|graphql|gql|prisma|tf|tfvars|hcl|nix|bzl|cmake|mk|gradle|xml|lock|mod|sum|svg|ipynb|dockerfile)$/i;
const hostLike = [];
const unknownRevs = new Set();
function parseCite(span) {
  if (span.includes("://")) return null; // a URL, not a path
  const m = span.match(CITE);
  if (!m) return null;
  const [, rev, file] = m;
  const fileLike = CODE_EXT.test(file);
  if (rev) {
    // A named revision (main, v1.2.0, origin/main) must exist; a hash or HEAD is taken as
    // written and fails later as "file not found at …" if it does not.
    const named = !/^(?:[0-9a-f]{7,40}|HEAD)(?:[~^]\d*)*$/.test(rev);
    if (named && !revResolves(rev)) {
      if (fileLike || file.includes("/")) unknownRevs.add(`${span}: unknown revision ${rev}`);
      else hostLike.push(span);
      return null;
    }
  } else if (!fileLike && !exists(file)) {
    // Not a citation: a host:port, an image name such as bitnami/postgresql:16, a
    // "word:3", or a mistyped path. Anything that looks like a file name is listed.
    if (/[./]/.test(file) || /^[A-Z][A-Za-z]+$/.test(file)) hostLike.push(span);
    return null;
  }
  const start = Number(m[3]);
  const end = m[4] ? Number(m[4]) : start;
  return { rev: rev || null, file, start, end, key: span };
}

const fileCache = new Map();
function readSource(c) {
  if (isSecret(c.file)) return null;
  if (!c.rev) {
    try {
      const p = c.file.startsWith("~/") ? path.join(os.homedir(), c.file.slice(2)) : path.isAbsolute(c.file) ? c.file : path.join(root, c.file);
      if (isSecret(fs.realpathSync(p))) return null; // a symlink to a secret file
    } catch {
      /* missing: reported below */
    }
  }
  const id = `${c.rev || ""}:${c.file}`;
  if (fileCache.has(id)) return fileCache.get(id);
  let text = null;
  try {
    if (c.rev) {
      // "./" makes the path relative to the project root, not the repository's top.
      text = git(["show", `${c.rev}:./${c.file}`]);
    } else {
      const p = c.file.startsWith("~/")
        ? path.join(os.homedir(), c.file.slice(2))
        : path.isAbsolute(c.file)
          ? c.file
          : path.join(root, c.file);
      text = fs.readFileSync(p, "utf8");
    }
  } catch {
    text = null;
  }
  const v = text === null ? null : text.split(/\r?\n/);
  fileCache.set(id, v);
  return v;
}

let headHash = "<hash>";
try {
  headHash = git(["rev-parse", "--short", "HEAD"]).trim();
} catch {
  /* not a git repository */
}
// Files that differ from HEAD in the working tree, as paths relative to the project root.
let dirty = new Set();
try {
  const prefix = git(["rev-parse", "--show-prefix"]).trim();
  const entries = git(["status", "--porcelain", "-z", "--untracked-files=all"]).split("\0");
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e.length < 4) continue;
    const file = e.slice(3);
    if (/^[RC]/.test(e)) i++; // a rename or copy is followed by its original path
    if (file.startsWith(prefix)) dirty.add(file.slice(prefix.length));
  }
} catch {
  /* not a git repository: nothing to compare */
}

const norm = (s) => s.replace(/\s+/g, ""); // matching ignores whitespace entirely
const cells = (row) =>
  row.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));
const isTableRow = (l) => /^\s*\|.*\|\s*$/.test(l);
const isSeparator = (l) => /^\s*\|[\s:|-]+\|\s*$/.test(l);
const isHeading = (l) => /^#{1,6}\s/.test(l);

const errors = [...fenceErrors];
const warnings = {
  uncitedIndex: [], unlabelled: [], hedges: [], bareCodes: [], version: [], homePaths: [],
  hostLike: [], headings: [],
};
const index = new Map(); // key -> { cite, fragments, line }
const inline = new Map(); // key -> { cite, lines: [] }
const addInline = (c, n) => {
  if (!inline.has(c.key)) inline.set(c.key, { cite: c, lines: [] });
  inline.get(c.key).lines.push(n);
};

// Pass 1: find the citation index and every inline citation.
let inIndex = false;
let tableRowNo = 0;
lines.forEach((l, i) => {
  const n = i + 1;
  if (isHeading(l)) {
    inIndex = INDEX_HEADING.test(l);
    if (!inIndex && /引用索引|citation index/i.test(l))
      warnings.headings.push(`line ${n}: mentions the citation index but is not read as it; title the index section 「引用索引」 (optionally after numbering or 「附錄 X」)`);
  }
  if (isTableRow(l)) tableRowNo = isSeparator(l) ? tableRowNo : tableRowNo + 1;
  else tableRowNo = 0;

  if (inIndex && isTableRow(l) && !isSeparator(l) && tableRowNo > 1) {
    const c = cells(l);
    const firstCites = codeSpans(c[0] || "").map(parseCite).filter(Boolean);
    if (firstCites.length > 1) {
      errors.push(`line ${n}: an index row's first cell holds ${firstCites.length} citations; give each its own row`);
      firstCites.forEach((fc) => addInline(fc, n));
    } else if (firstCites.length === 1) {
      const cite = firstCites[0];
      const fragCell = (c[1] || "").trim();
      const spans = codeSpans(fragCell);
      const fragments = (spans.length > 1 ? spans : (spans[0] ?? fragCell).split(" … "))
        .map(norm)
        .filter(Boolean);
      if (index.has(cite.key)) errors.push(`line ${n}: ${cite.key} is listed twice in the citation index`);
      index.set(cite.key, { cite, fragments, line: n });
    }
    // Citations in the other columns (a note) are claims like any other.
    for (const cell of c.slice(2)) for (const s of codeSpans(cell)) {
      const cc = parseCite(s);
      if (cc) addInline(cc, n);
    }
    return;
  }
  for (const s of codeSpans(l)) {
    const c = parseCite(s);
    if (c) addInline(c, n);
  }
});

// Pass 2: check every citation against the source.
function realOf(c) {
  if (c.rev) return null;
  const p = c.file.startsWith("~/") ? path.join(os.homedir(), c.file.slice(2)) : path.isAbsolute(c.file) ? c.file : path.join(root, c.file);
  try {
    return fs.realpathSync(p);
  } catch {
    return null;
  }
}
function body(c, where, report = true) {
  const real = realOf(c);
  if (isSecret(c.file) || (real && isSecret(real))) {
    if (report) errors.push(`${where}: ${c.key}: cites a secret file; it was not opened. Never cite secret files`);
    return null;
  }
  const src = readSource(c);
  if (!src) {
    if (report) errors.push(`${where}: ${c.key}: file not found${c.rev ? ` at ${c.rev}` : ""}`);
    return null;
  }
  // A trailing newline yields one empty last element; do not count it as a line.
  const count = src.length && src[src.length - 1] === "" ? src.length - 1 : src.length;
  if (c.start < 1 || c.end < c.start || c.end > count) {
    if (report) errors.push(`${where}: ${c.key}: lines out of range (file has ${count} lines)`);
    return null;
  }
  return src.slice(c.start - 1, c.end).join("\n");
}

// A row covers an inline citation when it has exactly its text, or when it is for the
// same file and version, its range contains the citation, and one of its fragments
// lies inside the citation's own lines.
function coveringRow(c) {
  if (index.has(c.key)) return index.get(c.key);
  const own = body(c, "", false);
  if (own === null) return null;
  const hay = norm(own);
  for (const row of index.values()) {
    const r = row.cite;
    if (r.file === c.file && r.rev === c.rev && r.start <= c.start && c.end <= r.end &&
        row.fragments.some((f) => hay.includes(f))) return row;
  }
  return null;
}

const usedRows = new Set();
for (const [key, { cite, lines: at }] of inline) {
  const where = `line ${at[0]}`;
  if (body(cite, where) === null) continue;
  const row = coveringRow(cite);
  if (row) usedRows.add(row.cite.key);
  else errors.push(`${where}: ${key}: no index row covers it (a wider row needs a fragment inside these lines)`);
  if (!cite.rev && dirty.has(cite.file))
    warnings.version.push(`${where}: ${key}: this file has uncommitted changes; cite ${headHash}:${cite.file} for the committed version, or say the working tree is meant`);
  if (cite.rev && /^HEAD/i.test(cite.rev))
    warnings.version.push(`${where}: ${key}: HEAD moves; cite the hash (${headHash}) so the report can be re-checked later`);
}
for (const [key, { cite, fragments, line }] of index) {
  const text = body(cite, `index line ${line}`);
  if (text !== null) {
    if (!fragments.length) errors.push(`index line ${line}: ${key} has no fragment`);
    const hay = norm(text);
    for (const f of fragments) {
      if (!hay.includes(f)) errors.push(`index line ${line}: ${key}: fragment not found in those lines: ${f.slice(0, 90)}`);
      // A fragment as short as ";" proves nothing about which line it came from, unless it
      // is a whole cited line.
      else if ([...f].length < 6 && !text.split(/\r?\n/).some((ln) => norm(ln) === f))
        errors.push(`index line ${line}: ${key}: fragment "${f}" is too short to identify the line; copy at least 6 characters`);
    }
  }
  if (!usedRows.has(key)) warnings.uncitedIndex.push(`index line ${line}: ${key}`);
}
// A report that cites other commits is comparing versions; its plain paths are read from
// the working tree, which may not be the version the text describes.
const otherRev = [...inline.values()].some(({ cite }) => cite.rev && !/^HEAD$/i.test(cite.rev));
if (otherRev)
  for (const [key, { cite, lines: at }] of inline)
    if (!cite.rev)
      warnings.version.push(`line ${at[0]}: ${key}: this report cites other commits; a plain path is read from the working tree. Cite the head side as <head-hash>:${cite.file}`);
for (const u of unknownRevs) errors.push(u);
for (const h of new Set(hostLike)) warnings.hostLike.push(`${h}: names no file at the root; fine if it is a host:port, otherwise fix the path`);
rawLines.forEach((l, i) => {
  if (HOME_ABS.test(l)) warnings.homePaths.push(`line ${i + 1}: ${l.trim().slice(0, 100)}`);
});

// Bare codes. A code is defined where it first appears at the start of a heading
// ("### 分支 F：…", "#### 步驟 7 …", "#### S13 …") or of a table row's first cell
// ("| S13 |", "| S13 瀏覽器快取 |"). Every other use must be tied to other text by a
// bracket: 「名稱（S2）」 or 「S2（名稱）」. A bracket holding only another code does not count.
const PREFIX = /^(?:分支|步驟|branch|step)\s*/i;
const CODE_RE =
  /(?<![\w./#-])(?:(?:分支|步驟|branch|step)\s*)?[A-Z]{1,2}\d{1,3}(?:\.\d+)?(?![\w.])|(?:分支|branch)\s*[A-Z](?![\w])|(?:步驟|step)\s*\d+(?:\.\d+)?(?![\d.])/gi;
const ONLY_CODE = /^[（(]\s*(?:(?:分支|步驟|branch|step)\s*)?[A-Z]{0,2}\d{0,3}(?:\.\d+)?\s*[)）]/i;
const codeKey = (s) => {
  const step = s.match(/^(?:步驟|step)\s*(\d+(?:\.\d+)?)$/i);
  return step ? `STEP ${step[1]}` : s.replace(PREFIX, "").toUpperCase();
};
const definedAt = new Map(); // code -> line number of its definition
lines.forEach((l, i) => {
  const n = i + 1;
  const def = (code) => {
    if (!definedAt.has(code)) definedAt.set(code, n);
  };
  const h = l.match(
    /^#{1,6}\s+(?:[\d.]+\s*)?((?:(?:分支|branch)\s*)?[A-Z]{1,2}\d{0,3}(?:\.\d+)?|(?:步驟|step)\s*\d+(?:\.\d+)?)(?=[\s:：、.)）]|$)/i
  );
  if (h) def(codeKey(h[1]));
  if (isTableRow(l) && !isSeparator(l)) {
    const first = (cells(l)[0] || "").match(
      /^((?:(?:分支|branch)\s*)?[A-Z]{1,2}\d{0,3}(?:\.\d+)?|(?:步驟|step)\s*\d+(?:\.\d+)?)(?=\s|$)/i
    );
    if (first) def(codeKey(first[1]));
  }
});
function bareCodes(l, prose, n) {
  const text = prose.replace(/https?:\/\/\S+/g, " ").replace(/\]\([^)]*\)/g, "]");
  const hits = [];
  for (const m of text.matchAll(CODE_RE)) {
    const raw = m[0].trim();
    // Codes are upper case; lower-case look-alikes in prose ("a1") are not codes.
    if (!/[A-Z]/.test(raw) && !/步驟|step/i.test(raw)) continue;
    const key = codeKey(raw);
    if (!definedAt.has(key) || definedAt.get(key) === n) continue;
    const before = text.slice(0, m.index).trimEnd();
    const after = text.slice(m.index + m[0].length).trimStart();
    // Inside a bracket that is still open and follows other text: 「名稱（步驟 7、分支 B）」.
    const open = Math.max(before.lastIndexOf("（"), before.lastIndexOf("("));
    const close = Math.max(before.lastIndexOf("）"), before.lastIndexOf(")"));
    const inBrackets = open > close && /[^\s|（(]\s*$/.test(before.slice(0, open));
    const followedByName = /^[（(]/.test(after) && !ONLY_CODE.test(after);
    if (inBrackets || followedByName) continue;
    hits.push(raw);
  }
  if (hits.length) warnings.bareCodes.push(`line ${n}: ${[...new Set(hits)].join(", ")} — ${l.trim().slice(0, 80)}`);
}

// Pass 3: claims with no source and no label; hedge words; bare codes.
let sourceSkip = false;
let inIdx = false;
let rowNo = 0;
lines.forEach((l, i) => {
  const n = i + 1;
  if (isHeading(l)) {
    // A heading names a section (and may define a code); it is not a claim.
    inIdx = INDEX_HEADING.test(l);
    sourceSkip = UNSOURCED_HEADING.test(l);
    rowNo = 0;
    return;
  }
  if (!l.trim()) return;
  const prose = stripSpans(l);
  const labelled = LABELS.test(l);
  if (HEDGES.test(prose) && !labelled) warnings.hedges.push(`line ${n}: ${l.trim().slice(0, 100)}`);
  if (inIdx) return; // index rows are fragments and notes, checked above
  // For bare codes a code span counts as a name: `req.nextUrl.pathname`（D3）.
  bareCodes(l, l.replace(/(`+)[\s\S]*?[^`]\1(?!`)/g, "‹code›"), n);
  if (sourceSkip) return;
  const hasCite = codeSpans(l).some((s) => parseCite(s)) || /https?:\/\//.test(prose);
  if (isTableRow(l)) {
    rowNo = isSeparator(l) ? rowNo : rowNo + 1;
    if (!isSeparator(l) && rowNo > 1 && !hasCite && !labelled)
      warnings.unlabelled.push(`line ${n}: ${l.trim().slice(0, 100)}`);
    return;
  }
  rowNo = 0;
  // List items and paragraph lines. A bare label that introduces what follows
  // ("**Logic**:") or a pointer to another section ("見分支 B") makes no claim of its own.
  const item = l.replace(/^\s*(?:>\s*)*(?:(?:[-*+]|\d+\.)\s+)?/, "").trim();
  if (item.length <= 2 || /^<!--/.test(item)) return;
  const intro = /^\*\*[^*]+\*\*\s*[:：]?$/.test(item) || (item.length <= 12 && /[:：]$/.test(item));
  const pointer =
    /^(\*\*[^*]+\*\*[:：]\s*)?(見|參見|同)\s*(分支|步驟|第|附錄|上|下|前|後|§|\d)/.test(item) ||
    /^(\*\*[^*]+\*\*[:：]\s*)?see\s+(branch|step|section|§|appendix|above|below)/i.test(item);
  if (!intro && !pointer && !hasCite && !labelled) warnings.unlabelled.push(`line ${n}: ${l.trim().slice(0, 100)}`);
});

// --scaffold: draft index rows for citations that no row covers.
if (scaffold) {
  const missing = [...inline.values()].filter(({ cite }) => body(cite, "", false) !== null && !coveringRow(cite));
  const rows = [];
  for (const { cite } of missing) {
    const src = readSource(cite);
    const first = src ? src.slice(cite.start - 1, cite.end).map((s) => s.trim()).find(Boolean) : null;
    if (!first) continue;
    if (SECRET_LINE.test(first)) {
      rows.push(`| \`${cite.key}\` | (not shown: this line looks like it holds a secret; never cite it) | |`);
      continue;
    }
    // Minified files put a whole bundle on one line; 120 characters is still verbatim.
    const text = [...first].slice(0, 120).join("").trimEnd().replace(/\|/g, "\\|");
    const fence = text.includes("`") ? "``" : "`";
    const pad = fence.length > 1 ? " " : "";
    rows.push(`| \`${cite.key}\` | ${fence}${pad}${text}${pad}${fence} | |`);
  }
  const blank = missing.length - rows.length;
  console.log(
    `\n--scaffold: ${rows.length} draft index rows${blank ? ` (${blank} citations point only at blank lines; cite real lines)` : ""}. Replace each fragment with the part that supports the claim.\n`
  );
  rows.forEach((r) => console.log(r));
}

const show = (title, list, max = 60) => {
  console.log(`\n${title}: ${list.length}`);
  list.slice(0, max).forEach((x) => console.log(`  ${x}`));
  if (list.length > max) console.log(`  … ${list.length - max} more`);
};

console.log(`check-citations: ${inline.size} distinct inline citations, ${index.size} index rows, root ${root}`);
show("ERRORS", errors, 200);
show("warning: index rows that cover no citation", warnings.uncitedIndex);
show("warning: lines with no citation and no label", warnings.unlabelled);
show("warning: hedge words on a line with no 推論 / 未確認 label", warnings.hedges);
show("warning: codes with no name beside them", warnings.bareCodes);
show("warning: citations that may not read the version described", warnings.version);
show("warning: home-directory paths", warnings.homePaths);
show("warning: spans that look like citations but name no file", warnings.hostLike);
show("warning: headings", warnings.headings);
console.log(
  errors.length
    ? "\nFAIL"
    : "\nOK: every cited line exists and holds its fragments. That does not make the sentences right; read each citation against its sentence, and every warning."
);
process.exit(errors.length ? 1 : 0);
