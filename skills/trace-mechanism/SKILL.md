---
name: trace-mechanism
description: Use when the user asks to fully understand how a code change or an existing feature works - every action, the logic behind it, and every data change together with where that data lives (browser, web server, backend, database, cache, external service) - with diagrams and a checkable source for every claim. Not for a quick question about what one function does.
---

# Trace Mechanism

Produce a document from which someone who has not read the code understands a mechanism
completely: every action, the exact logic of each, and every piece of data it reads or
changes, with where that data lives. Every statement can be checked against its source.
Nothing is guessed.

## The Rule

- **Every claim carries its source inline, where the claim is made.** The reader sees
  `src/auth/login.ts:40-52` beside the sentence, not a footnote number to look up.
- **A claim with no source is labelled, never left plain.** **推論** (inferred): say what
  it is inferred from, citing those sources. **未確認** (unverified): say what you
  checked and what would settle it. In an English report the labels are **Inferred** and
  **Unverified**.
- **Memory is not a source.**
  - Library behaviour: cite the installed file that actually runs, at the version the
    lockfile or module file pins; the package's `exports`, `main` and `browser` fields
    say which file that is. If that file is compiled and unreadable and the package
    ships its original source, cite the original after spot-checking that the two match,
    and say so in the header.
  - If the version you can read differs from the one the project pins (a different local
    toolchain, a different image in the Dockerfile), cite what you read and list the
    difference under **未確認**.
  - Platform behaviour with no source to read (browser, language runtime, database
    engine): cite its specification or official documentation by URL; for the web
    platform, MDN counts. Fetch the page and read it before citing it; for a living
    standard, record the date it was fetched. Cite language semantics only where the
    trace turns on them.
  - Which copy of a library a bundler actually ships (an edge or browser build) is often
    knowable only from build output, which can embed secrets. Cite the candidate copies
    and mark the choice **未確認** rather than reading build output.
  - Read a framework's internals only as deep as the trace depends on. Past that, mark
    it **未確認**.
- **An absence needs evidence too.** "Nothing calls X", "there is no rate limit": cite
  the search that shows it, in the negative-evidence appendix.
- **No length limit; coverage is the goal.** Every action, every branch, every error
  path. Cut narration, never coverage.

## Two Inputs

| Input | Pin before tracing | Trace from |
|---|---|---|
| A change: commit, range, branch, PR, or uncommitted diff | base and head hashes (`git rev-parse`); uncommitted files (`git status --short`) | every hunk of the diff |
| An existing feature | HEAD hash; uncommitted files | the feature's entry points: user action, route, job, webhook, CLI |

Scope goes in the `polaris:five-rules` contract before tracing starts: the entry points,
what is in, what is out, where the output goes. A feature includes what keeps it
working after its entry action (refresh, expiry, sign-out) unless the contract
excludes it.

## Where Data Lives

Record every read and write against a tier and an exact location. Use the tiers the
system actually has.

| Tier | Exact location means |
|---|---|
| Client: browser, app, user's machine | JS memory (component state, store, module variable), URL, cookie (name and attributes), localStorage / sessionStorage / IndexedDB key, Service Worker cache, local file |
| Web server: the server that serves the UI (SSR, BFF, auth routes) | process memory (variable or map name), session store, server-side file, response headers such as `Set-Cookie` |
| Backend service: API, worker | process memory; "keeps nothing" when that is the finding |
| Database | `schema.table.column`, citing the migration that defines it |
| Cache / queue | key pattern and TTL, stream or topic name |
| External | third-party endpoint, email, object storage bucket and key |
| Logs | which logger, what is written |

A cookie lives on the client but is written by a server: record both.

## Tracing

Start at each entry point and follow every call until it reaches a data store, an
external boundary, or library code, whose behaviour you then read in the library's
source. Each action gets these items, each with its own citation:

