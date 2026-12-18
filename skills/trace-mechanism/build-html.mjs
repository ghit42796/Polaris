#!/usr/bin/env node
//
// build-html.mjs -- builds the self-contained .html companion of a trace report.
//
// Usage:  node build-html.mjs <report.md> [--out <report.html>]
//
// The .md is the single source. The .html is a build product: it carries the report
// text plus pinned copies of marked (Markdown -> HTML) and mermaid (diagrams), so it
// opens offline, from a file, with no server and no external assets. Colours are CSS
// variables on a bare :root, with a prefers-color-scheme: dark override; diagrams are
// redrawn when the system theme changes.
//
// The libraries are fetched once with `npm pack` into a cache directory and copied into
// the page as text. This script never executes them; only the browser does, when the
// page is opened.
//
// Exit code: 0 on success, 1 with a message on any failure.

import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// sha256 of the extracted file, checked on every build so that a truncated download or
// a tampered cache never ends up inside a report.
const LIBS = [
  {
    pkg: "marked",
    version: "18.4.2",
    file: "package/lib/marked.umd.js",
    sha256: "ea991c98719f156fce04f95081916679f274f1e5c54ae37f33df69daf162b70e",
  },
  {
    pkg: "mermaid",
    version: "11.17.2",
    file: "package/dist/mermaid.min.js",
    sha256: "581ed7d74bd9048d0e3a91363927d72ef22942d7722546b27f7cc29e35390eb8",
  },
];
const CACHE =
  process.env.TRACE_MECHANISM_CACHE ||
  path.join(os.homedir(), ".cache", "polaris-trace-mechanism");

function fail(msg) {
  console.error(`build-html: ${msg}`);
  process.exit(1);
}

function args() {
  const a = process.argv.slice(2);
  if (!a.length || a[0].startsWith("-")) fail("usage: node build-html.mjs <report.md> [--out <report.html>]");
  const md = path.resolve(a[0]);
  const i = a.indexOf("--out");
  const out = i > 0 && a[i + 1] ? path.resolve(a[i + 1]) : md.replace(/\.md$/i, "") + ".html";
  // The .md is the only source; the build writes only an .html file, and only over a page
  // it made before.
  if (out === md || !/\.html?$/i.test(out)) fail(`refusing to write ${out}: the output must be an .html file`);
  const st = fs.lstatSync(out, { throwIfNoEntry: false });
  if (st) {
    if (!st.isFile()) fail(`refusing to write ${out}: it exists and is not a regular file (a symlink?)`);
    const head = fs.readFileSync(out, "utf8").slice(0, 2000);
    if (!/^<!doctype html>/i.test(head) || !/build-html|產生，不要手改|Generated from/.test(head))
      fail(`refusing to overwrite ${out}: it is not a page this script built`);
  }
  return { md, out };
}

