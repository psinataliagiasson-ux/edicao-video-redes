"""Capa do vídeo (1080x1920) — veja docs/capa.md.

Uso:
  python kit/capa.py quadro  VIDEO T OUT.png                 -> quadro do vídeo em resolução cheia, no tempo exato
  python kit/capa.py tratar  IN OUT.png [--modo marca|limpar] [--foco 0.5,0.4]
                                                             -> enquadra em 9:16 (preenche), limpa ruído, nitidez;
                                                                "marca" = luz e cor tratadas (padrão)
  python kit/capa.py montar  PASTA_PROJETO                   -> prepara <projeto>/capa/comp/ (template + fontes + logos)
  python kit/capa.py render  PASTA_PROJETO OUT.png           -> fotografa a composição (HyperFrames snapshot em t=0)
  python kit/capa.py exportar IN.png OUT.jpg                 -> JPG final 1080x1920 (sem subamostragem de cor)
                                                                + OUT_grade-3x4.jpg (recorte do perfil) para conferir
"""
import argparse, glob, os, shutil, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# onde estão os node_modules do HyperFrames: work/comp, kit/template ou o comp/ de algum projeto
_HF = [os.path.join(ROOT, "work", "comp"), os.path.join(ROOT, "kit", "template")] + sorted(glob.glob(os.path.join(ROOT, "*", "comp")), reverse=True)
HF = next((d for d in _HF if os.path.isdir(os.path.join(d, "node_modules", "hyperframes"))), _HF[0])

def ff(*a):
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", *a], capture_output=True, text=True)
    if r.returncode: sys.exit(r.stderr[-800:])

# tratamento de foto: limpeza moderada, sem plastificar; "marca" = neutros levemente quentes, pretos firmes, azul fiel
LIMPAR = "nlmeans=s=1.6:p=5:r=11,deband=1thr=0.01:2thr=0.01:3thr=0.01:range=16"
MARCA = ("selectivecolor=correction_method=relative:neutrals='-0.05 0.01 0.10 0':whites='0 0 0.03 0',"
         "huesaturation=saturation=-0.12:colors=r+y,"
         "curves=master='0/0.02 0.12/0.115 0.35/0.335 0.65/0.66 0.88/0.86 1/0.955',eq=contrast=1.03,vignette=angle=PI/6")

def cobrir(foco):
    fx, fy = foco
    # preenche 1080x1920 e corta o excesso centrado no foco (0–1)
    return ("scale=w='if(gt(iw/ih,1080/1920),-2,1080)':h='if(gt(iw/ih,1080/1920),1920,-2)':flags=lanczos,"
            f"crop=1080:1920:'(iw-1080)*{fx}':'(ih-1920)*{fy}'")

def main():
    p = argparse.ArgumentParser(); s = p.add_subparsers(dest="cmd", required=True)
    q = s.add_parser("quadro"); q.add_argument("video"); q.add_argument("t", type=float); q.add_argument("out")
    t = s.add_parser("tratar"); t.add_argument("inp"); t.add_argument("out"); t.add_argument("--modo", default="marca", choices=["marca", "limpar"])
    t.add_argument("--foco", default="0.5,0.5")
    m = s.add_parser("montar"); m.add_argument("proj")
    r = s.add_parser("render"); r.add_argument("proj"); r.add_argument("out")
    e = s.add_parser("exportar"); e.add_argument("inp"); e.add_argument("out")
    a = p.parse_args()

    if a.cmd == "quadro":
        ff("-ss", f"{a.t:.3f}", "-i", a.video, "-frames:v", "1", a.out)
    elif a.cmd == "tratar":
        foco = [float(x) for x in a.foco.split(",")]
        chain = f"format=yuv444p16le,{LIMPAR},{cobrir(foco)},unsharp=5:5:0.45:3:3:0" + (f",{MARCA}" if a.modo == "marca" else "") + ",format=rgb24"
        ff("-i", a.inp, "-frames:v", "1", "-vf", chain, a.out)
    elif a.cmd == "montar":
        dst = os.path.join(a.proj, "capa", "comp"); os.makedirs(os.path.join(dst, "fonts"), exist_ok=True)
        tpl = os.path.join(ROOT, "kit", "capa", "index.html")
        if not os.path.exists(os.path.join(dst, "index.html")): shutil.copy(tpl, dst)
        for f in glob.glob(os.path.join(ROOT, "biblioteca", "fontes", "*.woff2")): shutil.copy(f, os.path.join(dst, "fonts"))
        for f in ("logo-white.svg", "logo-color.svg", "symbol.svg"):
            src = os.path.join(ROOT, "biblioteca", "marca", f)
            if os.path.exists(src): shutil.copy(src, dst)
        print("ok ->", dst, "(coloque a imagem de base como fundo.jpg/png e edite index.html)")
    elif a.cmd == "render":
        comp = os.path.abspath(os.path.join(a.proj, "capa", "comp")); snaps = os.path.join(comp, "_snap")
        shutil.rmtree(snaps, ignore_errors=True)
        subprocess.run(["npx", "hyperframes", "snapshot", comp, "--at", "0.5", "--no-end", "-o", snaps], cwd=HF, shell=(os.name == "nt"), check=True)
        shot = sorted(glob.glob(os.path.join(snaps, "frame-*.png")))[0]; shutil.copy(shot, a.out); print("ok ->", a.out)
    elif a.cmd == "exportar":
        ff("-i", a.inp, "-frames:v", "1", "-vf", "scale=1080:1920:flags=lanczos,format=yuvj444p", "-q:v", "1", a.out)
        prev = a.out.rsplit(".", 1)[0] + "_grade-3x4.jpg"
        ff("-i", a.out, "-frames:v", "1", "-vf", "crop=1080:1440:0:240,format=yuvj444p", "-q:v", "2", prev)
        print("ok ->", a.out, "e", prev)

if __name__ == "__main__":
    main()
