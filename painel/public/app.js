"use strict";
// Mesa de edição — timeline de ajustes finos + feedback por quadro. Tudo que muda vira um "pedido" que o editor aplica.

const $ = (s, r = document) => r.querySelector(s);
const FPS = 30, Q = 1 / FPS;
const r2 = (x) => Math.round(x * 100) / 100;
const snap = (x) => Math.round(x * FPS) / FPS;
const fmt = (t) => { t = Math.max(0, t || 0); const m = Math.floor(t / 60); return `${String(m).padStart(2, "0")}:${(t - m * 60).toFixed(2).padStart(5, "0")}`; };
const clone = (x) => JSON.parse(JSON.stringify(x));
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const hash = (s) => { let x = 0; for (let i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) | 0; return String(x); };
const clean = (w) => w.replace(/[.,!…?]+$/g, "");

// projeto escolhido (?p=<pasta>); sem ele, o servidor manda o mais recente
let PID = new URLSearchParams(location.search).get("p");
const api = (u, opt) => fetch(u + (PID ? (u.includes("?") ? "&" : "?") + "p=" + encodeURIComponent(PID) : ""), opt);
const LS = (k) => "painel." + (PID || "") + "." + k;

const vid = $("#vid");
let P;                 // dados do projeto vindos do servidor
let S, O, BASE;        // estado atual, estado de referência (último enviado) e hash dos arquivos de origem
let F = [];            // feedback por quadro
let hist = [];
let sel = null;        // { k: trilha, id }
let pps = 40;          // pixels por segundo na timeline
let DUR = 30;
let videoAtual = null; // caminho do vídeo escolhido (relativo à raiz)
let CAPA = null;       // pedido de capa em rascunho: { modo: quadro|importar|criar, t, imagem, url, texto, tratamento, notas, pendente }
let aplicando = false; // "Aplicar agora" em andamento neste projeto
let palavras = [];

const TRACKS = [
  { k: "cortes", nome: "Cortes", h: 34, cor: "--t-cortes" },
  { k: "cenas", nome: "Cenas", h: 34, cor: "--t-cenas" },
  { k: "zooms", nome: "Zoom", h: 26, cor: "--t-zoom" },
  { k: "legendas", nome: "Legendas", h: 34, cor: "--t-legendas" },
  { k: "palavras", nome: "Fala", h: 24, cor: "--t-fala" },
  { k: "sfx", nome: "Efeitos", h: 28, cor: "--t-sfx" },
  { k: "feedback", nome: "Comentários", h: 28, cor: "--t-fb" },
];
// trilhas visíveis (preferência) — esconder não apaga nada, só tira da tela
const trilhasVisiveis = () => TRACKS.filter((t) => !(PREFS.ocultas || []).includes(t.k));
const NOMES = { cortes: "Cortes", cenas: "Cenas", zooms: "Zooms", legendas: "Legendas", sfx: "SFX" };
const CAMPOS = { cortes: ["ini", "fim"], cenas: ["tipo", "ini", "fim", "notas"], zooms: ["t", "escala"], legendas: ["texto", "ini", "fim", "destaque", "oculta"], sfx: ["t", "nome", "ganho"] };
const NOMEF = { ini: "início", fim: "fim", tipo: "tipo", notas: "pedido", t: "tempo", escala: "escala", texto: "texto", destaque: "destaque", oculta: "oculta", nome: "som", ganho: "ganho" };
const TIPOS_CENA = ["pessoa falando", "cena só de texto", "tela dividida", "3D", "card", "texto atrás", "anotação", "faixa", "texto + janela", "outro"];

// ---------- dados ----------
function legendas(W, cfg) {
  const corr = cfg.correcoes || {}, HIDE = cfg.ocultar || [], max = cfg.maxPalavras || 3;
  const KEYS = new Set((cfg.destaque || []).map((s) => s.toLowerCase()));
  const words = W.map((w) => { const b = clean(w.w); return { w: corr[b] ? corr[b] + w.w.slice(b.length) : w.w, s: w.s, e: w.e }; });
  const hidden = (t) => HIDE.some(([a, b]) => t >= a - 0.01 && t < b);
  const chunks = []; let cur = null;
  words.forEach((w, i) => {
    if (hidden(w.s)) { cur = null; return; }
    const prev = words[i - 1];
    if (!cur || cur.words.length >= max || /[,.?!]$/.test(prev ? prev.w : "") || (prev && w.s - prev.e > 0.35)) { cur = { words: [] }; chunks.push(cur); }
    cur.words.push(w);
  });
  for (let i = 0; i < chunks.length - 1; i++) {
    const c = chunks[i], n = chunks[i + 1];
    if (n.words[0].s - c.words[0].s < 0.5 && c.words.length + n.words.length <= max + 1 && !HIDE.some(([h]) => h > c.words[0].s && h <= n.words[0].s)) {
      c.words = c.words.concat(n.words); chunks.splice(i + 1, 1); i--;
    }
  }
  return chunks.map((c, ci) => {
    const start = c.words[0].s, nxt = chunks[ci + 1];
    let end = c.words[c.words.length - 1].e + 0.5;
    if (nxt && nxt.words[0].s < end + 0.6) end = nxt.words[0].s;
    const hz = HIDE.find(([a]) => a > start); if (hz && end > hz[0]) end = hz[0];
    const ws = c.words.map((w) => clean(w.w));
    return { id: "l" + (ci + 1), ini: r2(Math.max(0, start - 0.04)), fim: r2(end), texto: ws.join(" "), destaque: ws.filter((w) => KEYS.has(w.toLowerCase())), oculta: false, palavras: c.words };
  });
}

function inicial() {
  const m = P.manifesto || {};
  return {
    globais: { velocidade: m.velocidade ?? 1.07, sfxK: m.sfxK ?? 2.8, musicaDb: m.musicaDb ?? null },
    cortes: (P.cortes || []).map(([ini, fim], i) => ({ id: "c" + (i + 1), ini, fim })),
    cenas: (m.cenas || []).map((c, i) => ({ id: c.id || "cena" + (i + 1), nome: c.nome || "", tipo: c.tipo || "", ini: c.ini, fim: c.fim, notas: "" })),
    zooms: (m.zooms || []).map(([t, e], i) => ({ id: "z" + (i + 1), t, escala: e })),
    // blocos salvos pelo "Aplicar agora" (legendas.blocos) mandam; sem eles, as regras automáticas
    legendas: m.legendas?.blocos ? m.legendas.blocos.map((b) => ({ ...b, destaque: b.destaque || [], oculta: !!b.oculta,
      palavras: palavras.filter((w) => w.s >= b.ini - 0.01 && w.s < b.fim) })) : legendas(P.palavras || [], m.legendas || {}),
    // cues.json = [[tempo, "som", ganho], ...]; linha fora do padrão é ignorada (e avisada) em vez de travar a mesa
    sfx: (Array.isArray(P.sfx) ? P.sfx : []).filter((c) => Array.isArray(c) && typeof c[0] === "number" && c[1])
      .map(([t, nome, ganho], i) => ({ id: "s" + (i + 1), t, nome, ganho: ganho ?? 0.1 })),
  };
}

// cortes no tempo do vídeo final (cumulativo, dividido pela velocidade)
function mapaCortes(st = S) {
  let t = 0; const sp = st.globais.velocidade;
  return st.cortes.map((c) => { if (c.del) return { c, a: t, b: t }; const d = (c.fim - c.ini) / sp; const r = { c, a: t, b: t + d }; t += d; return r; });
}

const find = (k, id) => (k === "feedback" ? F : S[k]).find((x) => x.id === id);
let nseq = 1;
const nid = (p) => { let id; do id = p + "n" + nseq++; while (["cortes", "cenas", "zooms", "legendas", "sfx"].some((k) => S[k].some((x) => x.id === id))); return id; };

// ---------- persistência ----------
let saveT;
function saveSoon() {
  clearTimeout(saveT);
  saveT = setTimeout(() => api("/api/ajustes", { method: "PUT", body: JSON.stringify({ base: BASE, estado: S, original: O, feedback: F, capa: CAPA }) }), 500);
  contar();
}
function pushUndo() { hist.push(JSON.stringify({ S, F })); if (hist.length > 120) hist.shift(); }
function undo() { const h = hist.pop(); if (!h) return toast("Nada para desfazer"); ({ S, F } = JSON.parse(h)); renderAll(); saveSoon(); }

// ---------- diferenças (o que vai no pedido) ----------
const eq = (a, b) => (typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 0.005 : JSON.stringify(a ?? null) === JSON.stringify(b ?? null));
const fv = (f, v) => (typeof v === "number" ? (f === "ganho" || f === "escala" ? v.toFixed(2) : v.toFixed(2) + " s") : Array.isArray(v) ? (v.length ? v.join(", ") : "nenhum") : typeof v === "boolean" ? (v ? "sim" : "não") : `"${v ?? ""}"`);
function rotulo(k, x) {
  if (k === "cortes") return `Trecho ${x.id} (bruto ${x.ini.toFixed(2)}–${x.fim.toFixed(2)} s)`;
  if (k === "cenas") return x.nome || x.id;
  if (k === "zooms") return `Zoom ${x.id} em ${x.t.toFixed(2)} s`;
  if (k === "legendas") return `Legenda "${x.texto}" (${x.ini.toFixed(2)} s)`;
  if (k === "sfx") return `SFX ${x.nome} em ${x.t.toFixed(2)} s`;
  return x.id;
}
function diff() {
  const out = [], globais = [], gk = [];
  for (const [f, n] of [["velocidade", "Velocidade da fala"], ["sfxK", "Volume geral dos SFX (K)"], ["musicaDb", "Volume da trilha (dB)"]])
    if (!eq(S.globais[f], O.globais[f])) { globais.push(`${n}: ${O.globais[f]} → ${S.globais[f]}`); gk.push(f); }
  for (const k of Object.keys(CAMPOS)) {
    const om = new Map(O[k].map((x) => [x.id, x]));
    for (const x of S[k]) {
      const o = om.get(x.id), base = { trilha: NOMES[k], k, id: x.id };
      if (!o) { if (!x.del) out.push({ ...base, rotulo: rotulo(k, x), descricao: "NOVO — " + CAMPOS[k].map((f) => `${NOMEF[f]} ${fv(f, x[f])}`).join(", ") }); continue; }
      if (x.del && !o.del) { out.push({ ...base, rotulo: rotulo(k, o), descricao: "REMOVER" }); continue; }
      if (!x.del && o.del) { out.push({ ...base, rotulo: rotulo(k, x), descricao: "RESTAURAR" }); continue; }
      const ch = CAMPOS[k].filter((f) => !eq(x[f], o[f]));
      if (ch.length) out.push({ ...base, rotulo: rotulo(k, o), descricao: ch.map((f) => `${NOMEF[f]}: ${fv(f, o[f])} → ${fv(f, x[f])}`).join("; "), de: Object.fromEntries(ch.map((f) => [f, o[f]])), para: Object.fromEntries(ch.map((f) => [f, x[f]])) });
    }
  }
  const ord = (st) => st.cortes.filter((c) => !c.del && O.cortes.some((o) => o.id === c.id)).map((c) => c.id).join(",");
  if (ord(S) !== ord(O)) out.push({ trilha: NOMES.cortes, k: "cortes", id: "ordem", rotulo: "Ordem dos trechos", descricao: `${ord(O)} → ${ord(S)}` });
  return { mudancas: out, globais, gk };
}

