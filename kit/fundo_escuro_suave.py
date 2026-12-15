# Escurece o fundo com máscara esfumada (sem borda recortada). GROW<0 recua para dentro da pessoa: a borda do
# cabelo e a parede vizinha escurecem juntas num degradê, então não aparece halo claro nos fios.
import sys, subprocess, numpy as np
from scipy import ndimage as nd
src, matte, out = sys.argv[1], sys.argv[2], sys.argv[3]
K=float(sys.argv[4]) if len(sys.argv)>4 else 0.55
GROW=int(sys.argv[5]) if len(sys.argv)>5 else 22     # px de folga ao redor da pessoa
SOFT=float(sys.argv[6]) if len(sys.argv)>6 else 16   # esfumado (sigma, px)
n=int(sys.argv[7]) if len(sys.argv)>7 else 0
ss=sys.argv[8] if len(sys.argv)>8 else "0"
W,H=1080,1920
ps=subprocess.Popen(["ffmpeg","-v","error","-ss",ss,"-i",src,"-f","rawvideo","-pix_fmt","rgb24","-"],stdout=subprocess.PIPE)
pm=subprocess.Popen(["ffmpeg","-v","error","-ss",ss,"-i",matte,"-vf","alphaextract","-f","rawvideo","-pix_fmt","gray","-"],stdout=subprocess.PIPE)
enc=["-c:v","libx264","-crf","10","-preset","slow","-pix_fmt","yuv420p","-g","15"] if out.endswith(".mp4") else ["-c:v","png"]
po=subprocess.Popen(["ffmpeg","-v","error","-y","-f","rawvideo","-pix_fmt","rgb24","-s",f"{W}x{H}","-r","30","-i","-",*enc,out],stdin=subprocess.PIPE)
i=0
while True:
    b=ps.stdout.read(W*H*3); a=pm.stdout.read(W*H)
    if len(b)<W*H*3 or len(a)<W*H: break
    rgb=np.frombuffer(b,np.uint8).reshape(H,W,3).astype(np.float32)
    al=np.frombuffer(a,np.uint8).reshape(H,W)[::2,::2]>40
    m=(nd.distance_transform_edt(~al)<=GROW/2) if GROW>=0 else (nd.distance_transform_edt(al)>-GROW/2)  # folga (+) ou recuo (−)
    m=nd.gaussian_filter(m.astype(np.float32),SOFT/2)
    m=np.repeat(np.repeat(m,2,0),2,1)
    y=rgb*K; mu=y.mean(-1,keepdims=True); dark=mu+(y-mu)*0.9
    outp=m[...,None]*rgb+(1-m[...,None])*dark
    po.stdin.write(np.clip(outp,0,255).astype(np.uint8).tobytes())
    i+=1
    if n and i>=n: break
po.stdin.close(); po.wait(); print("frames",i)
