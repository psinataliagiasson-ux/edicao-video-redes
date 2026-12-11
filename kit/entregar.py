"""Entrega um post pronto numa pasta do Google Drive (sincronizado em G:), para baixar no celular e postar.

Cria  <DESTINO>/<data> - <nome>/  com:
  video.mp4              (o MP4 final que o painel.json do projeto aponta)
  legenda_instagram.txt  (parte INSTAGRAM do legenda_post.txt)
  legenda_tiktok.txt     (parte TIKTOK, se houver)
  capa.jpg               (se existir <projeto>/capa/capa.jpg)

Uso:  python kit/entregar.py post01 2026-12-10 "tema do video"
Rodar de novo atualiza os arquivos (ex.: depois de aprovar a capa).
"""
import json, os, shutil, sys

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DESTINO = os.environ.get("ENTREGA_DESTINO", "G:/Meu Drive/Prontos pra postar")  # ajuste para a sua pasta


def main():
    if len(sys.argv) < 4:
        sys.exit(__doc__)
    proj, data, nome = sys.argv[1:4]
    pdir = os.path.join(RAIZ, proj)
    painel = json.load(open(os.path.join(pdir, "painel.json"), encoding="utf-8"))
    video = os.path.normpath(os.path.join(pdir, painel["video"]))
    out = os.path.join(DESTINO, f"{data} - {nome}")
    os.makedirs(out, exist_ok=True)

    shutil.copyfile(video, os.path.join(out, "video.mp4"))
    print("video.mp4  <-", os.path.basename(video))

    leg = open(os.path.join(pdir, "legenda_post.txt"), encoding="utf-8").read()
    partes = {"INSTAGRAM": "", "TIKTOK": ""}
    atual = None
    for linha in leg.splitlines():
        if linha.strip() in partes:
            atual = linha.strip(); continue
        if atual: partes[atual] += linha + "\n"
    for k, v in partes.items():
        if v.strip():
            open(os.path.join(out, f"legenda_{k.lower()}.txt"), "w", encoding="utf-8").write(v.strip() + "\n")
            print(f"legenda_{k.lower()}.txt")

    capa = os.path.join(pdir, "capa", "capa.jpg")
    if os.path.exists(capa):
        shutil.copyfile(capa, os.path.join(out, "capa.jpg")); print("capa.jpg")
    print("ok ->", out)


if __name__ == "__main__":
    main()