// o que dá para aplicar já (receita do projeto) e o que continua indo para o editor
function separar() {
  const d = diff(), m = P.manifesto || {}, pode = new Set([...(m.aplicar?.audio || []), ...(m.aplicar?.video || [])]);
  const fixa = new Set((m.cenas || []).filter((c) => c.fixa).map((c) => c.id));
  const agora = [], editor = [], tipos = new Set();
  for (const x of d.mudancas) {
    let ok = pode.has(x.k);
    if (ok && x.k === "cenas") { const s = S.cenas.find((c) => c.id === x.id); ok = !fixa.has(x.id) && O.cenas.some((c) => c.id === x.id) && !s?.del; }
    (ok ? agora : editor).push(x); if (ok) tipos.add(x.k);
  }
  d.gk.forEach((f, i) => { const item = { trilha: "Geral", rotulo: d.globais[i], descricao: "" }; if (pode.has(f)) { agora.push(item); tipos.add(f); } else editor.push(item); });
  const video = [...tipos].some((t) => (m.aplicar?.video || []).includes(t));
  return { agora, editor, tipos: [...tipos], video };
}
const isMod = (k, x) => { const o = O[k].find((y) => y.id === x.id); return !o || CAMPOS[k].some((f) => !eq(x[f], o[f])) || !!x.del !== !!o.del; };
function contar() {
  const d = diff(); const n = d.mudancas.length + d.globais.length + F.filter((f) => !f.enviado).length + (CAPA?.pendente ? 1 : 0);
  $("#nPend").textContent = n; $("#nFb").textContent = F.filter((f) => !f.enviado).length;
  const sp = separar(), temReceita = !!(P.manifesto?.aplicar);
  $("#nApl").textContent = sp.agora.length;
  $("#btnAplicar").disabled = !temReceita || !sp.agora.length || aplicando;
  $("#btnAplicar").title = !temReceita ? "Este projeto ainda não tem aplicação automática — os ajustes vão para o editor"
    : "Aplica na hora os ajustes mecânicos (SFX, volume, legendas, cenas, zooms). O resto continua indo para o editor.";
  if ($("#tab-pedido").classList.contains("on")) renderPedido();
}

// ---------- timeline ----------
const tlScroll = $("#tlScroll"), tlInner = $("#tlInner"), tracksEl = $("#tracks");
function renderTL() {
  tlInner.style.width = Math.ceil(DUR * pps + 60) + "px";
  const step = pps >= 30 ? 1 : pps >= 12 ? 2 : 5;
  let rh = ""; for (let t = 0; t <= DUR + 0.001; t += step) rh += `<i style="left:${t * pps}px"><b>${t}s</b></i>`;
  $("#ruler").innerHTML = rh;
  const vis = trilhasVisiveis();
  $("#tlLabels").innerHTML = vis.map((t) => `<div style="height:${t.h}px"><i style="background:var(${t.cor})"></i>${t.nome}</div>`).join("");
  tracksEl.innerHTML = "";
  for (const t of vis) {
    const tr = document.createElement("div"); tr.className = "trk"; tr.style.height = t.h + "px"; tr.dataset.k = t.k;
    tr.innerHTML = trackHtml(t.k); tracksEl.appendChild(tr);
  }
  renderPlayhead();
}
const isSel = (k, id) => sel && sel.k === k && sel.id === id;
function blk(k, x, a, b, cls, txt, handles = true) {
  const w = Math.max(6, (b - a) * pps);
  return `<div class="blk ${cls}${isSel(k, x.id) ? " sel" : ""}${k !== "feedback" && isMod(k, x) ? " mod" : ""}${x.del ? " del" : ""}" data-k="${k}" data-id="${x.id}" style="left:${a * pps}px;width:${w}px" title="${esc(txt)}">${handles ? '<span class="h l"></span>' : ""}${esc(txt)}${handles ? '<span class="h r"></span>' : ""}</div>`;
}
function trackHtml(k) {
  if (k === "cortes") return mapaCortes().map(({ c, a, b }) => blk(k, c, a, b, "c", `${c.id} · ${(c.fim - c.ini).toFixed(2)} s`)).join("");
  if (k === "cenas") return S.cenas.map((c) => blk(k, c, c.ini, c.fim, "cn", c.nome || c.tipo)).join("");
  if (k === "legendas") return S.legendas.map((l) => blk(k, l, l.ini, l.fim, l.oculta ? "oc" : "lg", l.texto)).join("");
  if (k === "palavras") return palavras.map((w, i) => `<div class="wd" data-i="${i}" style="left:${w.s * pps}px;width:${Math.max(2, (w.e - w.s) * pps)}px" title="${esc(w.w)} · ${w.s.toFixed(2)} s">${esc(w.w)}</div>`).join("");
  if (k === "zooms") return S.zooms.map((z) => `<div class="mk zm${isSel(k, z.id) ? " sel" : ""}${z.del ? " del" : ""}" data-k="zooms" data-id="${z.id}" style="left:${z.t * pps}px" title="zoom ${z.escala} em ${z.t.toFixed(2)} s"></div>`).join("");
  if (k === "sfx") return S.sfx.map((s) => `<div class="mk sfx${isSel(k, s.id) ? " sel" : ""}${s.del ? " del" : ""}" data-k="sfx" data-id="${s.id}" style="left:${s.t * pps}px" title="${esc(s.nome)} · ganho ${s.ganho}">${pps > 50 ? `<span class="lb">${esc(s.nome)}</span>` : ""}</div>`).join("");
  if (k === "feedback") return F.map((f) => (f.fim != null ? `<div class="fbr" style="left:${f.t * pps}px;width:${(f.fim - f.t) * pps}px"></div>` : "") + `<div class="mk fb ${f.tipo}${isSel(k, f.id) ? " sel" : ""}" data-k="feedback" data-id="${f.id}" style="left:${f.t * pps}px;${f.enviado ? "opacity:.35" : ""}" title="${esc(f.texto)}"></div>`).join("");
  return "";
}
function renderPlayhead() {
  const x = vid.currentTime * pps; $("#playhead").style.left = x + "px"; $("#phTag").textContent = fmt(vid.currentTime);
  if (!vid.paused && (x < tlScroll.scrollLeft + 20 || x > tlScroll.scrollLeft + tlScroll.clientWidth - 40)) tlScroll.scrollLeft = x - 80;
}

// arrastar blocos e marcadores
let drag = null;
tracksEl.addEventListener("mousedown", (e) => {
  const wd = e.target.closest(".wd"); if (wd) { seek(palavras[+wd.dataset.i].s); return; }
  const el = e.target.closest(".blk,.mk");
  if (!el) { scrubStart(e); return; }
  const k = el.dataset.k, id = el.dataset.id, x = find(k, id); if (!x) return;
  const mode = e.target.classList.contains("l") ? "l" : e.target.classList.contains("r") ? "r" : "move";
  drag = { k, id, mode, x0: e.clientX, v: clone(x), moved: false };
  e.preventDefault();
});
window.addEventListener("mousemove", (e) => {
  if (scrub) { seekX(e.clientX); return; }
  if (!drag) return;
  const dx = e.clientX - drag.x0; if (!drag.moved && Math.abs(dx) < 3) return;
  if (!drag.moved) { if (drag.k === "feedback") return; pushUndo(); drag.moved = true; }
  const x = find(drag.k, drag.id), v = drag.v, dt = dx / pps;
  if (drag.k === "cortes") {
    const sp = S.globais.velocidade;
    if (drag.mode === "l") x.ini = r2(Math.max(0, Math.min(v.fim - 0.1, snap(v.ini + dt * sp))));
    if (drag.mode === "r") x.fim = r2(Math.max(v.ini + 0.1, snap(v.fim + dt * sp)));
  } else if (drag.k === "cenas" || drag.k === "legendas") {
    if (drag.mode === "move") { const d = snap(dt); x.ini = r2(Math.max(0, v.ini + d)); x.fim = r2(x.ini + (v.fim - v.ini)); }
    if (drag.mode === "l") x.ini = r2(Math.max(0, Math.min(v.fim - 0.1, snap(v.ini + dt))));
    if (drag.mode === "r") x.fim = r2(Math.max(v.ini + 0.1, snap(v.fim + dt)));
  } else { x.t = r2(Math.max(0, snap(v.t + dt))); }
  renderTL(); renderInspector();
});
window.addEventListener("mouseup", () => {
  scrub = false;
  if (!drag) return;
  const d = drag; drag = null;
  if (d.moved) { saveSoon(); return; }
  select(d.k, d.id, true);
});
let scrub = false;
function seekX(cx) { const r = tlInner.getBoundingClientRect(); seek(Math.max(0, Math.min(DUR, (cx - r.left) / pps))); }
function scrubStart(e) { scrub = true; seekX(e.clientX); e.preventDefault(); }
$("#ruler").addEventListener("mousedown", scrubStart);
tlScroll.addEventListener("wheel", (e) => { if (!e.ctrlKey) return; e.preventDefault(); zoomTL(e.deltaY < 0 ? 1.25 : 0.8); }, { passive: false });
function zoomTL(f) { const c = vid.currentTime; pps = Math.max(8, Math.min(400, pps * f)); renderTL(); tlScroll.scrollLeft = c * pps - tlScroll.clientWidth / 2; syncZoom(); }
// controle deslizante: 8–400 px/s em escala logarítmica
const syncZoom = () => { $("#tlZoom").value = Math.round((100 * Math.log(pps / 8)) / Math.log(50)); };
$("#tlZoom").addEventListener("input", (e) => { const alvo = 8 * Math.pow(50, +e.target.value / 100); zoomTL(alvo / pps); });

function select(k, id, doSeek) {
  sel = { k, id }; const x = find(k, id);
  if (doSeek && x) seek(k === "cortes" ? mapaCortes().find((m) => m.c.id === id).a : x.ini ?? x.t);
  showTab(k === "feedback" ? "feedback" : "editar");
  renderTL(); renderInspector();
}