- **Trigger** — what causes it.
- **Runs in** — the tier, together with the location of the code that runs.
- **Logic** — conditions, branches, validation, transformations, defaults.
- **On failure** — for each error: what the caller sees, what is left behind or rolled back.
- **Data** — one line per read or write:
  `[tier] exact location — operation — value and where it came from — lifetime — source`,
  where the operation is one of 新增 / 讀取 / 修改 / 刪除 (create / read / update /
  delete), or a sequence of them such as 新增→刪除, never a loose "write". A store already in the inventory can be named instead
  of repeating its lifetime.

Follow every branch, not only the success path.

For configuration that changes behaviour, name the variable, where it is read and its
default, citing the code and the example files (`.env.example` and the like). Never
open secret files: `.env*`, `*.env`, `.envrc`, `.dev.vars`, `*.tfvars`, private keys,
`.npmrc`, `.netrc`, `.git-credentials`, credential stores, anything under `~/.ssh`,
`~/.aws`, `~/.kube`. If a secret's value matters, mark it **未確認**.

Read-only unless the user allows otherwise: do not start services, connect to databases,
or run tests. A runtime fact you did not observe is **推論** or **未確認**.

**Which version a citation reads.** A plain `path:12` is read from the working tree;
for an existing feature with no uncommitted changes in the cited files, that is HEAD,
and the header says so. Files outside git (`node_modules`, module caches) are pinned by
the version in the lockfile or module file, recorded in the header.
A pinned version is cited by its hash, `<hash>:path:12`, never `HEAD:`: HEAD moves, and
the report must still check out later. When a cited file has uncommitted changes, cite
the committed version by hash, or say in the text that the working tree is meant.

**Change mode, additionally:**
- List every hunk at its head-side location and map it to the step it changes, or mark
  it "no behaviour change" with the reason. A hunk that only deletes is cited on the base
  side. No hunk is left unmapped.
- Cite both sides with their hashes: the old as `<base-hash>:path:12-18`, the new as
  `<head-hash>:path:12-18`. The working tree is not necessarily the head being analysed.
- An uncommitted diff has no head hash: its new side is the working tree, cited as plain
  `path:12-18`, and the header says so. Its old side is the commit it is based on, by
  hash.
- For each behaviour that changed, put before and after side by side.
- If the path the change sets out to create cannot be reached in the code as it stands,
  say so first in the summary, with the evidence; then trace the intended path anyway,
  marked **推論**.
- For a schema or data migration, say what happens to rows that already exist.

## The Document

Write it in the language of the conversation, with sections in this order. A section
that does not apply stays, holding one line that says why.

1. **Header (標頭)** — what was analysed, the pinned commits, the date, the method (what
   was read, what was not run, what was not opened), path conventions.
2. **Scope and legends (範圍與圖例)** — in and out; the tiers used; what **推論** and
   **未確認** mean.
3. **Summary** — the mechanism in one paragraph; key numbers (timeouts, TTLs, limits);
   a table of everything one successful run changes, by tier.
4. **Component map** — a diagram of the parts and tiers involved, and a table:
   component, tier, role, source.
5. **Data store inventory** — one row per store: data, content, tier and exact location,
   who writes it and when, who reads it, lifetime, source.
6. **Main flow** — a sequence diagram; a list of every request the flow receives or
   makes; then one
   subsection per step with Trigger, Runs in, Logic, On failure, Data.
7. **Branches** — one subsection per branch, with a flowchart where it forks.
8. **State** — a state diagram for every entity whose state changes.
9. **Errors and edge cases** — a flowchart of where each error is detected and where it
   leads, and a table: condition, where it is detected, what the user sees, data left
   behind, source.
10. **Data change matrix** — every read and write from the main flow, the branches and
    the error paths in one table: triggered by (step or branch, by name), tier, exact
    location, operation (新增 / 讀取 / 修改 / 刪除), value and where it came from,
    lifetime, source.
