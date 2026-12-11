// Painel de edição — servidor local, sem dependências.
// Uso (na raiz do repositório):  node painel/server.mjs [projeto-padrão] [porta=4321]
//
// Multiprojeto: cada pasta da raiz com painel.json (ou ao menos um master.mp4) é um projeto, descoberto a cada
// requisição — vídeo novo aparece sem reiniciar. O projeto vem de ?p=<pasta>; sem ele, o mais recente.
// Lê da pasta do projeto: painel.json (manifesto que o editor escreve), words2.json, keep.json, cues.json, sfxn/*.wav
// Escreve em <projeto>/painel/: ajustes.json (rascunho), quadros/*.jpg, pedido-NNN.md/.json, status.json
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const PADRAO = process.argv[2] || null;
const PORT = Number(process.argv[3] || 4321);
const IGNORAR = new Set(["painel", "kit", "docs", "node_modules"]);

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".mp4": "video/mp4", ".webm": "video/webm", ".wav": "audio/wav",
  ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2" };

const readJson = (p, fallback = null) => { try { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")); } catch { return fallback; } };
const rel = (p) => path.relative(ROOT, p).split(path.sep).join("/");
const inside = (p) => { const r = path.relative(ROOT, p); return r && !r.startsWith("..") && !path.isAbsolute(r); };
const send = (res, code, body, type = "application/json; charset=utf-8") => {
  res.writeHead(code, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
};
const body = (req) => new Promise((ok, fail) => { const c = []; req.on("data", (d) => c.push(d)); req.on("end", () => ok(Buffer.concat(c).toString("utf8"))); req.on("error", fail); });

// projetos = pastas da raiz com painel.json ou master.mp4, mais recentes primeiro
function projetos() {
  const list = [];
  for (const d of fs.readdirSync(ROOT, { withFileTypes: true })) {
    if (!d.isDirectory() || d.name.startsWith(".") || IGNORAR.has(d.name)) continue;
    const dir = path.join(ROOT, d.name);
    const marcas = ["painel.json", "master.mp4"].map((n) => path.join(dir, n)).filter((p) => fs.existsSync(p));
    if (!marcas.length) continue;
    const man = readJson(path.join(dir, "painel.json"), {});
    list.push({ id: d.name, titulo: man.titulo || d.name, mtime: Math.max(...marcas.map((p) => fs.statSync(p).mtimeMs)) });
  }
  return list.sort((a, b) => b.mtime - a.mtime);
}

function contexto(url) {
  const lista = projetos(), pedido = url.searchParams.get("p");
  const id = [pedido, PADRAO].find((x) => x && lista.some((p) => p.id === x)) || lista[0]?.id;
  if (!id) return null;
  const PROJ = path.join(ROOT, id), OUT = path.join(PROJ, "painel");
  fs.mkdirSync(path.join(OUT, "quadros"), { recursive: true });
  return { id, PROJ, OUT, man: readJson(path.join(PROJ, "painel.json"), {}) };
}

// vídeos do projeto + versões entregues na raiz (manifesto.videosRaiz = prefixos; sem ele, nomes com o id), mais novos primeiro
function videos(c) {
  const pref = c.man.videosRaiz || [c.id];
  const principal = c.man.video ? path.resolve(c.PROJ, c.man.video) : null;
  const list = [];
  for (const dir of [ROOT, c.PROJ, path.join(c.PROJ, "versoes")]) {
    if (!fs.existsSync(dir)) continue;
    for (const n of fs.readdirSync(dir)) {
      // arquivos de trabalho (bruto, corte intermediário, recortes) não são versões para revisar
      if (!/\.(mp4|webm)$/i.test(n) || /^(tri\d|raw|tight|handclip|hand|person|video)(?=[._-]|$)/i.test(n) || /\.webm$/i.test(n)) continue;
      const p = path.join(dir, n);
      if (dir === ROOT && p !== principal && !pref.some((x) => n.toLowerCase().startsWith(x.toLowerCase()))) continue;
      const st = fs.statSync(p);
      list.push({ nome: n, caminho: rel(p), url: "/media/" + rel(p), mtime: st.mtimeMs, tamanho: st.size });
    }
  }
  return list.sort((a, b) => b.mtime - a.mtime);
}

// capas do projeto (<projeto>/capa/): quadro-* (tirado do vídeo), importada-* (enviada) e capa* (final feita pelo editor)
function capas(c) {
  const dir = path.join(c.PROJ, "capa");
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((n) => /\.(jpe?g|png|webp)$/i.test(n)).map((n) => {
    const p = path.join(dir, n), st = fs.statSync(p);
    // final = capa.jpg ou capa_v<N>.jpg; capa_grade-3x4.jpg (prévia do perfil) e capa_comp.png (trabalho) não contam
    const tipo = /^quadro-/.test(n) ? "quadro" : /^importada-/.test(n) ? "importada" : /^capa(_v\d+)?\.(jpe?g|png|webp)$/i.test(n) ? "final" : "outra";
    return { nome: n, tipo, caminho: rel(p), url: "/media/" + rel(p), mtime: st.mtimeMs, tamanho: st.size };
  }).sort((a, b) => b.mtime - a.mtime);
}

// ---------- Aplicar agora ----------
// Ajustes mecânicos aplicados direto pelo painel, sem passar pelo editor. O projeto declara no painel.json:
//   "aplicar":  { "audio": ["sfx","sfxK","musicaDb"], "video": ["legendas","cenas","zooms"] }   (o que pode)
//   "receitas": { "audio": [{ "cmd": "py finish.py" }], "video": [{ "cmd": "...", "cwd": "comp" }, ...] }
//   "dadosJs":  ["comp/public/painel_dados.js"]   (window.PAINEL = painel.json, lido pelas composições)
//   "entregas": ["../final.mp4"]                   (copiados para <projeto>/versoes/ antes de refazer)
// Cenas com "fixa": true dependem da filmagem e continuam indo para o editor.
const jobs = {};  // id do projeto -> { estado: rodando|ok|erro, etapa, log, inicio, fim, tipos }
function gravarDados(c, man, estado, tipos) {
  const vivos = (k) => (estado[k] || []).filter((x) => !x.del);
  if (tipos.includes("sfx")) {
    const cues = vivos("sfx").sort((a, b) => a.t - b.t).map((s) => [Math.round(s.t * 100) / 100, s.nome, Math.round(s.ganho * 1000) / 1000]);
    fs.writeFileSync(path.join(c.PROJ, "cues.json"), JSON.stringify(cues).replace(/\],\[/g, "],\n ["));
  }
  if (tipos.includes("sfxK")) man.sfxK = estado.globais.sfxK;
  if (tipos.includes("musicaDb")) man.musicaDb = estado.globais.musicaDb;
  if (tipos.includes("legendas")) {
    man.legendas = man.legendas || {};
    man.legendas.blocos = vivos("legendas").sort((a, b) => a.ini - b.ini)
      .map(({ id, ini, fim, texto, destaque, oculta }) => ({ id, ini, fim, texto, destaque: destaque || [], oculta: !!oculta }));
  }
  if (tipos.includes("cenas")) {
    const novas = Object.fromEntries(vivos("cenas").map((x) => [x.id, x]));
    man.cenas = (man.cenas || []).map((x) => (x.fixa || !novas[x.id] ? x : { ...x, ini: novas[x.id].ini, fim: novas[x.id].fim }));
  }
  if (tipos.includes("zooms")) man.zooms = vivos("zooms").sort((a, b) => a.t - b.t).map((z) => [z.t, z.escala]);
  // listas curtas (tempos, pontos de zoom, palavras) ficam numa linha só, como o editor escreve
  const txt = JSON.stringify(man, null, 1).replace(/\[\s+([^\[\]{}]*?)\s+\]/g, (_, a) => "[" + a.trim().split(/,\s*\n\s*/).join(", ") + "]");
  fs.writeFileSync(path.join(c.PROJ, "painel.json"), txt + "\n");
  for (const d of man.dadosJs || []) {
    const f = path.join(c.PROJ, d); fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, "window.PAINEL = " + JSON.stringify(man) + ";\n");
  }
}
function guardarVersoes(c, man) {
  const d = new Date(), z = (n) => String(n).padStart(2, "0");  // horário local (não UTC)
  const dir = path.join(c.PROJ, "versoes"), stamp = `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}`;
  for (const e of man.entregas || (man.video ? [man.video] : [])) {
    const f = path.resolve(c.PROJ, e); if (!fs.existsSync(f)) continue;
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(f, path.join(dir, path.basename(f).replace(/(\.[^.]+)$/, `_antes-${stamp}$1`)));
  }
}
function rodarReceita(c, passos, job) {
  const prox = (i) => {
    if (i >= passos.length) { job.estado = "ok"; job.fim = Date.now(); job.etapa = "pronto"; return; }
    const p = passos[i]; job.etapa = `${i + 1}/${passos.length} · ${p.rotulo || p.cmd}`;
    const ch = spawn(p.cmd, { cwd: path.resolve(c.PROJ, p.cwd || "."), shell: true, env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
    const add = (d) => { job.log = (job.log + d.toString()).replace(/\x1b\[[0-9;]*[A-Za-z]/g, "").slice(-6000); };
    ch.stdout.on("data", add); ch.stderr.on("data", add);
    ch.on("close", (code) => { if (code !== 0) { job.estado = "erro"; job.fim = Date.now(); job.etapa = `falhou em: ${p.rotulo || p.cmd}`; } else prox(i + 1); });
  };
  prox(0);
}

function pedidos(c) {
  return fs.readdirSync(c.OUT).filter((n) => /^pedido-\d+\.json$/.test(n)).sort();
}

// sons: os do projeto (sfxn/ ou sfx/) e, como reserva, a biblioteca comum (biblioteca/sfx)
const sfxDirs = (c) => [path.join(c.PROJ, "sfxn"), path.join(c.PROJ, "sfx"), path.join(ROOT, "biblioteca", "sfx")].filter((d) => fs.existsSync(d));
const sfxArquivo = (c, nome) => sfxDirs(c).map((d) => path.join(d, nome + ".wav")).find((f) => fs.existsSync(f));

function projeto(c) {
  const { PROJ, OUT, man } = c;
  return {
    id: c.id,
    projetos: projetos(),
    pasta: rel(PROJ),
    manifesto: man,
    palavras: readJson(path.join(PROJ, man.palavras || "words2.json"), []),
    cortes: readJson(path.join(PROJ, "keep.json"), []),
    sfx: readJson(path.join(PROJ, "cues.json"), []),
    sfxDisponiveis: [...new Set(sfxDirs(c).flatMap((d) => fs.readdirSync(d).filter((n) => n.endsWith(".wav")).map((n) => n.slice(0, -4))))].sort(),
    sfxUrl: `/api/sfx?p=${encodeURIComponent(c.id)}&n=`,
    fonteUrl: man.fonte ? "/media/" + rel(path.resolve(PROJ, man.fonte)) : null,
    videoPadrao: man.video ? rel(path.resolve(PROJ, man.video)) : null,
    masterUrl: fs.existsSync(path.join(PROJ, "master.mp4")) ? "/media/" + rel(path.join(PROJ, "master.mp4")) : null,
    videos: videos(c),
    ajustes: readJson(path.join(OUT, "ajustes.json")),
    status: readJson(path.join(OUT, "status.json"), { estado: "ocioso" }),
    pedidos: pedidos(c),
    capas: capas(c),
  };
}

function media(req, res, p, baixar = false) {
  if (!inside(p) || !fs.existsSync(p) || !fs.statSync(p).isFile()) return send(res, 404, { erro: "arquivo não encontrado" });
  const size = fs.statSync(p).size; const type = MIME[path.extname(p).toLowerCase()] || "application/octet-stream";
  // ?download=1: o arquivo original, inteiro, como anexo (sem recompressão)
  if (baixar) {
    res.writeHead(200, { "Content-Type": type, "Content-Length": size, "Cache-Control": "no-cache",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(p))}` });
    return fs.createReadStream(p).pipe(res);
  }
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || "");
  if (!m) { res.writeHead(200, { "Content-Type": type, "Content-Length": size, "Accept-Ranges": "bytes", "Cache-Control": "no-cache" }); return fs.createReadStream(p).pipe(res); }
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (start >= size) { res.writeHead(416, { "Content-Range": `bytes */${size}` }); return res.end(); }
  res.writeHead(206, { "Content-Type": type, "Content-Length": end - start + 1, "Content-Range": `bytes ${start}-${end}/${size}`, "Accept-Ranges": "bytes", "Cache-Control": "no-cache" });
  fs.createReadStream(p, { start, end }).pipe(res);
}

// Markdown do pedido: autoexplicativo, para a sessão de edição aplicar sem precisar deste chat
function pedidoMd(c, n, d) {
  const { PROJ, OUT } = c;
  const comp = c.man.composicao || "comp/src/index.html";
  const L = [];
  L.push(`# Pedido ${n} do painel de edição`, "", `Projeto: \`${rel(PROJ)}\` · vídeo revisado: \`${d.video || "?"}\` · enviado em ${new Date().toLocaleString("pt-BR")}`, "");
  const pj = rel(PROJ), st = rel(path.join(OUT, "status.json"));
  L.push("## Como aplicar (para o editor)", "",
    "Caminhos relativos à raiz do repositório. Detalhes em `docs/painel.md`.", "",
    "1. Leia este arquivo e o JSON irmão (`pedido-" + String(n).padStart(3, "0") + ".json`, mesmos dados, estruturados). Tempos em segundos do vídeo final, exceto **cortes**, que são do vídeo bruto (`" + pj + "/keep.json`).",
    "2. Grave `" + st + "` com `{\"estado\":\"aplicando\",\"pedido\":" + n + "}` ao começar.",
    "3. **Cortes / velocidade** mudaram → `keep.json` → `cut.py` → retranscreva → atualize os tempos de cenas, zooms, legendas e `cues.json` (tudo que vem depois do corte se desloca).",
    "4. **Legendas, cenas, zooms** → edite a composição (`" + pj + "/" + comp + "`), rode `build.mjs`, `lint` e `snapshot` nos tempos afetados e **olhe os prints**. As legendas saem de `words2.json` + regras; para mudança pontual, use uma tabela de exceções na composição.",
    "5. **SFX** → `cues.json` (e o multiplicador K, se mudou). Só SFX mudou? Não precisa re-renderizar: só o mix + loudness.",
    "6. **Feedback por quadro** → abra o print indicado (o retângulo marca a área). Interprete, aplique e, se algo for ambíguo, pergunte antes.",
    "7. Render → mix/loudness → QC (regras do CLAUDE.md). Atualize `" + pj + "/painel.json` (cenas, zooms, legendas) para refletir a nova versão.",
    "8. Grave `" + st + "` com `{\"estado\":\"pronto\",\"pedido\":" + n + ",\"video\":\"<caminho do novo mp4, relativo à raiz>\",\"resumo\":\"...\"}`.", "");
  if (d.globais?.length) { L.push("## Ajustes gerais", ""); d.globais.forEach((g) => L.push(`- ${g}`)); L.push(""); }
  const by = {};
  (d.mudancas || []).forEach((m) => (by[m.trilha] ||= []).push(m));
  for (const [t, ms] of Object.entries(by)) {
    L.push(`## ${t}`, "");
    ms.forEach((m) => L.push(`- **${m.rotulo}** — ${m.descricao}`));
    L.push("");
  }
  if (d.feedback?.length) {
    L.push("## Feedback por quadro", "");
    d.feedback.forEach((f) => {
      const tag = { gosto: "👍 GOSTO", nao_gosto: "👎 NÃO GOSTO", mudar: "✏️ MUDAR" }[f.tipo] || f.tipo;
      const quando = f.fim != null ? `${f.t.toFixed(2)}–${f.fim.toFixed(2)} s` : `${f.t.toFixed(2)} s`;
      const area = f.regiao ? ` · área x${Math.round(f.regiao.x * 100)}% y${Math.round(f.regiao.y * 100)}% (${Math.round(f.regiao.w * 100)}×${Math.round(f.regiao.h * 100)}%)` : "";
      L.push(`- **${quando}** ${tag}${area}: ${f.texto || "(sem texto)"}`);
      if (f.imagem) L.push(`  - print: \`${f.imagem}\``);
    });
    L.push("");
  }
  if (d.capa) {
    const cp = d.capa, origem = { quadro: `quadro tirado do vídeo em ${Number(cp.t || 0).toFixed(2)} s`, importar: "imagem importada", criar: "criar do zero" }[cp.modo] || cp.modo;
    L.push("## Capa", "",
      `- **Origem:** ${origem}${cp.imagem ? ` — \`${cp.imagem}\`` : ""}`,
      `- **Tratamento:** ${cp.tratamento === "limpar" ? "só limpar e enquadrar (manter a aparência)" : "tratar na estética da marca"}`,
      `- **Texto na capa:** ${cp.texto ? cp.texto.replace(/\n/g, " / ") : "(sem texto — decidir pela composição)"}`,
      ...(cp.notas ? [`- **Observações:** ${cp.notas}`] : []), "",
      "Como fazer: `docs/capa.md` (1080×1920, recorte 3:4 do perfil, estética do perfil). Salve a final em `" + rel(path.join(PROJ, "capa")) + "/capa.jpg` (+ `capa_grade-3x4.jpg`) — o painel mostra e baixa.", "");
  }
  if (!d.mudancas?.length && !d.feedback?.length && !d.globais?.length && !d.capa) L.push("_(pedido vazio)_");
  return L.join("\n");
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://x");
    const p = decodeURIComponent(url.pathname);
    if (req.method === "GET" && p === "/api/projetos") return send(res, 200, projetos());
    const c = p.startsWith("/api/") ? contexto(url) : null;
    if (p.startsWith("/api/") && !c) return send(res, 404, { erro: "nenhum projeto com painel.json ou master.mp4 na raiz" });
    const OUT = c?.OUT;
    if (req.method === "GET" && p === "/api/projeto") return send(res, 200, projeto(c));
    if (req.method === "GET" && p === "/api/sfx") {
      const f = sfxArquivo(c, String(url.searchParams.get("n") || "").replace(/\.wav$/i, "").replace(/[\\/]/g, ""));
      return f ? media(req, res, f) : send(res, 404, { erro: "som não encontrado" });
    }
    if (req.method === "GET" && p === "/api/status") return send(res, 200, { status: readJson(path.join(OUT, "status.json"), { estado: "ocioso" }), videos: videos(c), pedidos: pedidos(c), projetos: projetos(), capas: capas(c) });
    if (req.method === "PUT" && p === "/api/ajustes") {
      const d = JSON.parse(await body(req));
      fs.writeFileSync(path.join(OUT, "ajustes.json"), JSON.stringify(d, null, 1));
      return send(res, 200, { ok: true });
    }
    if (req.method === "POST" && p === "/api/quadro") {
      const { id, dataUrl } = JSON.parse(await body(req));
      if (!/^[\w-]+$/.test(id) || !/^data:image\/jpeg;base64,/.test(dataUrl)) return send(res, 400, { erro: "dados inválidos" });
      const f = path.join(OUT, "quadros", id + ".jpg");
      fs.writeFileSync(f, Buffer.from(dataUrl.split(",")[1], "base64"));
      return send(res, 200, { caminho: rel(f), url: "/media/" + rel(f) });
    }
    if (req.method === "GET" && p === "/api/aplicar") return send(res, 200, jobs[c.id] || { estado: "ocioso" });
    if (req.method === "POST" && p === "/api/aplicar") {
      if (jobs[c.id]?.estado === "rodando") return send(res, 409, { erro: "já tem uma aplicação rodando neste projeto" });
      const { estado, tipos } = JSON.parse(await body(req));
      const man = readJson(path.join(c.PROJ, "painel.json"), {}), pode = [...(man.aplicar?.audio || []), ...(man.aplicar?.video || [])];
      const validos = (tipos || []).filter((t) => pode.includes(t));
      if (!validos.length) return send(res, 400, { erro: "nada aplicável neste projeto" });
      const video = validos.some((t) => (man.aplicar?.video || []).includes(t));
      const passos = (video ? man.receitas?.video : man.receitas?.audio) || [];
      if (!passos.length) return send(res, 400, { erro: "o projeto não tem receita para isso" });
      gravarDados(c, man, estado, validos);
      guardarVersoes(c, man);
      const job = jobs[c.id] = { estado: "rodando", etapa: "começando", log: "", inicio: Date.now(), tipos: validos, video };
      rodarReceita(c, passos, job);
      return send(res, 200, job);
    }
    // capa: quadro do vídeo em resolução cheia (ffmpeg no tempo exato da versão escolhida), sem print de tela
    if (req.method === "POST" && p === "/api/capa/quadro") {
      const { video, t } = JSON.parse(await body(req));
      const src = path.resolve(ROOT, String(video || "")), tt = Number(t);
      if (!inside(src) || !fs.existsSync(src) || !(tt >= 0)) return send(res, 400, { erro: "vídeo ou tempo inválido" });
      const dir = path.join(c.PROJ, "capa"); fs.mkdirSync(dir, { recursive: true });
      const f = path.join(dir, `quadro-${tt.toFixed(2).replace(".", "_")}s.png`);
      const r = spawnSync("ffmpeg", ["-v", "error", "-y", "-ss", tt.toFixed(3), "-i", src, "-frames:v", "1", f]);
      if (r.status !== 0 || !fs.existsSync(f)) return send(res, 500, { erro: "não consegui extrair o quadro (ffmpeg)" });
      return send(res, 200, { caminho: rel(f), url: "/media/" + rel(f), capas: capas(c) });
    }
    // capa: imagem enviada pela pessoa
    if (req.method === "POST" && p === "/api/capa/importar") {
      const { nome, dataUrl } = JSON.parse(await body(req));
      const m = /^data:image\/(png|jpeg|webp);base64,/.exec(dataUrl || "");
      if (!m) return send(res, 400, { erro: "use PNG, JPG ou WEBP" });
      const buf = Buffer.from(dataUrl.split(",")[1], "base64");
      if (buf.length > 40 * 1024 * 1024) return send(res, 400, { erro: "imagem maior que 40 MB" });
      const dir = path.join(c.PROJ, "capa"); fs.mkdirSync(dir, { recursive: true });
      const base = String(nome || "imagem").replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "-").slice(0, 40) || "imagem";
      const f = path.join(dir, `importada-${Date.now()}-${base}.${m[1] === "jpeg" ? "jpg" : m[1]}`);
      fs.writeFileSync(f, buf);
      return send(res, 200, { caminho: rel(f), url: "/media/" + rel(f), capas: capas(c) });
    }
    if (req.method === "POST" && p === "/api/pedido") {
      const d = JSON.parse(await body(req));
      const n = pedidos(c).length + 1; const nn = String(n).padStart(3, "0");
      fs.writeFileSync(path.join(OUT, `pedido-${nn}.json`), JSON.stringify({ numero: n, enviadoEm: new Date().toISOString(), ...d }, null, 1));
      fs.writeFileSync(path.join(OUT, `pedido-${nn}.md`), pedidoMd(c, n, d));
      fs.writeFileSync(path.join(OUT, "status.json"), JSON.stringify({ estado: "pendente", pedido: n }, null, 1));
      return send(res, 200, { numero: n, arquivo: rel(path.join(OUT, `pedido-${nn}.md`)) });
    }
    if (req.method === "GET" && p.startsWith("/media/")) return media(req, res, path.resolve(ROOT, p.slice(7)), url.searchParams.get("download") === "1");
    if (req.method === "GET") {
      const f = path.resolve(HERE, "public", "." + (p === "/" ? "/index.html" : p));
      if (!f.startsWith(path.join(HERE, "public")) || !fs.existsSync(f)) return send(res, 404, "não encontrado", "text/plain; charset=utf-8");
      return send(res, 200, fs.readFileSync(f), MIME[path.extname(f)] || "application/octet-stream");
    }
    send(res, 405, { erro: "método não suportado" });
  } catch (e) {
    send(res, 500, { erro: String(e.message || e) });
  }
});
server.listen(PORT, "127.0.0.1", () => console.log(`Painel de edição: http://localhost:${PORT}  (projetos: ${projetos().map((p) => p.id).join(", ") || "nenhum ainda"})`));