// ---------- player ----------
function seek(t) { vid.currentTime = Math.max(0, Math.min(DUR, t)); renderPlayhead(); tick(); }
function togglePlay() { ensureAudioIfLive(); if (vid.paused) vid.play(); else vid.pause(); }
$("#bPlay").onclick = togglePlay;
$("#bPrev").onclick = () => { vid.pause(); seek(snap(vid.currentTime) - Q); };
$("#bNext").onclick = () => { vid.pause(); seek(snap(vid.currentTime) + Q); };
vid.addEventListener("click", togglePlay);
vid.addEventListener("play", () => $("#bPlay").classList.add("tocando"));
vid.addEventListener("pause", () => $("#bPlay").classList.remove("tocando"));
vid.addEventListener("loadedmetadata", () => { if (vid.duration && vid.duration > DUR - 0.05) { DUR = Math.max(DUR, vid.duration); renderTL(); } });
vid.addEventListener("seeking", () => (lastT = vid.currentTime));
function tick() {
  const t = vid.currentTime;
  $("#tc").innerHTML = `<b>${fmt(t)}</b> <small>de ${fmt(DUR)} · quadro ${Math.round(t * FPS)}</small>`;
  renderPlayhead(); renderRegioes();
  if (sfxLive && !vid.paused) { if (t > lastT && t - lastT < 0.5) S.sfx.forEach((s) => { if (!s.del && s.t > lastT && s.t <= t) playSfx(s.nome, s.ganho * S.globais.sfxK); }); lastT = t; }
}
(function loop() { if (!vid.paused) tick(); requestAnimationFrame(loop); })();

function trocarVideo(url, manterTempo = true) {
  const t = vid.currentTime, tocando = !vid.paused;
  vid.src = url;
  vid.addEventListener("loadedmetadata", () => { if (manterTempo) vid.currentTime = t; if (tocando) vid.play(); tick(); }, { once: true });
}
$("#versao").onchange = (e) => { videoAtual = e.target.value; if (!sfxLive) trocarVideo("/media/" + videoAtual); };

// ---------- prévia de SFX ao vivo (master só com voz + SFX do painel) ----------
let actx, sfxLive = false, lastT = 0; const bufs = {};
async function ensureAudio() {
  if (!actx) { actx = new AudioContext(); actx.createMediaElementSource(vid).connect(actx.destination); }
  if (actx.state === "suspended") await actx.resume();
}
function ensureAudioIfLive() { if (actx || sfxLive) ensureAudio(); }
function buf(nome) { return (bufs[nome] ||= fetch(P.sfxUrl + nome + ".wav").then((r) => r.arrayBuffer()).then((b) => actx.decodeAudioData(b))); }
async function playSfx(nome, g) {
  await ensureAudio(); const b = await buf(nome).catch(() => null); if (!b) return toast("Não achei o som " + nome);
  const s = actx.createBufferSource(); s.buffer = b; const gn = actx.createGain(); gn.gain.value = g; s.connect(gn).connect(actx.destination); s.start();
}
$("#sfxLive").onchange = async (e) => {
  sfxLive = e.target.checked;
  if (sfxLive && !P.masterUrl) { e.target.checked = sfxLive = false; return toast("Não achei master.mp4 (vídeo só com a voz) na pasta do projeto"); }
  await ensureAudio();
  trocarVideo(sfxLive ? P.masterUrl : "/media/" + videoAtual);
  toast(sfxLive ? "Prévia SFX: tocando o master (só voz) + os SFX como estão no painel" : "Voltando para a versão escolhida");
};

// ---------- feedback por quadro ----------
const draw = $("#draw"), screen = $("#screen");
let marcando = null;
function vidRect() { return { x: vid.offsetLeft, y: vid.offsetTop, w: vid.offsetWidth, h: vid.offsetHeight }; }
function place(el) { const r = vidRect(); Object.assign(el.style, { left: r.x + "px", top: r.y + "px", width: r.w + "px", height: r.h + "px" }); return r; }
function startMark() {
  if (!vid.videoWidth) return;
  vid.pause(); const r = place(draw); draw.width = r.w; draw.height = r.h;
  draw.classList.add("on"); $("#drawHint").hidden = false; marcando = { a: null, b: null };
  draw.getContext("2d").clearRect(0, 0, r.w, r.h);
}
function stopMark() { draw.classList.remove("on"); $("#drawHint").hidden = true; marcando = null; draw.getContext("2d").clearRect(0, 0, draw.width, draw.height); }
draw.addEventListener("mousedown", (e) => { if (!marcando) return; marcando.a = [e.offsetX, e.offsetY]; marcando.b = null; });
draw.addEventListener("mousemove", (e) => {
  if (!marcando?.a || !(e.buttons & 1)) return; marcando.b = [e.offsetX, e.offsetY];
  const c = draw.getContext("2d"); c.clearRect(0, 0, draw.width, draw.height);
  c.strokeStyle = "#ff7a5c"; c.lineWidth = 2; c.setLineDash([6, 4]);
  c.strokeRect(marcando.a[0], marcando.a[1], marcando.b[0] - marcando.a[0], marcando.b[1] - marcando.a[1]);
});
draw.addEventListener("mouseup", () => {
  if (!marcando?.a) return;
  const { a, b } = marcando;
  if (!b || Math.abs(b[0] - a[0]) < 8 || Math.abs(b[1] - a[1]) < 8) { finishMark(null); return; }
  finishMark({ x: Math.min(a[0], b[0]) / draw.width, y: Math.min(a[1], b[1]) / draw.height, w: Math.abs(b[0] - a[0]) / draw.width, h: Math.abs(b[1] - a[1]) / draw.height });
});
async function finishMark(regiao) {
  stopMark();
  const t = r2(vid.currentTime), id = "q" + Date.now();
  const cv = document.createElement("canvas"); cv.width = 540; cv.height = 960; const c = cv.getContext("2d");
  c.drawImage(vid, 0, 0, 540, 960);
  if (regiao) { c.strokeStyle = "#ff7a5c"; c.lineWidth = 5; c.setLineDash([14, 8]); c.strokeRect(regiao.x * 540, regiao.y * 960, regiao.w * 540, regiao.h * 960); }
  c.setLineDash([]); c.fillStyle = "rgba(0,0,0,.65)"; c.fillRect(0, 0, 170, 40); c.fillStyle = "#fff"; c.font = "bold 22px system-ui"; c.fillText(fmt(t) + " s", 12, 28);
  let img = {};
  try { img = await (await api("/api/quadro", { method: "POST", body: JSON.stringify({ id, dataUrl: cv.toDataURL("image/jpeg", 0.86) }) })).json(); } catch { toast("Não consegui salvar o print — o comentário fica sem imagem"); }
  pushUndo();
  F.push({ id, t, fim: null, tipo: "mudar", texto: "", regiao: regiao ? Object.fromEntries(Object.entries(regiao).map(([k, v]) => [k, Math.round(v * 1000) / 1000])) : null, imagem: img.caminho || null, url: img.url || null, video: videoAtual });
  F.sort((x, y) => x.t - y.t);
  saveSoon(); select("feedback", id, false);
  setTimeout(() => $("#fbTexto")?.focus(), 30);
}
$("#bMark").onclick = startMark;

// ---------- tela cheia e download ----------
// expande o palco para a janela inteira (funciona em qualquer navegador, inclusive o do app) e,
// quando o navegador permite, entra também em tela cheia de verdade
function setFull(on) {
  document.body.classList.toggle("expandido", on);
  $("#bFull .lbl").textContent = on ? "Sair da tela cheia" : "Tela cheia";
  if (on && !document.fullscreenElement) $("#stage").requestFullscreen?.().catch(() => {});
  if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  requestAnimationFrame(fitVideo);
}
const toggleFull = () => setFull(!document.body.classList.contains("expandido"));
$("#bFull").onclick = toggleFull;
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && document.body.classList.contains("expandido")) setFull(false); });
// baixa o arquivo como está no disco (MP4 final, 1080x1920, áudio masterizado) — sem recompressão
function baixar(caminho) {
  const a = document.createElement("a");
  a.href = "/media/" + caminho + "?download=1"; a.download = caminho.split("/").pop();
  document.body.appendChild(a); a.click(); a.remove();
  toast("Baixando " + a.download);
}
$("#bBaixar").onclick = () => { if (!videoAtual) return toast("Nenhum vídeo escolhido"); baixar(videoAtual); };
function renderRegioes() {
  const box = $("#regioes"); place(box); const t = vid.currentTime;
  box.innerHTML = F.filter((f) => f.regiao && !f.enviado && (f.fim != null ? t >= f.t - 0.05 && t <= f.fim : Math.abs(t - f.t) < 0.25))
    .map((f) => `<div class="rg" style="left:${f.regiao.x * 100}%;top:${f.regiao.y * 100}%;width:${f.regiao.w * 100}%;height:${f.regiao.h * 100}%"><span>${esc(f.texto || "…")}</span></div>`).join("");
}
// o vídeo ocupa o maior 9:16 que cabe no palco (o overlay de marcação usa o mesmo retângulo)
function fitVideo() {
  const W = screen.clientWidth, H = screen.clientHeight, ar = (vid.videoWidth || 9) / (vid.videoHeight || 16);
  const h = Math.min(H, W / ar), w = h * ar;
  Object.assign(vid.style, { width: w + "px", height: h + "px", left: (W - w) / 2 + "px", top: (H - h) / 2 + "px" });
  Object.assign($("#seguras").style, { width: w + "px", height: h + "px", left: (W - w) / 2 + "px", top: (H - h) / 2 + "px" });
  renderRegioes();
}
new ResizeObserver(fitVideo).observe(screen);
vid.addEventListener("loadedmetadata", fitVideo);

// ---------- abas ----------
document.querySelectorAll("#tabs button").forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
function showTab(n) {
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === n));
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("on", t.id === "tab-" + n));
  if (n === "pedido") renderPedido(); if (n === "feedback") renderFeedback(); if (n === "geral") renderGeral(); if (n === "capa") renderCapa();
}

