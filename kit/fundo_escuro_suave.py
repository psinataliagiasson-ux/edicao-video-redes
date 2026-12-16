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
YT=None
HAIRZ=int(sys.argv[9]) if len(sys.argv)>9 else 300   # altura da faixa do cabelo a partir do topo da cabeça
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
    # Pessoa protegida por inteiro (recorte justo), exceto a faixa do cabelo no alto da cabeça,
    # onde vale o degradê suave (sem halo). A faixa acompanha o topo da cabeça em cada quadro.
    A=np.frombuffer(a,np.uint8).reshape(H,W).astype(np.float32)/255
    sharp=nd.gaussian_filter(nd.binary_erosion(A>0.5,iterations=3).astype(np.float32),1.5)
    rows=np.where((A>0.5).any(1))[0]
    ytop=rows[0] if len(rows) else 0
    YT=ytop if YT is None else 0.8*YT+0.2*ytop          # suaviza entre quadros (sem tremer)
    yy=np.arange(H,dtype=np.float32)[:,None]
    wtop=np.clip((YT+HAIRZ-yy)/110,0,1)
    # cachos laterais: cabelo ruivo é bem mais saturado que a pele (mesmo na sombra)
    sm=rgb[::4,::4]; R,G,B=sm[...,0],sm[...,1],sm[...,2]
    ruivo=((R-B)/(R+1)>0.5)&(R>G+12)&(sm.mean(-1)<170)&(A[::4,::4]>0.3)
    ruivo=nd.binary_opening(ruivo,iterations=1)
    wh=np.clip(nd.gaussian_filter(nd.binary_dilation(ruivo,iterations=8).astype(np.float32),5)*2,0,1)
    wh=np.repeat(np.repeat(wh,4,0),4,1)
    ws=np.maximum(wtop,wh)
    m=ws*m+(1-ws)*np.maximum(m,sharp)
    y=rgb*K; mu=y.mean(-1,keepdims=True); dark=mu+(y-mu)*0.9
    outp=m[...,None]*rgb+(1-m[...,None])*dark
    po.stdin.write(np.clip(outp,0,255).astype(np.uint8).tobytes())
    i+=1
    if n and i>=n: break
po.stdin.close(); po.wait(); print("frames",i)