11. **Configuration** — every setting that changes behaviour: name, where it is read,
    default, effect, source.
12. **Before and after** — change mode: the hunk map and the behaviour comparison.
13. **Issues noticed** — optional, kept apart from the mechanism: each with its
    evidence; impact marked **推論**.
14. **Unverified** — every item a check could settle, whether the text labels it
    **未確認** or **推論**: the question, what was checked, what would settle it.
15. **Appendices** — citation index (引用索引), negative evidence (負向證據), file index
    (every file cited, its role and tier), glossary (名詞對照).

Title the sections about the report itself exactly 標頭, 範圍與圖例, 負向證據, 名詞對照
(Header, Scope and legends, Negative evidence, Glossary), with or without numbering or
「附錄 X」. Under a heading whose whole title is one of those (the checker also accepts
範圍, 圖例, 名詞, Scope, Legend), lines are not checked for a source; hedge words and bare
codes still are. Every other section is checked line by line.

Write code-like text (JSX, generics such as `Promise<Session>`, HTML tags, SQL) in code
spans. In the `.html`, raw HTML outside code spans is shown as text, never run. Close
every code fence: the checker stops at an unclosed one and reports it.

**Refer to things by name.** When a step, branch, store or request is mentioned outside
its own section, name it, with its code in parentheses beside the name if it has one:
「OTP 第二步（分支 F）」, 「session cookie（S2）」, 「送出查詢（步驟 7）」. A bare
`S2 是 false`, `進入分支 C` or `跳過步驟 7` sends the reader hunting. The checker flags a
code the report defines (at the start of a heading or a table's first cell) when no
bracket ties it to other text; it cannot tell whether that text is really a name.

**Diagrams** are Mermaid code blocks.
- Sequence diagrams do not use `autonumber`. Each message's text starts with the
  number of its step, so the numbers match the step headings.
- Every step and branch in the text appears in a sequence diagram or a flowchart, and
  every message and edge in those diagrams carries the number of a step or branch.
- The component map shows structure and needs no step numbers.
- Nothing checks this mechanically, and the diagrams' syntax is checked only when the
  page is opened: compare diagrams and headings by eye before delivering.

### Citation format

Inline, as a code span: `` `path:12` `` or `` `path:12-18` ``, the path relative to the
project root. Library code: the path through `node_modules/…`, `vendor/…` or
`~/go/pkg/mod/…`. A pinned version: `` `<hash>:path:12-18` ``, also relative to the
project root when that is a subdirectory of the repository. A branch or tag name
(`main:`, `v1.2.0:`) works and must exist; prefer the hash.
Documentation: the URL, with its version. Paths under the home directory start with
`~/`, never `/Users/<name>/`: the report outlives this machine and should not carry a
user name. A toolchain's own library outside the home directory (a language's standard
library) is cited by its absolute path, with the toolchain version in the header.

The citation index is a table under a heading whose title starts, after any numbering
or 「附錄 X」, with 「引用索引」 (or "Citation index"); it runs to the next heading. The
first cell holds exactly one citation, the second holds fragments copied verbatim from
those lines; a citation in any other column is checked like one in the text. An inline
citation is covered by a row with exactly its text, or by a row for the same file and
version whose range contains it and one of whose fragments lies inside the inline
citation's own lines. So cite the narrow lines inline, and give the wider row one
fragment from each narrow range it covers.

| 引用 | 原文片段 | 說明 |
|---|---|---|
| `src/auth/login.ts:40-52` | `if (!user)` … `return res.status(401)` | unknown email is a 401 |

- Several fragments: separate code spans joined by ` … `. Each must appear in the
  cited lines; matching ignores whitespace entirely.
- A fragment is at least 6 characters, or a whole cited line: `;` identifies nothing.
- A fragment containing a backtick goes in a double-backtick span:
  ``` `` const s = `x${y}` `` ```.
- A `|` inside a table cell is written `\|`.