// ---------- inspetor ----------
function num(f, v, step = 0.01) { return `<input type="number" data-f="${f}" value="${v}" step="${step}" />`; }
function nud(f) { return `<span class="nud"><button data-n="${f}:-0.1">−0,1</button><button data-n="${f}:-q">−1q</button><button data-n="${f}:q">+1q</button><button data-n="${f}:0.1">+0,1</button></span>`; }
function renderInspector() {
  const el = $("#tab-editar");
  if (!sel || sel.k === "feedback") { el.innerHTML = vazio(); if (sel?.k === "feedback") renderFeedback(); return; }
  const k = sel.k, x = find(k, sel.id); if (!x) { el.innerHTML = vazio(); return; }
  const o = O[k].find((y) => y.id === x.id);
  const ch = (f) => (o && !eq(x[f], o[f]) ? ` <span class="changed" title="era ${esc(fv(f, o[f]))}">●</span>` : "");
  let H = "";
  const rodape = `<div class="row" style="margin-top:14px">${x.del ? '<button data-a="restaurar">Restaurar</button>' : '<button class="danger" data-a="excluir">Excluir</button>'}${o ? '<button data-a="reverter">Desfazer mudanças deste item</button>' : ""}</div>`;
  if (k === "cortes") {
    const m = mapaCortes().find((y) => y.c.id === x.id), i = S.cortes.indexOf(x);
    H = `<h3>Trecho ${x.id}</h3><div class="hint">Tempos do vídeo <b>bruto</b>. No final ocupa ${m.a.toFixed(2)}–${m.b.toFixed(2)} s (prévia: o vídeo só muda depois que o editor aplicar).</div>
      ${P.fonteUrl ? `<video id="rawv" class="rawv" src="${P.fonteUrl}" preload="auto"></video>
      <div class="row"><button data-a="ouvirIni">▶ ouvir entrada</button><button data-a="ouvirFim">▶ ouvir saída</button><button data-a="ouvirTudo">▶ trecho</button></div>` : ""}
      <div class="row"><label>Entrada${ch("ini")}</label>${num("ini", x.ini)}${nud("ini")}</div>
      <div class="row"><label>Saída${ch("fim")}</label>${num("fim", x.fim)}${nud("fim")}</div>
      <div class="row"><label>Ordem</label><button data-a="subir" ${i === 0 ? "disabled" : ""}>↑ antes</button><button data-a="descer" ${i === S.cortes.length - 1 ? "disabled" : ""}>↓ depois</button></div>
      <h4>Fala neste trecho</h4><div class="words">${falaDoCorte(x).map((w) => `<span data-raw="${w.raw}">${esc(w.w)}</span>`).join(" ") || "—"}</div>`;
  } else if (k === "cenas") {
    H = `<h3>${esc(x.nome || "Cena")}</h3>
      <div class="row"><label>Tipo${ch("tipo")}</label><select data-f="tipo">${[...new Set([x.tipo, ...TIPOS_CENA])].filter(Boolean).map((t) => `<option ${t === x.tipo ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></div>
      <div class="row"><label>Início${ch("ini")}</label>${num("ini", x.ini)}${nud("ini")}</div>
      <div class="row"><label>Fim${ch("fim")}</label>${num("fim", x.fim)}${nud("fim")}</div>
      <h4>O que mudar nesta cena${ch("notas")}</h4><textarea data-f="notas" placeholder="Ex.: troca o post-it por um card de vidro; entra 2 quadros antes; texto maior">${esc(x.notas)}</textarea>`;
  } else if (k === "legendas") {
    H = `<h3>Legenda</h3>
      <div class="row"><label>Texto${ch("texto")}</label><input type="text" data-f="texto" value="${esc(x.texto)}" style="flex:1" /></div>
      <h4>Palavra de destaque${ch("destaque")} <span class="muted" style="text-transform:none">(clique para ligar/desligar)</span></h4>
      <div class="chips">${x.texto.split(/\s+/).filter(Boolean).map((w) => `<span class="chip${x.destaque.includes(w) ? " k" : ""}" data-w="${esc(w)}">${esc(w)}</span>`).join("")}</div>
      <div class="row"><label>Entra${ch("ini")}</label>${num("ini", x.ini)}${nud("ini")}</div>
      <div class="row"><label>Sai${ch("fim")}</label>${num("fim", x.fim)}${nud("fim")}</div>
      <div class="row"><label>Oculta${ch("oculta")}</label><input type="checkbox" data-f="oculta" ${x.oculta ? "checked" : ""} /> <span class="muted">não mostrar esta legenda</span></div>
      <div class="row"><button data-a="dividir">Dividir no cursor</button><button data-a="juntar">Juntar com a próxima</button></div>
      <h4>Aplicar a todos</h4>
      <div class="row"><button data-a="destaqueTodas" ${x.destaque.length ? "" : "disabled"}>Destacar ${x.destaque.length ? `"${esc(x.destaque.join('", "'))}"` : "(escolha uma palavra)"} em todas as legendas</button></div>`;
  } else if (k === "zooms") {
    H = `<h3>Zoom (punch-in)</h3><div class="hint">Escala 1,00 = enquadramento normal. O zoom entra com um "soco" curto nesse tempo.</div>
      <div class="row"><label>Tempo${ch("t")}</label>${num("t", x.t)}${nud("t")}</div>
      <div class="row"><label>Escala${ch("escala")}</label>${num("escala", x.escala)}<span class="nud"><button data-n="escala:-0.02">−</button><button data-n="escala:0.02">+</button></span></div>
      <h4>Aplicar a todos</h4>
      <div class="row"><button data-a="todosEscalaPunch" ${x.escala === 1 ? "disabled" : ""}>Escala ${x.escala.toFixed(2)} → todos os zooms de aproximação</button></div>
      <div class="hint">Os zooms em 1,00 (volta ao normal) ficam como estão.</div>`;
  } else if (k === "sfx") {
    H = `<h3>Efeito sonoro</h3>
      <div class="row"><label>Som${ch("nome")}</label><select data-f="nome">${[...new Set([x.nome, ...P.sfxDisponiveis])].map((n) => `<option ${n === x.nome ? "selected" : ""}>${esc(n)}</option>`).join("")}</select><button data-a="ouvirSfx">▶ ouvir</button></div>
      <div class="row"><label>Tempo${ch("t")}</label>${num("t", x.t)}${nud("t")}</div>
      <div class="row"><label>Ganho${ch("ganho")}</label><input type="range" data-f="ganho" min="0" max="${Math.max(0.5, Math.ceil(Math.max(...O.sfx.map((s) => s.ganho), x.ganho) * 15) / 10)}" step="0.01" value="${x.ganho}" style="flex:1" /><span class="mono">${x.ganho.toFixed(2)}</span></div>
      <div class="hint">Volume final = ganho × K (${S.globais.sfxK}). Ligue <b>Prévia SFX</b> embaixo do vídeo para ouvir no contexto.</div>
      <h4>Aplicar a todos</h4>
      <div class="row"><button data-a="todosGanhoMesmo">Ganho ${x.ganho.toFixed(2)} → todos os "${esc(x.nome)}"</button></div>
      <div class="row"><button data-a="todosGanho">Ganho ${x.ganho.toFixed(2)} → todos os SFX</button></div>
      ${O.sfx.find((o) => o.id === x.id && o.nome !== x.nome) ? `<div class="row"><button data-a="todosSom">Trocar todos os "${esc(O.sfx.find((o) => o.id === x.id).nome)}" por "${esc(x.nome)}"</button></div>` : ""}`;
  }
  el.innerHTML = H + rodape;
}
function vazio() {
  const aplica = !!P?.manifesto?.aplicar;
  return `<div class="vazio">
    <div><h3>Escolha algo na timeline</h3><p class="hint">Clique num bloco ou marcador para ajustar aqui. Arraste o meio para mover e as bordas para aparar.</p></div>
    <ol class="passos">
      <li><span>Assista e pause onde quiser mudar. <kbd>F</kbd> marca o quadro com um comentário.</span></li>
      <li><span>Ajuste os blocos na timeline — tudo fica salvo sozinho, e <kbd>Ctrl</kbd> <kbd>Z</kbd> desfaz.</span></li>
      <li><span>${aplica ? "<b>Aplicar agora</b> refaz na hora o que é mecânico; o resto vai em <b>Enviar para o editor</b>." : "<b>Enviar para o editor</b> manda tudo de uma vez para eu aplicar."}</span></li>
    </ol>
    <div><h4>O que cada cor significa</h4><div class="legenda">${TRACKS.map((t) => `<span><i style="background:var(${t.cor})"></i>${t.nome}</span>`).join("")}</div></div>
    <p class="hint">Todos os atalhos: tecla <kbd>?</kbd>. Cores, tamanho e layout: botão de engrenagem no topo.</p>
  </div>`;
}
function falaDoCorte(c) {
  const m = mapaCortes(O).find((y) => y.c.id === c.id); if (!m) return [];
  const sp = O.globais.velocidade;
  return palavras.filter((w) => w.s >= m.a - 0.01 && w.s < m.b).map((w) => ({ w: w.w, raw: r2(m.c.ini + (w.s - m.a) * sp) }));
}

const ins = $("#tab-editar");
ins.addEventListener("change", (e) => {
  const f = e.target.dataset.f; if (!f || !sel) return;
  const x = find(sel.k, sel.id); pushUndo();
  let v = e.target.type === "checkbox" ? e.target.checked : e.target.type === "number" || e.target.type === "range" ? r2(+e.target.value) : e.target.value;
  x[f] = v;
  if (f === "texto") x.destaque = x.destaque.filter((w) => v.split(/\s+/).includes(w));
  saveSoon(); renderTL(); renderInspector();
});
ins.addEventListener("input", (e) => { if (e.target.type === "range") e.target.nextElementSibling.textContent = (+e.target.value).toFixed(2); });
ins.addEventListener("click", (e) => {
  if (!sel) return; const x = find(sel.k, sel.id); const t = e.target;
  if (t.dataset.n) {
    const [f, d] = t.dataset.n.split(":"); pushUndo();
    x[f] = r2(Math.max(0, x[f] + (d === "q" ? Q : d === "-q" ? -Q : +d)));
    saveSoon(); renderTL(); renderInspector(); if (f !== "escala" && sel.k !== "cortes") seek(x[f]); return;
  }
  if (t.dataset.w != null && sel.k === "legendas") { pushUndo(); const w = t.dataset.w; x.destaque = x.destaque.includes(w) ? x.destaque.filter((y) => y !== w) : [...x.destaque, w]; saveSoon(); renderTL(); renderInspector(); return; }
  if (t.dataset.raw != null) { const rv = $("#rawv"); if (rv) { rv.currentTime = +t.dataset.raw; rv.play(); stopRawAt(+t.dataset.raw + 1.2); } return; }
  const a = t.dataset.a; if (!a) return;
  const rv = $("#rawv");
  if (a === "ouvirIni" && rv) { rv.currentTime = Math.max(0, x.ini - 0.8); rv.play(); stopRawAt(x.ini + 1.2); return; }
  if (a === "ouvirFim" && rv) { rv.currentTime = Math.max(0, x.fim - 1.2); rv.play(); stopRawAt(x.fim + 0.8); return; }
  if (a === "ouvirTudo" && rv) { rv.currentTime = x.ini; rv.play(); stopRawAt(x.fim); return; }
  if (a === "ouvirSfx") { playSfx(x.nome, x.ganho * S.globais.sfxK); return; }
  if (a.startsWith("todos") || a === "destaqueTodas") { aplicarTodos(a, x); return; }
  pushUndo();
  const arr = S[sel.k], i = arr.indexOf(x);
  if (a === "excluir") { if (O[sel.k].some((o) => o.id === x.id)) x.del = true; else { arr.splice(i, 1); sel = null; } }
  if (a === "restaurar") delete x.del;
  if (a === "reverter") { const o = O[sel.k].find((y) => y.id === x.id); Object.assign(x, clone(o)); if (!o.del) delete x.del; }
  if (a === "subir" && i > 0) [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]];
  if (a === "descer" && i < arr.length - 1) [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]];
  if (a === "dividir") {
    const tc = r2(vid.currentTime);
    if (tc <= x.ini + 0.05 || tc >= x.fim - 0.05) { hist.pop(); return toast("Coloque o cursor dentro da legenda para dividir"); }
    const ws = x.texto.split(/\s+/), pw = x.palavras || [];
    let n = pw.length === ws.length ? pw.filter((p) => p.s < tc).length : Math.round(ws.length * (tc - x.ini) / (x.fim - x.ini));
    n = Math.max(1, Math.min(ws.length - 1, n));
    if (ws.length < 2) { hist.pop(); return toast("Legenda de uma palavra só"); }
    const novo = { id: nid("l"), ini: tc, fim: x.fim, texto: ws.slice(n).join(" "), destaque: x.destaque.filter((w) => ws.slice(n).includes(w)), oculta: false, palavras: pw.slice(n) };
    x.texto = ws.slice(0, n).join(" "); x.fim = tc; x.destaque = x.destaque.filter((w) => ws.slice(0, n).includes(w)); x.palavras = pw.slice(0, n);
    arr.splice(i + 1, 0, novo);
  }
  if (a === "juntar") {
    const n = arr.slice(i + 1).find((y) => !y.del); if (!n) { hist.pop(); return toast("Não há próxima legenda"); }
    x.texto = x.texto + " " + n.texto; x.fim = n.fim; x.destaque = [...x.destaque, ...n.destaque]; x.palavras = [...(x.palavras || []), ...(n.palavras || [])];
    if (O.legendas.some((o) => o.id === n.id)) n.del = true; else arr.splice(arr.indexOf(n), 1);
  }
  saveSoon(); renderTL(); renderInspector();
});
// "aplicar a todos": copia a configuração do item selecionado para os outros do mesmo tipo
function aplicarTodos(a, x) {
  const vivos = (k) => S[k].filter((y) => !y.del && y !== x);
  const nomeAntigo = O.sfx.find((o) => o.id === x.id)?.nome;
  const regra = {
    todosGanho: () => vivos("sfx").filter((y) => !eq(y.ganho, x.ganho)).map((y) => () => (y.ganho = x.ganho)),
    todosGanhoMesmo: () => vivos("sfx").filter((y) => y.nome === x.nome && !eq(y.ganho, x.ganho)).map((y) => () => (y.ganho = x.ganho)),
    todosSom: () => vivos("sfx").filter((y) => y.nome === nomeAntigo).map((y) => () => (y.nome = x.nome)),
    todosEscalaPunch: () => vivos("zooms").filter((y) => y.escala !== 1 && !eq(y.escala, x.escala)).map((y) => () => (y.escala = x.escala)),
    destaqueTodas: () => vivos("legendas").flatMap((y) => {
      const ws = y.texto.split(/\s+/), novos = x.destaque.filter((w) => !y.destaque.includes(w) && ws.some((v) => v.toLowerCase() === w.toLowerCase()));
      return novos.length ? [() => (y.destaque = [...y.destaque, ...novos.map((w) => ws.find((v) => v.toLowerCase() === w.toLowerCase()))])] : [];
    }),
  }[a];
  const ops = regra ? regra() : [];
  if (!ops.length) return toast("Nenhum outro item para mudar — todos já estão assim");
  pushUndo(); ops.forEach((f) => f());
  saveSoon(); renderTL(); renderInspector();
  toast(`Aplicado em mais ${ops.length} item(ns) · Ctrl+Z desfaz`);
}

let rawStop = null;
function stopRawAt(t) {
  const rv = $("#rawv"); if (!rv) return; rv.removeEventListener("timeupdate", rawStop);
  rawStop = () => { if (rv.currentTime >= t) { rv.pause(); rv.removeEventListener("timeupdate", rawStop); } };
  rv.addEventListener("timeupdate", rawStop);
}

$("#bAdd").onclick = () => {
  const k = $("#addTrack").value, t = r2(vid.currentTime); pushUndo(); let x;
  if (k === "legendas") x = { id: nid("l"), ini: t, fim: r2(t + 1), texto: "nova legenda", destaque: [], oculta: false, palavras: [] };
  if (k === "cenas") x = { id: nid("cena"), nome: "Nova cena", tipo: "cena só de texto", ini: t, fim: r2(t + 1.5), notas: "" };
  if (k === "zooms") x = { id: nid("z"), t, escala: 1.1 };
  if (k === "sfx") x = { id: nid("s"), t, nome: P.sfxDisponiveis[0] || "pop", ganho: 0.14 };
  S[k].push(x); if (x.t != null) S[k].sort((a, b) => a.t - b.t); else S[k].sort((a, b) => a.ini - b.ini);
  saveSoon(); select(k, x.id, false);
};

// ---------- aba Feedback ----------
const ROT = { gosto: "👍 Gosto", nao_gosto: "👎 Não gosto", mudar: "✏️ Mudar" };
function renderFeedback() {
  const el = $("#tab-feedback"); const f = sel?.k === "feedback" ? find("feedback", sel.id) : null;
  let H = "";
  if (f) {
    H += `<h3>Quadro em ${fmt(f.t)}${f.fim != null ? " → " + fmt(f.fim) : ""}</h3>
      ${f.url ? `<img class="thumb" src="${f.url}" alt="" />` : ""}
      <div class="seg">${Object.entries(ROT).map(([k, v]) => `<button data-tipo="${k}" class="${f.tipo === k ? "sel " + k : ""}">${v}</button>`).join("")}</div>
      <h4>Comentário</h4><textarea id="fbTexto" placeholder="O que você gosta, não gosta ou quer diferente neste momento?">${esc(f.texto)}</textarea>
      <div class="row"><button data-fa="fim">Vale até o cursor (${fmt(vid.currentTime)})</button>${f.fim != null ? '<button data-fa="semfim">Só este quadro</button>' : ""}<button data-fa="ir">Ir para o quadro</button></div>
      <div class="row"><button class="danger" data-fa="excluir">Excluir comentário</button><button data-fa="fechar">Pronto</button></div><hr style="border-color:var(--line)">`;
  } else H += `<p class="hint">Pause num momento e aperte <b>F</b> (ou <b>✎ Marcar quadro</b>). Arraste no vídeo para marcar a área — ou Enter para o quadro inteiro.</p>`;
  const pend = F.filter((x) => !x.enviado), env = F.filter((x) => x.enviado);
  H += `<h4>Comentários (${pend.length})</h4><div class="list">${pend.map(itemFb).join("") || '<div class="hint">Nenhum ainda.</div>'}</div>`;
  if (env.length) H += `<h4>Já enviados</h4><div class="list" style="opacity:.55">${env.map(itemFb).join("")}</div>`;
  el.innerHTML = H;
}
const itemFb = (f) => `<div class="it" data-fid="${f.id}">${f.url ? `<img src="${f.url}" alt="" />` : ""}<div class="tx"><span class="tipo ${f.tipo}">${ROT[f.tipo]}</span><span class="mono muted">${fmt(f.t)}</span><div>${esc(f.texto) || '<span class="muted">(sem texto)</span>'}</div></div></div>`;
const fbEl = $("#tab-feedback");
fbEl.addEventListener("click", (e) => {
  const it = e.target.closest("[data-fid]"); if (it) { select("feedback", it.dataset.fid, true); renderFeedback(); return; }
  const f = sel?.k === "feedback" ? find("feedback", sel.id) : null; if (!f) return;
  const tp = e.target.dataset.tipo, a = e.target.dataset.fa;
  if (tp) { f.tipo = tp; saveSoon(); renderFeedback(); renderTL(); return; }
  if (a === "fim") { const t = r2(vid.currentTime); if (t > f.t) f.fim = t; else toast("Avance o cursor para depois do quadro marcado"); }
  if (a === "semfim") f.fim = null;
  if (a === "ir") seek(f.t);
  if (a === "excluir") { pushUndo(); F = F.filter((x) => x !== f); sel = null; }
  if (a === "fechar") sel = null;
  saveSoon(); renderFeedback(); renderTL(); renderRegioes();
});
fbEl.addEventListener("input", (e) => { if (e.target.id !== "fbTexto") return; const f = find("feedback", sel.id); f.texto = e.target.value; saveSoon(); renderRegioes(); });
fbEl.addEventListener("dblclick", (e) => { if (e.target.closest("[data-fid]")) seek(find("feedback", e.target.closest("[data-fid]").dataset.fid).t); });

// ---------- aba Pedido ----------
function renderPedido() {
  const d = diff(), fb = F.filter((f) => !f.enviado), el = $("#tab-pedido");
  const n = d.mudancas.length + d.globais.length + fb.length + (CAPA?.pendente ? 1 : 0);
  el.innerHTML = `<h3>Próximo pedido</h3><p class="hint">${n ? `${n} item(ns) para o editor aplicar.` : "Nada mudou desde o último envio."}</p>
    ${d.globais.length ? `<h4>Geral</h4><ul class="diff">${d.globais.map((g) => `<li>${esc(g)}</li>`).join("")}</ul>` : ""}
    ${CAPA?.pendente ? `<h4>Capa</h4><ul class="diff"><li>${esc(capaResumo())}</li></ul>` : ""}
    ${d.mudancas.length ? `<h4>Ajustes finos</h4><ul class="diff">${d.mudancas.map((m) => `<li><b>${esc(m.trilha)}</b> · ${esc(m.rotulo)} — <span class="muted">${esc(m.descricao)}</span></li>`).join("")}</ul>` : ""}
    ${fb.length ? `<h4>Feedback por quadro</h4><ul class="diff">${fb.map((f) => `<li><span class="tipo ${f.tipo}">${ROT[f.tipo]}</span> ${fmt(f.t)} — ${esc(f.texto) || "(sem texto)"}</li>`).join("")}</ul>` : ""}
    <div class="row" style="margin-top:14px"><button class="primary" id="bEnviar2" ${n ? "" : "disabled"}>Enviar para o editor</button>${d.mudancas.length || d.globais.length ? '<button class="danger" id="bDescartar">Descartar ajustes finos</button>' : ""}</div>
    <h4>Pedidos anteriores</h4><div class="hint">${(P.pedidos || []).map((p) => `<span class="mono">${P.pasta}/painel/${p.replace(".json", ".md")}</span>`).join("<br>") || "—"}</div>`;
  $("#bEnviar2")?.addEventListener("click", abrirEnvio);
  $("#bDescartar")?.addEventListener("click", () => { if (!confirm("Voltar todos os ajustes finos para o último envio? (comentários ficam)")) return; pushUndo(); S = clone(O); renderAll(); saveSoon(); });
}
function abrirEnvio() {
  const d = diff(), fb = F.filter((f) => !f.enviado), capa = CAPA?.pendente ? CAPA : null;
  if (!d.mudancas.length && !d.globais.length && !fb.length && !capa) return toast("Nada para enviar ainda");
  modal(`<h3>Enviar pedido para o editor</h3>
    <p class="hint">${d.globais.length + d.mudancas.length} ajuste(s) fino(s) · ${fb.length} comentário(s) por quadro${capa ? " · capa" : ""} · vídeo revisado: <span class="mono">${esc(videoAtual)}</span></p>
    <h4>Observação geral (opcional)</h4><textarea id="obs" placeholder="Ex.: no geral está ótimo, só quero o começo mais rápido"></textarea>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button id="mCancel">Cancelar</button><button class="primary" id="mOk">Enviar</button></div>`);
  $("#mCancel").onclick = fecharModal;
  $("#mOk").onclick = async () => {
    $("#mOk").disabled = true;
    const obs = $("#obs").value.trim();
    const body = { video: videoAtual, globais: [...d.globais, ...(obs ? ["Observação: " + obs] : [])], mudancas: d.mudancas, feedback: fb.map(({ url, ...f }) => f), estado: S };
    if (capa) { const { url, pendente, ...cp } = capa; body.capa = cp; }
    const r = await (await api("/api/pedido", { method: "POST", body: JSON.stringify(body) })).json();
    O = clone(S); F.forEach((f) => (f.enviado = true)); if (capa) CAPA = { ...CAPA, pendente: false, enviado: true };
    saveSoon(); renderAll(); if ($("#tab-capa").classList.contains("on")) renderCapa();
    P.pedidos = [...(P.pedidos || []), r.arquivo.split("/").pop().replace(".md", ".json")];
    const frase = `Aplica o pedido ${r.numero} do painel de edição (${r.arquivo})`;
    modal(`<h3>Pedido ${r.numero} salvo ✓</h3><p>Agora, na sessão de edição do vídeo, mande:</p><pre id="frase">${esc(frase)}</pre>
      <div class="row" style="justify-content:flex-end"><button id="mCopy">Copiar frase</button><button class="primary" id="mFechar">Fechar</button></div>
      <p class="hint">O status no topo muda para <b>aplicando</b> e depois <b>pronto</b>; quando a versão nova sair, aparece um aviso aqui.</p>`);
    $("#mCopy").onclick = () => navigator.clipboard.writeText(frase).then(() => toast("Copiado"));
    $("#mFechar").onclick = fecharModal;
    pollStatus();
  };
}
$("#btnEnviar").onclick = abrirEnvio;

// ---------- Aplicar agora ----------
// Ajustes mecânicos (SFX, volume, legendas, cenas, zooms) viram arquivo de dados e o servidor roda a receita do projeto.
// Quando termina, a versão nova aparece em "Versão" e esses ajustes saem do próximo pedido; o resto continua pendente.
function abrirAplicar() {
  const sp = separar();
  if (!sp.agora.length) return toast("Nada para aplicar agora");
  const li = (x) => `<li><b>${esc(x.trilha)}</b> · ${esc(x.rotulo)}${x.descricao ? ` — <span class="muted">${esc(x.descricao)}</span>` : ""}</li>`;
  modal(`<h3>⚡ Aplicar agora</h3>
    <p class="hint">${sp.video ? "Vou refazer o vídeo — leva alguns minutos (o painel mostra o andamento)." : "Só o áudio muda — leva menos de um minuto."} A versão atual fica guardada em <span class="mono">versoes/</span>.</p>
    <h4>Aplicado agora (${sp.agora.length})</h4><ul class="diff">${sp.agora.map(li).join("")}</ul>
    ${sp.editor.length || F.some((f) => !f.enviado) || CAPA?.pendente ? `<h4>Continua para o editor</h4><ul class="diff">${sp.editor.map(li).join("")}${F.filter((f) => !f.enviado).map((f) => `<li>Comentário em ${fmt(f.t)} — ${esc(f.texto) || "(sem texto)"}</li>`).join("")}${CAPA?.pendente ? "<li>Capa</li>" : ""}</ul>` : ""}
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button id="mCancel">Cancelar</button><button class="primary" id="mOk">Aplicar</button></div>`);
  $("#mCancel").onclick = fecharModal;
  $("#mOk").onclick = async () => {
    $("#mOk").disabled = true;
    const r = await api("/api/aplicar", { method: "POST", body: JSON.stringify({ estado: S, tipos: sp.tipos }) });
    const j = await r.json(); fecharModal();
    if (!r.ok) return toast(j.erro || "Não consegui aplicar");
    acompanharAplicar(j);
  };
}
$("#btnAplicar").onclick = abrirAplicar;
let aplT;
function verLog(titulo, log) {
  modal(`<h3>${titulo}</h3><pre class="log">${esc(log || "(sem saída ainda)")}</pre><div class="row" style="justify-content:flex-end"><button class="primary" id="mFechar">Fechar</button></div>`);
  $("#mFechar").onclick = fecharModal;
}
function bannerAplicar(j) {
  const b = $("#banner"); b.hidden = false; b.className = "aplicando";
  const seg = Math.round(((j.fim || Date.now()) - j.inicio) / 1000), est = j.video ? 300 : 40;
  b.innerHTML = `<span>⚡ Aplicando ${j.video ? "(vídeo)" : "(áudio)"} — ${esc(j.etapa)} · ${Math.floor(seg / 60)}:${String(seg % 60).padStart(2, "0")}</span>
    <span class="barra"><i style="width:${Math.min(95, (seg / est) * 100)}%"></i></span><span class="sp"></span><button id="bLog">ver detalhes</button>`;
  $("#bLog").onclick = () => verLog("Andamento", j.log);
}
function acompanharAplicar(j) {
  aplicando = true; contar(); bannerAplicar(j); clearTimeout(aplT);
  const tick = async () => {
    const r = await (await api("/api/aplicar")).json();
    if (r.estado === "rodando") { bannerAplicar(r); aplT = setTimeout(tick, 1500); return; }
    aplicando = false;
    if (r.estado === "erro") {
      const b = $("#banner"); b.className = ""; b.hidden = false;
      b.innerHTML = `<span>✗ Não deu certo: ${esc(r.etapa)}. Os ajustes continuam aqui — você pode tentar de novo ou enviar para o editor.</span><span class="sp"></span><button id="bLog2">ver detalhes</button><button id="bOcultar2">Ocultar</button>`;
      $("#bLog2").onclick = () => verLog("O que aconteceu", r.log);
      $("#bOcultar2").onclick = () => ($("#banner").hidden = true);
      return contar();
    }
    if (r.estado === "ok") await concluirAplicar(r);
  };
  aplT = setTimeout(tick, 1500);
}
async function concluirAplicar(r) {
  // relê o projeto: os arquivos agora têm os ajustes aplicados -> viram a nova referência
  P = await (await api("/api/projeto")).json();
  const fresh = inicial(); BASE = hash(JSON.stringify(fresh));
  for (const t of r.tipos) { if (t in S.globais) S.globais[t] = fresh.globais[t]; else if (S[t]) S[t] = clone(fresh[t]); }
  O = clone(fresh); saveSoon();
  fillVersoes(); trocarVideo("/media/" + videoAtual + "?v=" + Date.now());
  renderAll();
  const seg = Math.round((r.fim - r.inicio) / 1000), b = $("#banner"); b.className = ""; b.hidden = false;
  b.innerHTML = `<span>✓ Aplicado em ${Math.floor(seg / 60)}:${String(seg % 60).padStart(2, "0")} — a versão nova já está tocando; a anterior ficou em <span class="mono">versoes/</span>.</span><span class="sp"></span><button id="bOcultar3">Ocultar</button>`;
  $("#bOcultar3").onclick = () => (b.hidden = true);
}

// ---------- aba Capa ----------
// três origens: quadro do vídeo (extraído em resolução cheia pelo servidor), imagem importada ou criação do zero.
// A capa vai junto com o próximo pedido; a final que o editor salvar em <projeto>/capa/capa*.jpg aparece aqui.
const MODOS_CAPA = { quadro: "quadro do vídeo", importar: "imagem importada", criar: "criar do zero" };
function capaResumo() {
  const c = CAPA || {};
  return `${MODOS_CAPA[c.modo] || "?"}${c.modo === "quadro" ? " (" + fmt(c.t) + ")" : ""} · ${c.tratamento === "limpar" ? "só limpar e enquadrar" : "estética da marca"}`
    + (c.texto ? ` · texto: “${c.texto.replace(/\n/g, " / ")}”` : "") + (c.notas ? ` · ${c.notas}` : "");
}
const capaPrev = (url, tag) => url
  ? `<div class="capaPrev"><img src="${esc(url)}" alt=""><div class="g34" title="Recorte 3:4 da grade do perfil"></div><span class="tag">${esc(tag)}</span></div>`
  : `<div class="capaPrev vazia">${tag === "criar do zero" ? "Sem imagem de base — eu crio a composição" : "Sem imagem"}</div>`;
function renderCapa() {
  const el = $("#tab-capa"), c = CAPA || {}, finais = (P.capas || []).filter((x) => x.tipo === "final");
  el.innerHTML = `<h3>Capa do vídeo</h3>
    <p class="hint">Escolha de onde vem a capa. Ela vai no próximo pedido e eu entrego em 1080×1920 na estética do perfil. A área tracejada é o recorte 3:4 que aparece na grade do perfil.</p>
    <div class="modos">
      <button data-modo="quadro" class="${c.modo === "quadro" ? "on" : ""}">📸 Tirar do vídeo<small>usa o quadro atual (${fmt(vid.currentTime)})</small></button>
      <button data-modo="importar" class="${c.modo === "importar" ? "on" : ""}">🖼 Importar imagem<small>PNG, JPG ou WEBP</small></button>
      <button data-modo="criar" class="${c.modo === "criar" ? "on" : ""}">✦ Criar do zero<small>eu crio a composição</small></button>
    </div>
    <input type="file" id="capaFile" accept="image/png,image/jpeg,image/webp" hidden>
    ${c.modo ? `<div class="row" style="align-items:flex-start;gap:12px;flex-wrap:nowrap">${capaPrev(c.url, MODOS_CAPA[c.modo])}
      <div style="flex:1;min-width:0">
        <h4 style="margin-top:0">Texto na capa</h4><textarea id="capaTexto" placeholder="Ex.: Menos ruído. Mais ideias. — vazio = eu decido">${esc(c.texto || "")}</textarea>
        <h4>Tratamento</h4><select id="capaTrat"><option value="marca" ${c.tratamento !== "limpar" ? "selected" : ""}>Tratar na estética da marca</option><option value="limpar" ${c.tratamento === "limpar" ? "selected" : ""}>Só limpar e enquadrar</option></select>
        <h4>Observações</h4><textarea id="capaNotas" placeholder="Ex.: logo visível, fundo escuro, sem rosto cortado">${esc(c.notas || "")}</textarea>
        <div class="row"><button class="primary" id="capaAdd">${c.pendente ? "✓ No próximo pedido" : "Adicionar ao pedido"}</button>${c.pendente ? '<button id="capaRem">Tirar do pedido</button>' : ""}</div>
        ${c.enviado && !c.pendente ? '<p class="hint">Última capa já foi enviada ao editor.</p>' : ""}
      </div></div>` : ""}
    <h4>Capas prontas</h4>
    ${finais.length ? `<div class="capas">${finais.map((f) => `<div class="it">${capaPrev(f.url, new Date(f.mtime).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }))}
      <div class="row"><button data-baixar="${esc(f.caminho)}" title="${esc(f.nome)}">⬇ Baixar</button></div></div>`).join("")}</div>` : '<p class="hint">Nenhuma ainda.</p>'}`;
}
async function capaQuadro() {
  if (!videoAtual) return toast("Escolha uma versão do vídeo primeiro");
  vid.pause(); const t = r2(snap(vid.currentTime));
  const r = await (await api("/api/capa/quadro", { method: "POST", body: JSON.stringify({ video: videoAtual, t }) })).json();
  if (r.erro) return toast(r.erro);
  CAPA = { ...(CAPA?.enviado ? {} : CAPA), modo: "quadro", t, imagem: r.caminho, url: r.url, enviado: false };
  P.capas = r.capas; saveSoon(); renderCapa(); toast(`Quadro ${fmt(t)} salvo em resolução cheia`);
}
async function capaImportar(file) {
  if (!file) return;
  const dataUrl = await new Promise((ok, fail) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = fail; fr.readAsDataURL(file); });
  const r = await (await api("/api/capa/importar", { method: "POST", body: JSON.stringify({ nome: file.name, dataUrl }) })).json();
  if (r.erro) return toast(r.erro);
  CAPA = { ...(CAPA?.enviado ? {} : CAPA), modo: "importar", t: null, imagem: r.caminho, url: r.url, enviado: false };
  P.capas = r.capas; saveSoon(); renderCapa(); toast("Imagem importada");
}
$("#tab-capa").addEventListener("click", (e) => {
  const m = e.target.closest("[data-modo]")?.dataset.modo;
  if (m === "quadro") return capaQuadro();
  if (m === "importar") return $("#capaFile").click();
  if (m === "criar") { CAPA = { ...(CAPA?.enviado ? {} : CAPA), modo: "criar", t: null, imagem: null, url: null, enviado: false }; saveSoon(); return renderCapa(); }
  if (e.target.id === "capaAdd") { CAPA.pendente = true; saveSoon(); renderCapa(); return toast("Capa adicionada ao próximo pedido"); }
  if (e.target.id === "capaRem") { CAPA.pendente = false; saveSoon(); return renderCapa(); }
  const b = e.target.closest("[data-baixar]"); if (b) baixar(b.dataset.baixar);
});
$("#tab-capa").addEventListener("change", (e) => { if (e.target.id === "capaFile") capaImportar(e.target.files[0]); if (e.target.id === "capaTrat" && CAPA) { CAPA.tratamento = e.target.value; saveSoon(); } });
$("#tab-capa").addEventListener("input", (e) => {
  if (!CAPA) return;
  if (e.target.id === "capaTexto") CAPA.texto = e.target.value;
  if (e.target.id === "capaNotas") CAPA.notas = e.target.value;
  saveSoon();
});

// ---------- aba Geral ----------
function renderGeral() {
  const m = P.manifesto || {};
  $("#tab-geral").innerHTML = `<h3>${esc(m.titulo || P.pasta)}</h3>
    <div class="row"><label>Fala</label><input type="number" data-g="velocidade" value="${S.globais.velocidade}" step="0.01" min="1" max="1.2" />× <span class="muted">(regra: 1,06–1,08)</span></div>
    <div class="row"><label>SFX (K)</label><input type="number" data-g="sfxK" value="${S.globais.sfxK}" step="0.1" min="0.2" max="6" /> <span class="muted">multiplica todos os ganhos</span></div>
    ${S.globais.musicaDb != null ? `<div class="row"><label>Trilha</label><input type="number" data-g="musicaDb" value="${S.globais.musicaDb}" step="1" min="-40" max="0" /> dB <span class="muted">volume da música sob a voz (−17 = padrão)</span></div>` : ""}
    <h4>Aplicar agora</h4><div class="hint">${m.aplicar ? `Este projeto aplica na hora: <b>${[...(m.aplicar.audio || []), ...(m.aplicar.video || [])].map((t) => ({ sfx: "SFX", sfxK: "volume dos SFX", musicaDb: "volume da trilha", legendas: "legendas", cenas: "cenas", zooms: "zooms" }[t] || t)).join(", ")}</b>. Cortes, velocidade, comentários e capa vão para o editor.` : "Este projeto ainda não tem aplicação automática — tudo vai para o editor."}</div>
    <h4>Arquivos lidos</h4><div class="hint mono">${P.pasta}/painel.json<br>${P.pasta}/${m.palavras || "words2.json"}<br>${P.pasta}/keep.json<br>${P.pasta}/cues.json</div>
    <h4>Arquivos que o painel escreve</h4><div class="hint mono">${P.pasta}/painel/ajustes.json (rascunho)<br>${P.pasta}/painel/quadros/*.jpg<br>${P.pasta}/painel/pedido-NNN.md / .json</div>`;
}
$("#tab-geral").addEventListener("change", (e) => { const g = e.target.dataset.g; if (!g) return; pushUndo(); S.globais[g] = r2(+e.target.value); saveSoon(); renderTL(); });

// ---------- status / versões ----------
let ultimoAviso = null;
async function pollStatus() {
  try {
    const r = await (await api("/api/status")).json(), st = r.status || {};
    const pill = $("#status"); pill.className = "pill " + (st.estado || "");
    pill.textContent = { pendente: `pedido ${st.pedido} aguardando o editor`, aplicando: `editor aplicando o pedido ${st.pedido}…`, pronto: `pedido ${st.pedido} aplicado`, ocioso: "sem pedidos" }[st.estado] || st.estado || "—";
    pill.title = st.resumo || "";
    P.pedidos = r.pedidos;
    if (r.capas && r.capas.map((x) => x.caminho + x.mtime).join() !== (P.capas || []).map((x) => x.caminho + x.mtime).join()) {
      const novaFinal = r.capas.some((x) => x.tipo === "final" && !(P.capas || []).some((y) => y.caminho === x.caminho && y.mtime === x.mtime));
      P.capas = r.capas; if ($("#tab-capa").classList.contains("on")) renderCapa();
      if (novaFinal) toast("Capa nova pronta — veja na aba Capa");
    }
    if (r.projetos && r.projetos.map((p) => p.id).join() !== [...projetosVistos].join()) fillProjetos(r.projetos);
    const conhecidos = new Set(P.videos.map((v) => v.caminho + v.mtime));
    if (r.videos.some((v) => !conhecidos.has(v.caminho + v.mtime))) { P.videos = r.videos; fillVersoes(); }
    const chave = st.estado === "pronto" ? st.pedido + ":" + (st.video || "") : null;
    if (chave && chave !== ultimoAviso && localStorage.getItem(LS("aviso")) !== chave) {
      ultimoAviso = chave;
      const b = $("#banner"); b.hidden = false;
      b.innerHTML = `<span>✓ Pedido ${st.pedido} aplicado${st.resumo ? " — " + esc(st.resumo) : ""}</span><span class="sp"></span><button id="bRecarregar" class="primary">Recarregar com a versão nova</button><button id="bOcultar">Ocultar</button>`;
      $("#bRecarregar").onclick = () => { localStorage.setItem(LS("aviso"), chave); if (st.video) localStorage.setItem(LS("video"), st.video); location.reload(); };
      $("#bOcultar").onclick = () => { localStorage.setItem(LS("aviso"), chave); b.hidden = true; };
    }
  } catch { $("#status").textContent = "servidor desligado?"; }
}
// projetos: aparecem sozinhos quando o editor cria a pasta (painel.json / master.mp4)
let projetosVistos = null;
function fillProjetos(lista) {
  if (projetosVistos) lista.filter((p) => !projetosVistos.has(p.id)).forEach((p) => toast(`Novo vídeo no painel: ${p.titulo}`));
  projetosVistos = new Set(lista.map((p) => p.id));
  $("#projeto").innerHTML = lista.map((p) => `<option value="${esc(p.id)}" ${p.id === PID ? "selected" : ""}>${esc(p.titulo)}</option>`).join("");
}
$("#projeto").onchange = (e) => { location.search = "?p=" + encodeURIComponent(e.target.value); };

function fillVersoes() {
  $("#versao").innerHTML = P.videos.map((v) => `<option value="${esc(v.caminho)}" ${v.caminho === videoAtual ? "selected" : ""}>${esc(v.caminho)} · ${new Date(v.mtime).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</option>`).join("");
}

// ---------- utilidades de UI ----------
function modal(html) { const m = $("#modal"); m.hidden = false; m.querySelector(".box").innerHTML = html; }
function fecharModal() { $("#modal").hidden = true; }
$("#modal").addEventListener("mousedown", (e) => { if (e.target.id === "modal") fecharModal(); });
let toastT;
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 2600); }
$("#bUndo").onclick = undo;
$("#bZoomIn").onclick = () => zoomTL(1.4);
$("#bZoomOut").onclick = () => zoomTL(1 / 1.4);

window.addEventListener("keydown", (e) => {
  if (marcando) { if (e.key === "Escape") stopMark(); if (e.key === "Enter") finishMark(null); return; }
  if (e.key === "Escape" && document.body.classList.contains("expandido") && $("#modal").hidden) { setFull(false); return; }
  if (!$("#modal").hidden) { if (e.key === "Escape") fecharModal(); return; }
  if (e.target.closest("input,textarea,select")) return;
  if (e.key === " ") { e.preventDefault(); togglePlay(); }
  else if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); vid.pause(); const d = e.shiftKey ? 1 : Q; seek(snap(vid.currentTime) + (e.key === "ArrowLeft" ? -d : d)); }
  else if (e.key === "f" || e.key === "F") startMark();
  else if (e.key === "t" || e.key === "T") toggleFull();
  else if ((e.key === "s" || e.key === "S") && !e.ctrlKey && !e.metaKey) toggleSeguras();
  else if (e.key === "?" || (e.key === "/" && e.shiftKey)) abrirAtalhos();
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); }
  else if (e.key === "+" || e.key === "=") zoomTL(1.4);
  else if (e.key === "-") zoomTL(1 / 1.4);
  else if (e.key === "Escape") { sel = null; renderTL(); renderInspector(); }
  else if ((e.key === "Delete" || e.key === "Backspace") && sel) {
    if (sel.k === "feedback") { pushUndo(); F = F.filter((x) => x.id !== sel.id); sel = null; saveSoon(); renderAll(); }
    else { const b = ins.querySelector('[data-a="excluir"]'); if (b) b.click(); }
  }
});

function renderAll() { renderTL(); renderInspector(); renderFeedback(); contar(); if ($("#tab-geral").classList.contains("on")) renderGeral(); }

// ---------- preferências (⚙): tema, cor, texto, densidade, lado, trilhas, tamanhos — salvas neste navegador ----------
const PREF_PADRAO = { tema: "noite", acento: "blue", texto: "m", densidade: "conf", lado: "dir", tlh: 300, sidew: 390, ocultas: [], seguras: false };
let PREFS = { ...PREF_PADRAO, ...(() => { try { return JSON.parse(localStorage.getItem("mesa.prefs") || "{}"); } catch { return {}; } })() };
function salvarPrefs() { try { localStorage.setItem("mesa.prefs", JSON.stringify(PREFS)); } catch { /* sem armazenamento: vale só nesta aba */ } }
const temaReal = () => (PREFS.tema === "auto" ? (matchMedia("(prefers-color-scheme: light)").matches ? "gelo" : "noite") : PREFS.tema);
function aplicarPrefs() {
  const d = document.documentElement;
  Object.assign(d.dataset, { tema: temaReal(), acento: PREFS.acento, texto: PREFS.texto, densidade: PREFS.densidade, lado: PREFS.lado });
  d.style.setProperty("--tlh", PREFS.tlh + "px"); d.style.setProperty("--sidew", PREFS.sidew + "px");
  $("#seguras").hidden = !PREFS.seguras; $("#bSeguras").classList.toggle("on", !!PREFS.seguras);
  requestAnimationFrame(() => { fitVideo(); if (S) renderTL(); });
}
matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => { if (PREFS.tema === "auto") aplicarPrefs(); });
aplicarPrefs();

