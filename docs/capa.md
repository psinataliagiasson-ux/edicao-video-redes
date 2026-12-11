# Capa do vídeo

A capa é pedida pela aba **Capa** da mesa de edição (ou direto no chat) e entregue em `<projeto>/capa/capa.jpg`.
O painel mostra a capa pronta e tem o botão **⬇ Baixar**.

## As três origens

| Origem (aba Capa) | O que chega no pedido | O que o editor faz |
|---|---|---|
| **📸 Tirar do vídeo** | `capa/quadro-<t>s.png` — o quadro exato, em resolução cheia, extraído pelo servidor (não é print de tela) | Prefira extrair de novo do **intermediário sem perda** do projeto (ex.: `tight.mp4`) no mesmo tempo, para a capa não herdar a compressão do MP4: `python kit/capa.py quadro <projeto>/tight.mp4 <t> fundo.png` |
| **🖼 Importar imagem** | `capa/importada-*.jpg/png/webp` | `python kit/capa.py tratar <imagem> fundo.png --modo marca` (ou `limpar`) e ajuste o foco com `--foco x,y` |
| **✦ Criar do zero** | sem imagem | Composição tipográfica num fundo liso (ou um quadro do vídeo como textura), na estética do perfil |

O pedido traz também **Texto na capa** (vazio = o editor decide), **Tratamento** (*estética da marca* ou *só limpar e
enquadrar*) e **Observações**.

## Formato e áreas

- **1080×1920 (9:16)**, JPG de alta qualidade, sem subamostragem de cor (`kit/capa.py exportar`).
- **Recorte do perfil (3:4):** a grade mostra só o miolo **1080×1440, de y 240 a 1680**. Título, rosto/objeto
  principal e logo ficam **dentro** desse retângulo. O `exportar` gera também `capa_grade-3x4.jpg` para conferir.
- Fora do recorte vale só fundo/continuação da imagem.

## Estética

- Tipografia: um peso forte no título × um peso leve no contraponto; rótulo pequeno em caixa alta (as fontes de
  `biblioteca/fontes/` servem: Fustat, Inter Tight, Geist, Fraunces).
- Cores: branco + **um** destaque; fundo escuro liso quando não houver imagem. Se o dono do vídeo tiver identidade
  visual (cores, fontes, logo), use a dele.
- Logo: só se o dono do vídeo fornecer o arquivo (coloque em `biblioteca/marca/`). Não use logos de outras marcas.
- Texto curto: 2 a 6 palavras. Nada de frase de agência; reaproveite a frase-tese do vídeo.
- Imagem: limpa e nítida, sem plastificar (nada de HDR, glow ou suavização de pele). Mantenha a paleta do vídeo
  para a capa conversar com o Reel.
- Legibilidade: sombra em degradê só onde fica o texto, nunca uma faixa chapada.

## Passo a passo (editor)

```bash
python kit/capa.py montar <projeto>                              # cria <projeto>/capa/comp/ com o modelo, fontes e logos
python kit/capa.py quadro <projeto>/tight.mp4 3.40 <projeto>/capa/comp/fundo.png   # ou: tratar <importada> ...
# edite <projeto>/capa/comp/index.html (textos, destaque, posição do bloco, object-position do fundo)
python kit/capa.py render <projeto> <projeto>/capa/capa_comp.png  # fotografa a composição
python kit/capa.py exportar <projeto>/capa/capa_comp.png <projeto>/capa/capa.jpg
```

Olhe `capa.jpg` **e** `capa_grade-3x4.jpg` antes de entregar (texto cortado? logo fora do recorte? rosto cortado?).
Versões anteriores: renomeie para `capa_v1.jpg`, `capa_v2.jpg`… — todas aparecem em **Capas prontas** no painel.