Negative evidence is a table: the claim, the exact search command, its result.

## Files

Unless the user names a place, write the report to the analysed project's `docs/`,
following the layout it already has; if none, `docs/trace/<YYYY-MM-DD>-<topic>.md`.
Then run, with this skill's directory as `<dir>`:

```
node <dir>/check-citations.mjs <report.md> --root <project root>
node <dir>/check-citations.mjs <report.md> --root <project root> --scaffold
node <dir>/build-html.mjs <report.md>
```

- **`check-citations.mjs`** re-opens every citation: the file exists, the lines are in
  range, an index row covers it, and the index fragments are in those lines. It refuses
  to open secret files, also through a symlink, and reports any citation of one. It
  warns about index rows that cover nothing; lines of paragraphs, table rows and list
  items with no citation and no label (a URL inside a code span is a value, not a
  source); hedge words (應該, 可能, 通常, probably, …) on unlabelled lines; codes used
  without a name; plain citations that may read a different version than the one
  described, and `HEAD:` citations; home-directory paths anywhere in the report; spans
  that look like a citation but name no file (`host:port`, image names); and headings
  that mention 引用索引 without being the index. It never writes to the analysed
  repository. Fix until it exits 0, then read every warning and resolve it or leave it
  on purpose.
- **What exit 0 does not prove**: that the sentences are right. A cited line can exist,
  hold its fragment, and still not say what the sentence claims. Reading each citation
  against its sentence stays your job.
- **`--scaffold`** prints a draft index row for every citation no row covers, using the
  first non-blank cited line (up to 120 characters) as the fragment. Replace that
  fragment with the part of the lines that supports the claim; a draft fragment proves
  only that the line exists. A line that looks like it holds a secret value is never
  printed.
- **`build-html.mjs`** writes the `.html` beside the `.md`: one offline file, with
  marked and Mermaid embedded, light and dark themes. The `.md` is the source; never edit
  the `.html`, rebuild it. The first run fetches the pinned libraries once with
  `npm pack` into `~/.cache/polaris-trace-mechanism` (override with
  `TRACE_MECHANISM_CACHE`), checks each against a pinned sha256, and fetches again if the
  cache does not match; nothing is installed into the project. It writes only an `.html`
  file, and overwrites only a page it built before.
- **Diagrams are verified when the page is opened**: one with a syntax error shows a red
  banner. Do not run the embedded libraries anywhere else to check them, not in Node and
  not in a headless browser, unless the user allows it; that runs downloaded code on
  their machine. Give the user the path to open.

## Before Delivering

- `check-citations.mjs` exits 0, and every warning has been read.
- Every citation has been read against the sentence it supports.
- Every step and branch is in a diagram, and every numbered message and edge is a step
  or branch in the text.
- Change mode: every hunk is mapped.
- Tell the user: both file paths, the pinned commits, the counts (top-level steps and
  sub-steps, branches, stores, distinct code citations, URLs cited, unverified items),
  the unverified items that matter most, and that the diagrams are verified by opening
  the `.html`.

## Red Flags

| Thought | Reality |
|---|---|
| "Everyone knows how this library does it" | Read the installed version's source. Versions differ |
| "Citations in an appendix keep the text clean" | Then the reader jumps for every sentence. Inline, plus the index |
| "The success path is the mechanism" | Branches and errors are where data gets left behind |
| "It obviously never calls X" | Show the search |
| "One look at `.env` for the real value" | Never. Mark it 未確認 |
| "`B9` is defined in its own section" | The reader is not in that section. Name it |
| "I'll write the HTML or a converter myself" | `build-html.mjs` exists. Edit the `.md`, rebuild |
| "I'll run Mermaid in Node to check the diagrams" | That runs downloaded code on the user's machine. Ask first |
| "The scaffold fragment is good enough" | It proves the line exists, not that it says what you claim |
| "This sentence is close enough to the code" | Close enough is a guess. Cite it or label it |