const ACENTOS = { blue: ["#2563eb", "Azul"], sky: ["#00baff", "Céu"], mint: ["#00e692", "Menta"], coral: ["#ff7a5c", "Coral"], lilac: ["#a594ff", "Lilás"], peach: ["#ffb08a", "Pêssego"] };
function abrirPrefs() {
  const op = (campo, lista) => `<div class="opcoes">${lista.map(([v, n]) => `<button data-p="${campo}" data-v="${v}" class="${PREFS[campo] === v ? "on" : ""}">${n}</button>`).join("")}</div>`;
  modal(`<h3>Personalizar a mesa</h3><p class="hint">Fica salvo neste navegador e vale para todos os vídeos.</p>
    <div class="prefs">
      <div class="linha"><span>Tema</span>${op("tema", [["noite", "Noite"], ["gelo", "Gelo (claro)"], ["auto", "Igual ao sistema"]])}</div>
      <div class="linha"><span>Cor de destaque</span><div class="cores">${Object.entries(ACENTOS).map(([k, [c, n]]) => `<button data-p="acento" data-v="${k}" class="${PREFS.acento === k ? "on" : ""}" style="background:${c}" title="${n}" aria-label="${n}"></button>`).join("")}</div></div>
      <div class="linha"><span>Tamanho do texto</span>${op("texto", [["p", "Pequeno"], ["m", "Médio"], ["g", "Grande"]])}</div>
      <div class="linha"><span>Densidade</span>${op("densidade", [["conf", "Confortável"], ["comp", "Compacta"]])}</div>
      <div class="linha"><span>Painel lateral</span>${op("lado", [["dir", "À direita"], ["esq", "À esquerda"]])}</div>
      <div class="linha"><span>Trilhas na timeline</span><div class="trilhas">${TRACKS.map((t) => `<label><input type="checkbox" data-trilha="${t.k}" ${(PREFS.ocultas || []).includes(t.k) ? "" : "checked"}><i style="background:var(${t.cor})"></i>${t.nome}</label>`).join("")}</div></div>
      <div class="linha"><span>Áreas seguras do Reels</span><div class="trilhas"><label><input type="checkbox" data-seguras ${PREFS.seguras ? "checked" : ""}> mostrar sobre o vídeo</label></div></div>
    </div>
    <p class="hint">A altura da timeline e a largura do painel mudam arrastando as bordas deles.</p>
    <div class="row" style="justify-content:space-between;margin-top:14px"><button id="prefReset">Voltar ao padrão</button><button class="primary" id="mFechar">Pronto</button></div>`);
  const box = $("#modal .box");
  box.onclick = (e) => {
    const b = e.target.closest("[data-p]");
    if (b) { PREFS[b.dataset.p] = b.dataset.v; salvarPrefs(); aplicarPrefs(); return abrirPrefs(); }
    if (e.target.id === "prefReset") { PREFS = { ...PREF_PADRAO }; salvarPrefs(); aplicarPrefs(); return abrirPrefs(); }
    if (e.target.id === "mFechar") fecharModal();
  };
  box.onchange = (e) => {
    if (e.target.dataset.trilha) {
      const k = e.target.dataset.trilha, o = new Set(PREFS.ocultas || []);
      e.target.checked ? o.delete(k) : o.add(k); PREFS.ocultas = [...o];
    }
    if (e.target.hasAttribute("data-seguras")) PREFS.seguras = e.target.checked;
    salvarPrefs(); aplicarPrefs();
  };
}
$("#btnPrefs").onclick = abrirPrefs;
const toggleSeguras = () => { PREFS.seguras = !PREFS.seguras; salvarPrefs(); aplicarPrefs(); toast(PREFS.seguras ? "Áreas seguras visíveis — o que fica nas faixas pode ser coberto pelo Instagram" : "Áreas seguras escondidas"); };
$("#bSeguras").onclick = toggleSeguras;