// Fetch one library into the cache (once) and return its text.
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
function lib({ pkg, version, file, sha256 }) {
  const dest = path.join(CACHE, `${pkg}-${version}.js`);
  if (fs.existsSync(dest) && sha(fs.readFileSync(dest)) !== sha256) fs.rmSync(dest); // bad cache: fetch again
  if (!fs.existsSync(dest)) {
    fs.mkdirSync(CACHE, { recursive: true });
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "trace-mechanism-"));
    try {
      // Fixed arguments only, run with cwd = tmp, so shell: true on Windows (needed to
      // launch npm.cmd) never sees a path that would need quoting.
      execFileSync("npm", ["pack", `${pkg}@${version}`, "--silent"], {
        cwd: tmp,
        stdio: ["ignore", "ignore", "inherit"],
        shell: process.platform === "win32",
      });
      const tgz = fs.readdirSync(tmp).find((f) => f.endsWith(".tgz"));
      if (!tgz) fail(`npm pack ${pkg}@${version} produced no tarball`);
      const text = execFileSync("tar", ["-xzOf", tgz, file], {
        cwd: tmp,
        maxBuffer: 128 * 1024 * 1024,
      });
      if (!text.length) fail(`${file} not found in ${tgz}`);
      if (sha(text) !== sha256) fail(`${pkg}@${version} does not match its pinned sha256; not used`);
      // Write to a temporary name and rename, so an interrupted build leaves no half file.
      const part = `${dest}.${process.pid}.part`;
      fs.writeFileSync(part, text);
      fs.renameSync(part, dest);
    } catch (e) {
      fail(`could not fetch ${pkg}@${version} (needs npm, tar and network once): ${e.message}`);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
  const js = fs.readFileSync(dest, "utf8");
  // An inline <script> ends at the first "</script"; a library containing one cannot be inlined.
  if (/<\/script/i.test(js)) fail(`${pkg}@${version} contains "</script" and cannot be inlined`);
  return js;
}

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function page({ title, lang, labels, mdName, mdJson, marked, mermaid }) {
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<!-- ${esc(labels.generated(mdName))} marked ${LIBS[0].version} / mermaid ${LIBS[1].version} -->
<style>
:root{
  --bg:#fafaf8; --fg:#1f2328; --muted:#5b636c; --line:#c9ced4; --card:#ffffff;
  --accent:#2f6fde; --code-bg:#eef0f3; --th:#f1f3f5;
  --callout:#eef4ff; --callout-line:#2f6fde;
  --badge-unverified-bg:#fde8e8; --badge-unverified-fg:#a4161a;
  --badge-inferred-bg:#fff4d6; --badge-inferred-fg:#7a5200;
  --mm-node:#ffffff; --mm-node-line:#7a8591; --mm-text:#1f2328; --mm-edge:#5b636c;
  --mm-cluster:#f4f6f8; --mm-cluster-line:#b4bcc5; --mm-note:#fff6dc; --mm-note-line:#d2b04c;
  --mm-label-bg:#fafaf8; --mm-alt:#eaf2ff; --mm-alt2:#fff4e2;
}
@media (prefers-color-scheme: dark){
  :root{
    --bg:#14171b; --fg:#e4e7ea; --muted:#98a2ad; --line:#3a424b; --card:#1b1f25;
    --accent:#6ea8ff; --code-bg:#252a31; --th:#20252c;
    --callout:#1a2a42; --callout-line:#6ea8ff;
    --badge-unverified-bg:#4a1d1f; --badge-unverified-fg:#ffb4b4;
    --badge-inferred-bg:#3d3112; --badge-inferred-fg:#ffd479;
    --mm-node:#1e232a; --mm-node-line:#7d8894; --mm-text:#e4e7ea; --mm-edge:#98a2ad;
    --mm-cluster:#181c21; --mm-cluster-line:#454e58; --mm-note:#33290f; --mm-note-line:#9c8237;
    --mm-label-bg:#14171b; --mm-alt:#1a2a42; --mm-alt2:#302614;
  }
}
*{box-sizing:border-box}
html{background:var(--bg)}
body{margin:0;background:var(--bg);color:var(--fg);
  font:15px/1.7 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang TC","Noto Sans TC","Microsoft JhengHei",sans-serif}
main{max-width:1120px;margin:0 auto;padding:32px 24px 80px}
h1{font-size:1.9em;line-height:1.3;margin:0 0 .6em}
h2{font-size:1.45em;margin:2.2em 0 .6em;padding-bottom:.3em;border-bottom:1px solid var(--line)}
h3{font-size:1.18em;margin:1.8em 0 .5em}
h4{font-size:1.02em;margin:1.4em 0 .4em}
a{color:var(--accent)}
code{font:.88em/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;background:var(--code-bg);padding:.1em .35em;border-radius:4px}
pre{background:var(--code-bg);padding:12px 14px;border-radius:8px;overflow-x:auto}
pre code{background:none;padding:0}
blockquote{margin:1em 0;padding:.6em 1em;background:var(--callout);border-left:4px solid var(--callout-line);border-radius:0 8px 8px 0}
blockquote p{margin:.3em 0}
.table-wrap{overflow-x:auto;margin:1em 0}
table{border-collapse:collapse;width:100%;font-size:.93em}
th,td{border:1px solid var(--line);padding:6px 9px;vertical-align:top;text-align:left}
th{background:var(--th)}
tr:nth-child(even) td{background:color-mix(in srgb,var(--card) 60%,var(--bg))}
nav.toc{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:10px 18px;margin:1.2em 0 2em}
nav.toc summary{cursor:pointer;font-weight:600}
nav.toc ol{margin:.4em 0;padding-left:1.3em}
nav.toc li.h3{margin-left:1.2em;font-size:.94em}
strong.badge{display:inline-block;padding:0 .45em;border-radius:5px;font-size:.88em}
strong.badge.unverified{background:var(--badge-unverified-bg);color:var(--badge-unverified-fg)}
strong.badge.inferred{background:var(--badge-inferred-bg);color:var(--badge-inferred-fg)}
figure.mm{margin:1.2em 0;padding:14px;background:var(--card);border:1px solid var(--line);border-radius:10px;overflow-x:auto;cursor:zoom-in}
figure.mm.full{cursor:zoom-out}
figure.mm.full svg{max-width:none!important}
figure.mm pre.mermaid{background:none;margin:0;padding:0;text-align:center;color:var(--mm-text)}
figure.mm.error{border-color:var(--badge-unverified-fg);cursor:default}
figure.mm .mm-error{color:var(--badge-unverified-fg);font-weight:600;margin-bottom:.5em}
footer{margin-top:4em;color:var(--muted);font-size:.85em}
</style>
</head>
<body>
<main>
<noscript>${esc(labels.noscript)}</noscript>
<div id="doc"></div>
<footer>${esc(labels.generated(mdName))} marked ${LIBS[0].version} / mermaid ${LIBS[1].version}</footer>
</main>
<script>${marked}</script>
<script>${mermaid}</script>
<script>
(function(){
"use strict";
const MD=${mdJson};
const L=${JSON.stringify({ toc: labels.toc, diagramError: labels.diagramError })};
const esc=s=>s.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
marked.use({renderer:{code({text,lang}){
  if((lang||"").trim().toLowerCase()==="mermaid")
    return '<figure class="mm"><pre class="mermaid">'+esc(text)+'</pre></figure>';
  return false;
},
// Raw HTML in the report is shown as text, never run: a report quotes code such as
// <button onClick={…}> or Promise<Session>. Only <br> is kept, for line breaks in tables.
html({text}){
  return /^\\s*<br\\s*\\/?>\\s*$/i.test(text)?text:esc(text);
}}});
const doc=document.getElementById("doc");
doc.innerHTML=marked.parse(MD);

// Heading ids (marked >= 8 emits none) and a table of contents from h2/h3.
const used=new Set();
const slug=t=>t.trim().toLowerCase().replace(/\\s+/g,"-").replace(/[^\\p{L}\\p{N}_-]/gu,"")||"section";
const heads=[...doc.querySelectorAll("h1,h2,h3,h4")];
heads.forEach(h=>{let s=slug(h.textContent),id=s,i=2;while(used.has(id))id=s+"-"+(i++);used.add(id);h.id=id;});
const toc=heads.filter(h=>h.tagName==="H2"||h.tagName==="H3");
if(toc.length>2){
  const nav=document.createElement("nav");nav.className="toc";
  nav.innerHTML='<details open><summary>'+L.toc+'</summary><ol>'+toc.map(h=>
    '<li class="'+h.tagName.toLowerCase()+'"><a href="#'+h.id+'">'+esc(h.textContent)+'</a></li>').join("")+'</ol></details>';
  const h1=doc.querySelector("h1");
  if(h1&&h1.nextElementSibling)doc.insertBefore(nav,h1.nextElementSibling);else doc.prepend(nav);
}

// Links that would run script are disarmed.
doc.querySelectorAll("a[href]").forEach(a=>{if(/^\\s*(javascript|vbscript|data):/i.test(a.getAttribute("href")))a.removeAttribute("href");});

// Wide tables scroll instead of overflowing the page.
doc.querySelectorAll("table").forEach(t=>{const w=document.createElement("div");w.className="table-wrap";t.replaceWith(w);w.appendChild(t);});

// Claim markers get a badge so unverified and inferred statements stand out.
const UNVERIFIED=["未確認","Unverified"],INFERRED=["推論","Inferred"];
doc.querySelectorAll("strong").forEach(s=>{const t=s.textContent.trim();
  if(UNVERIFIED.includes(t))s.className="badge unverified";else if(INFERRED.includes(t))s.className="badge inferred";});

// Diagrams: colours come from the CSS variables; redrawn when the system theme flips.
// Each block renders on its own, so one bad diagram shows its error and the rest still draw.
const blocks=[...doc.querySelectorAll("pre.mermaid")];
blocks.forEach(b=>b.dataset.src=b.textContent);
const v=n=>getComputedStyle(document.documentElement).getPropertyValue(n).trim();
async function draw(){
  const dark=matchMedia("(prefers-color-scheme: dark)").matches;
  mermaid.initialize({startOnLoad:false,securityLevel:"strict",theme:"base",
    flowchart:{htmlLabels:true,curve:"basis",useMaxWidth:true},
    sequence:{useMaxWidth:true,mirrorActors:false,showSequenceNumbers:false},
    themeVariables:{darkMode:dark,fontFamily:getComputedStyle(document.body).fontFamily,fontSize:"14px",
      background:v("--card"),primaryColor:v("--mm-node"),primaryBorderColor:v("--mm-node-line"),
      primaryTextColor:v("--mm-text"),secondaryColor:v("--mm-alt"),tertiaryColor:v("--mm-alt2"),
      lineColor:v("--mm-edge"),textColor:v("--mm-text"),mainBkg:v("--mm-node"),nodeBorder:v("--mm-node-line"),
      clusterBkg:v("--mm-cluster"),clusterBorder:v("--mm-cluster-line"),titleColor:v("--mm-text"),
      edgeLabelBackground:v("--mm-label-bg"),
      noteBkgColor:v("--mm-note"),noteBorderColor:v("--mm-note-line"),noteTextColor:v("--mm-text"),
      actorBkg:v("--mm-node"),actorBorder:v("--mm-node-line"),actorTextColor:v("--mm-text"),actorLineColor:v("--mm-edge"),
      signalColor:v("--mm-edge"),signalTextColor:v("--mm-text"),labelBoxBkgColor:v("--mm-node"),
      labelBoxBorderColor:v("--mm-node-line"),labelTextColor:v("--mm-text"),loopTextColor:v("--mm-text"),
      activationBkgColor:v("--mm-alt"),activationBorderColor:v("--mm-node-line"),sequenceNumberColor:v("--card"),
      stateBkg:v("--mm-node"),stateBorder:v("--mm-node-line"),compositeBackground:v("--mm-cluster"),
      stateLabelColor:v("--mm-text"),labelColor:v("--mm-text"),transitionLabelColor:v("--mm-text"),
      transitionColor:v("--mm-edge"),specialStateColor:v("--mm-edge"),innerEndBackground:v("--mm-node"),
      altBackground:v("--mm-cluster"),
      attributeBackgroundColorOdd:v("--mm-node"),attributeBackgroundColorEven:v("--mm-cluster")}});
  let errors=0;
  for(const b of blocks){
    const fig=b.parentElement;
    fig.classList.remove("error");fig.querySelector(".mm-error")?.remove();
    b.removeAttribute("data-processed");b.innerHTML="";b.textContent=b.dataset.src;
    try{await mermaid.run({nodes:[b]});}
    catch(e){errors++;fig.classList.add("error");
      const m=document.createElement("div");m.className="mm-error";
      m.textContent=L.diagramError+": "+((e&&e.message)||e);fig.prepend(m);
      b.innerHTML="";b.textContent=b.dataset.src;}
  }
  document.body.dataset.diagrams=String(blocks.length);
  document.body.dataset.diagramErrors=String(errors);
}
draw();
matchMedia("(prefers-color-scheme: dark)").addEventListener("change",draw);
document.querySelectorAll("figure.mm").forEach(f=>f.addEventListener("click",()=>{if(!f.classList.contains("error"))f.classList.toggle("full");}));
})();
</script>
</body>
</html>
`;
}

const { md, out } = args();
if (!fs.existsSync(md)) fail(`no such file: ${md}`);
const text = fs.readFileSync(md, "utf8");
const cjk = /[㐀-鿿]/.test(text);
const labels = cjk
  ? {
      toc: "目錄",
      noscript: "這份文件需要 JavaScript 才能顯示內容與圖表；原始內容在同名的 .md 檔。",
      diagramError: "圖表語法錯誤",
      generated: (n) => `由同名的 ${n} 產生，不要手改；改 .md 之後重新產生。離線可開，內嵌`,
    }
  : {
      toc: "Contents",
      noscript: "This page needs JavaScript to show its content and diagrams; the source is the .md file of the same name.",
      diagramError: "Diagram syntax error",
      generated: (n) => `Generated from ${n}; do not edit by hand, edit the .md and rebuild. Works offline, embeds`,
    };
const h1 = text.match(/^#\s+(.+)$/m);
const title = h1 ? h1[1].replace(/[`*_]/g, "").trim() : path.basename(md, ".md");
// JSON keeps the text a plain string; escaping "<" stops any "</script" inside it from
// closing the tag early.
const mdJson = JSON.stringify(text).replace(/</g, "\\u003c");
const [marked, mermaid] = LIBS.map(lib);
fs.writeFileSync(
  out,
  page({ title, lang: cjk ? "zh-Hant" : "en", labels, mdName: path.basename(md), mdJson, marked, mermaid })
);
console.log(`build-html: wrote ${out} (${(fs.statSync(out).size / 1024 / 1024).toFixed(1)} MB)`);
