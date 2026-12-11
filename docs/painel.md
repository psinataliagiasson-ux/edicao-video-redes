# Painel de edição (mesa de edição)

Painel local, estilo CapCut, para o dono do vídeo revisar a versão atual e pedir ajustes. O painel **não altera o
vídeo**: ele grava um *pedido* e a sessão de edição aplica.

```bash
node painel/server.mjs                # depois abra http://localhost:4321
node painel/server.mjs post02 4321    # opcional: projeto padrão e porta
```

No app do Claude, o mesmo servidor está em `.claude/launch.json` como `painel` (abre no navegador do app).

**Multiprojeto, automático:** toda pasta da raiz com `painel.json` (ou ao menos um `master.mp4`) vira um projeto.
O painel procura a cada requisição — vídeo novo aparece no seletor **Projeto** sem reiniciar, com o aviso
"Novo vídeo no painel". Sem `?p=<pasta>` na URL, abre o mais recente. Na lista **Versão** entram o `master.mp4` e os
MP4 da pasta do projeto, mais os MP4 da raiz cujo nome começa com um prefixo de `videosRaiz` (ou com o nome da pasta);
arquivos de trabalho (`raw`, `tight`, `hand*`, `person`, `video`, `.webm`) ficam de fora.

## O que a pessoa faz no painel

- **Ajustes finos** na timeline: aparar entrada/saída de cada trecho do corte (tempo do bruto), mudar ordem;
  mover/aparar cenas e escrever "o que mudar nesta cena"; mover/mudar escala de zoom; editar texto, tempo,
  palavra de destaque, dividir/juntar/ocultar legendas; mover, trocar, mudar ganho ou excluir SFX; velocidade da
  fala e K dos SFX. Tem desfazer (Ctrl+Z).
- **Prévia SFX**: toca `master.mp4` (só voz) com os SFX como estão no painel, para ouvir antes de renderizar.
- **⛶ Tela cheia** (tecla T, Esc sai): o player com os controles ocupa a janela inteira; onde o navegador permite,
  entra também em tela cheia de verdade.
- **Personalizar (⚙ no topo)**: tema Noite / Gelo / igual ao sistema, cor de destaque (cores do DS), tamanho do texto,
  densidade, painel lateral à direita ou à esquerda, trilhas visíveis e áreas seguras do Reels. Salvo no navegador
  (`localStorage` "mesa.prefs"). A altura da timeline e a largura do painel mudam arrastando as bordas. Atalhos: tecla **?**.
- **Áreas seguras (S)**: faixas sobre o vídeo onde a interface do Instagram cobre (topo, legenda/botões embaixo, ícones à direita).
- **⬇ Baixar**: baixa o arquivo original da versão escolhida em **Versão** (o MP4 final, 1080×1920, áudio
  masterizado), byte a byte, sem recompressão (`/media/<arquivo>?download=1`).
- **Aba Capa**: escolhe a origem da capa — **📸 tirar do vídeo** (o servidor extrai o quadro atual em resolução cheia,
  `POST /api/capa/quadro`), **🖼 importar imagem** (`POST /api/capa/importar`) ou **✦ criar do zero** — mais texto,
  tratamento e observações; "Adicionar ao pedido" inclui a capa no próximo pedido (seção **Capa** do `.md`).
  Arquivos em `<projeto>/capa/`; as finais (`capa*.jpg`) aparecem em **Capas prontas** com prévia do recorte 3:4 e
  botão de baixar. Como o editor faz: `docs/capa.md`.
- **Feedback por quadro**: pausa, aperta F, arrasta um retângulo no vídeo e escreve gosto / não gosto / mudar.
  Pode valer para um trecho (até o cursor). O print com o retângulo fica em `<projeto>/painel/quadros/`.
- **Enviar para o editor**: grava `<projeto>/painel/pedido-NNN.md` + `.json` e mostra a frase para mandar na
  sessão de edição ("Aplica o pedido N do painel de edição (...)").

## ⚡ Aplicar agora (sem passar pelo editor)

Ajustes **mecânicos** são aplicados pela própria mesa: o servidor grava os dados, guarda a versão atual em
`<projeto>/versoes/<arquivo>_antes-<data>.mp4` (aparece em **Versão**) e roda a receita do projeto em segundo plano,
com andamento no topo. Quando termina, a versão nova toca sozinha e esses ajustes saem do próximo pedido.

| Ajuste | Aplica na hora? | Tempo |
|---|---|---|
| SFX (tempo, som, ganho, novo/excluir), K dos SFX, volume da trilha | sim (receita `audio`) | segundos |
| Legendas (texto, tempos, destaque, ocultar), cenas (mover/aparar), zooms | sim (receita `video`) | ~1–10 min |
| Cortes, velocidade, cena nova, cena marcada `"fixa"` (depende da filmagem) | não → editor | — |
| Comentários por quadro, capa | não → editor | — |

O botão **⚡ Aplicar agora** mostra o que vai ser aplicado e o que continua para o editor antes de confirmar.

### O que o projeto precisa ter (para o editor configurar)

No `painel.json`:

```json
"aplicar":  { "audio": ["sfx", "sfxK", "musicaDb"], "video": ["legendas", "cenas", "zooms"] },
"receitas": { "audio": [{ "cmd": "py finish.py", "rotulo": "mixar e masterizar" }],
              "video": [{ "cmd": "node build.mjs ...", "cwd": "comp" }, { "cmd": "npx hyperframes render ...", "cwd": "comp" },
                        { "cmd": "py finish.py" }] },
"dadosJs":  ["comp/public/painel_dados.js"],
"entregas": ["../final.mp4"],
"musicaDb": -17,
"cenas": [{ "id": "abertura", "...": "...", "fixa": true }]
```

- O servidor reescreve `cues.json` (SFX) e, no `painel.json`, `sfxK`, `musicaDb`, `legendas.blocos`, `cenas[].ini/fim`
  e `zooms`; depois grava `window.PAINEL = <painel.json>` em cada arquivo de `dadosJs`.
- **A composição lê `painel_dados.js`:** `legendas.blocos` (se existir, manda; senão as regras automáticas),
  `zooms` e `cenas`. Para cenas, guarde na composição os tempos originais (`BASE_CENAS`) e use `a(t)` (acompanha o
  início — mover) e `z(t)` (acompanha o fim — aparar) em cada tempo da cena. Exemplos (arquivados): `../_arquivo-editar-videos/2026-10-28/work/comp/src/index.html` e
  `…/post03/comp_overlay/public/index.html`.
- **A mixagem lê `sfxK`/`musicaDb` do `painel.json`** (ex.: `post05/final.py`) e não recomprime o vídeo se o master
  não mudou — assim o ajuste de áudio leva segundos.
- Sem `aplicar`/`receitas`, o botão fica desligado e tudo vai para o editor (ex.: `post02`).

## Contrato de arquivos (para o editor)

Lidos pelo painel, na pasta do projeto:

| arquivo | conteúdo |
|---|---|
| `painel.json` | manifesto que **o editor escreve e mantém** (abaixo) |
| `words2.json` | palavras do vídeo cortado (tempos do vídeo final) |
| `keep.json` | trechos do bruto, na ordem final |
| `cues.json` | `[[tempo, "som", ganho], ...]` — **tempo absoluto do vídeo final**. Marcações relativas por bloco ficam em outro arquivo (ex.: `post05/cues_marcacao.json`); linha fora do padrão não aparece no painel |
| `sfxn/*.wav` ou `sfx/*.wav` | sons do projeto (reserva: `biblioteca/sfx/`) |
| `master.mp4` | render sem SFX (para a prévia) |

`painel.json`:

```json
{
  "titulo": "…", "fonte": "../bruto.mp4", "video": "../post03_tema.mp4", "videosRaiz": ["post03"],
  "composicao": "comp/src/index.html", "palavras": "words2.json",
  "velocidade": 1.07, "sfxK": 2.8, "duracao": 29.4,
  "legendas": { "maxPalavras": 3, "ocultar": [[0, 1.75]], "destaque": ["código"], "correcoes": { "Tec": "Tech" } },
  "cenas": [{ "id": "erros", "nome": "\"erros\" atrás da pessoa", "tipo": "texto atrás", "ini": 2.66, "fim": 4.5 }],
  "zooms": [[5.27, 1.14]]
}
```

`legendas` deve espelhar as regras da composição (`HIDE`, `KEY`, correções) para os blocos do painel baterem com o
vídeo. **Ao terminar cada versão, atualize o `painel.json`** — cenas, zooms e legendas — senão o painel mostra a
versão anterior.

Escritos pelo painel, em `<projeto>/painel/`:

- `ajustes.json` — rascunho (não mexa).
- `quadros/*.jpg` — prints do feedback.
- `pedido-NNN.md` / `.json` — o pedido. O `.md` já traz o passo a passo; o `.json` tem `mudancas` (com `de`/`para`),
  `feedback` (com `t`, `fim`, `tipo`, `texto`, `regiao` normalizada 0–1, `imagem`), `globais` e o `estado` completo.
- `status.json` — o painel grava `pendente`; **o editor grava** `aplicando` ao começar e
  `{"estado":"pronto","pedido":N,"video":"<mp4 relativo à raiz>","resumo":"…"}` ao terminar. O painel avisa e
  oferece recarregar com a versão nova.

## Como aplicar um pedido

1. `status.json` → `aplicando`.
2. Mudou corte ou velocidade → `keep.json`, `cut.py`, retranscreva e **desloque** cenas, zooms, legendas e cues.
3. Legendas/cenas/zooms → composição → `build.mjs` → `lint` → `snapshot` nos tempos afetados (olhe os prints).
4. Só SFX mudou → `cues.json` e mix + loudness, sem re-renderizar.
5. Feedback por quadro → abra o print; se a intenção não estiver clara, pergunte antes de mexer.
6. Render, mix, QC (regras do CLAUDE.md); salve a versão anterior com sufixo (`final_v2.mp4`) antes de sobrescrever.
7. Atualize `painel.json` e grave `status.json` → `pronto`.
8. Responda com o resumo do que mudou e o que não foi possível fazer.