// alças: altura da timeline e largura do painel lateral
function arrastar(grip, mover) {
  grip.addEventListener("mousedown", (e) => {
    e.preventDefault(); grip.classList.add("arrastando");
    const mv = (ev) => mover(ev);
    const up = () => { grip.classList.remove("arrastando"); removeEventListener("mousemove", mv); removeEventListener("mouseup", up); salvarPrefs(); fitVideo(); renderTL(); };
    addEventListener("mousemove", mv); addEventListener("mouseup", up);
  });
}
arrastar($("#tlGrip"), (ev) => { PREFS.tlh = Math.round(Math.max(150, Math.min(innerHeight * 0.7, innerHeight - ev.clientY))); document.documentElement.style.setProperty("--tlh", PREFS.tlh + "px"); });
arrastar($("#sideGrip"), (ev) => {
  const w = PREFS.lado === "esq" ? ev.clientX : innerWidth - ev.clientX;
  PREFS.sidew = Math.round(Math.max(300, Math.min(innerWidth * 0.55, w))); document.documentElement.style.setProperty("--sidew", PREFS.sidew + "px");
});

function abrirAtalhos() {
  const a = [["<kbd>Espaço</kbd>", "Tocar ou pausar"], ["<kbd>←</kbd> <kbd>→</kbd>", "Um quadro para trás ou para frente"], ["<kbd>Shift</kbd> + <kbd>←</kbd> <kbd>→</kbd>", "Um segundo"],
    ["<kbd>F</kbd>", "Marcar o quadro com um comentário"], ["<kbd>T</kbd>", "Tela cheia"], ["<kbd>S</kbd>", "Mostrar ou esconder as áreas seguras do Reels"],
    ["<kbd>Delete</kbd>", "Excluir o item selecionado"], ["<kbd>Ctrl</kbd> + <kbd>Z</kbd>", "Desfazer"], ["<kbd>+</kbd> <kbd>−</kbd>", "Aproximar ou afastar a timeline (ou Ctrl + roda do mouse)"],
    ["<kbd>Esc</kbd>", "Fechar janela, sair da tela cheia ou limpar a seleção"], ["<kbd>?</kbd>", "Esta lista"]];
  modal(`<h3>Atalhos do teclado</h3><dl class="atalhos">${a.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>
    <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="primary" id="mFechar">Fechar</button></div>`);
  $("#mFechar").onclick = fecharModal;
}
$("#btnAtalhos").onclick = abrirAtalhos;

// ---------- início ----------
(async function boot() {
  const resp = await api("/api/projeto");
  if (!resp.ok) { toast("Nenhum projeto de vídeo encontrado ainda"); return; }
  P = await resp.json();
  if (PID !== P.id) { PID = P.id; history.replaceState(null, "", "?p=" + encodeURIComponent(PID)); }
  fillProjetos(P.projetos);
  const m = P.manifesto || {};
  $("#titulo").textContent = "· " + (m.titulo || P.pasta);
  const corr = m.legendas?.correcoes || {};
  palavras = (P.palavras || []).map((w) => { const b = clean(w.w); return { w: corr[b] ? corr[b] + w.w.slice(b.length) : w.w, s: w.s, e: w.e }; });
  const fresh = inicial(); BASE = hash(JSON.stringify(fresh));
  if (Array.isArray(P.sfx) && fresh.sfx.length < P.sfx.length) setTimeout(() => toast(`${P.sfx.length - fresh.sfx.length} SFX do cues.json fora do formato [tempo, "som", ganho] — ficaram fora da timeline`), 600);
  const a = P.ajustes;
  if (a && a.base === BASE) { S = a.estado; O = a.original || clone(fresh); F = a.feedback || []; }
  else { S = clone(fresh); O = clone(fresh); F = (a?.feedback || []).filter((f) => !f.enviado); }
  CAPA = a?.capa || null;
  const ultimo = mapaCortes().at(-1);
  DUR = Math.max(m.duracao || 0, ultimo ? ultimo.b : 0, ...S.cenas.map((c) => c.fim), 5);
  const pedido = localStorage.getItem(LS("video"));
  videoAtual = [pedido, P.videoPadrao, P.videos[0]?.caminho].find((c) => c && P.videos.some((v) => v.caminho === c)) || null;
  localStorage.removeItem(LS("video"));
  fillVersoes();
  if (videoAtual) vid.src = "/media/" + videoAtual; else toast("Nenhum vídeo encontrado no projeto");
  pps = Math.max(12, (tlScroll.clientWidth - 40) / DUR); syncZoom();
  document.title = (m.titulo || P.pasta) + " — Mesa de edição";
  renderAll(); tick(); pollStatus(); setInterval(pollStatus, 4000);
  api("/api/aplicar").then((r) => r.json()).then((j) => { if (j.estado === "rodando") acompanharAplicar(j); }).catch(() => {});
  vid.addEventListener("timeupdate", tick);
})();
