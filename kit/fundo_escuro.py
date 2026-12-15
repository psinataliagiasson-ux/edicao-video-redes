# Escurece só o fundo. Borda (cabelo): remove a luz da parede proporcional a quanto o pixel é parede (descontaminação).
import sys, subprocess, numpy as np
from scipy import ndimage as nd
src, matte, out = sys.argv[1], sys.argv[2], sys.argv[3]
K = float(sys.argv[4]) if len(sys.argv)>4 else 0.5   # fator de exposição do fundo
n = int(sys.argv[5]) if len(sys.argv)>5 else 0
ss = sys.argv[6] if len(sys.argv)>6 else "0"
W,H=1080,1920
HAIR=np.array([112,76,46],np.float32)   # cor do cabelo (ruivo) para medir os fios
ps=subprocess.Popen(["ffmpeg","-v","error","-ss",ss,"-i",src,"-f","rawvideo","-pix_fmt","rgb24","-"],stdout=subprocess.PIPE)
pm=subprocess.Popen(["ffmpeg","-v","error","-ss",ss,"-i",matte,"-vf","alphaextract","-f","rawvideo","-pix_fmt","gray","-"],stdout=subprocess.PIPE)
enc=["-c:v","libx264","-crf","10","-preset","slow","-pix_fmt","yuv420p","-g","15"] if out.endswith(".mp4") else ["-c:v","png"] if out.endswith(".png") else ["-c:v","ffv1"]
po=subprocess.Popen(["ffmpeg","-v","error","-y","-f","rawvideo","-pix_fmt","rgb24","-s",f"{W}x{H}","-r","30","-i","-",*enc,out],stdin=subprocess.PIPE)
def dark(x):
    y=x*K; m=y.mean(-1,keepdims=True); return m+(y-m)*0.9
i=0
while True:
    b=ps.stdout.read(W*H*3); a=pm.stdout.read(W*H)
    if len(b)<W*H*3 or len(a)<W*H: break
    rgb=np.frombuffer(b,np.uint8).reshape(H,W,3).astype(np.float32)
    al=np.frombuffer(a,np.uint8).reshape(H,W).astype(np.float32)/255
    al=nd.gaussian_filter(al,1.0)
    # cor local da parede (média do fundo perto da borda)
    bgm=(al<0.02).astype(np.float32)[::4,::4]; w=nd.gaussian_filter(bgm,8)
    wall=np.stack([nd.gaussian_filter(rgb[::4,::4,c]*bgm,8) for c in range(3)],-1)/np.maximum(w,1e-3)[...,None]
    wall=np.repeat(np.repeat(wall,4,0),4,1)
    d=np.sqrt(((rgb-wall)**2).sum(-1))
    dist=nd.distance_transform_edt(al>0.5)
    inner=nd.gaussian_filter((dist>40).astype(np.float32),6)
    d=np.sqrt(((rgb-wall)**2).sum(-1))
    lum=rgb.mean(-1); wl=wall.mean(-1)
    key=np.clip((d-10)/60,0,1)                                   # quanto o pixel é cabelo (longe da cor da parede)
    key=np.maximum(key,np.clip((lum-wl-6)/14,0,1))               # pele/objetos mais claros que a parede: preserva
    key=nd.gaussian_filter(key,0.8)
    yy=np.arange(H,dtype=np.float32)[:,None]
    wy=np.clip((1300-yy)/150,0,1)                                # só na altura do cabelo (acima dos ombros)
    # fios semitransparentes: proporção de cabelo medida pela cor do cabelo (HAIR) contra a parede
    v=HAIR[None,None,:]-wall; a_h=np.clip(((rgb-wall)*v).sum(-1)/np.maximum((v*v).sum(-1),300),0,1)
    dR=wall[...,0]-rgb[...,0]; dB=wall[...,2]-rgb[...,2]
    hairlike=np.clip((dR-0.3*dB)/(0.3*np.abs(dB)+6),0,1)        # cabelo: R cai junto com B; pele: R fica alto
    hairlike=nd.gaussian_filter(hairlike,1.0)
    wallness=np.maximum(1-key, hairlike*(1-a_h))*(1-inner)*wy
    fg=rgb-wallness[...,None]*(wall-dark(wall))                  # tira dos fios a luz da parede clara
    a_fin=al
    outp=a_fin[...,None]*fg+(1-a_fin[...,None])*dark(rgb)
    po.stdin.write(np.clip(outp,0,255).astype(np.uint8).tobytes())
    i+=1
    if n and i>=n: break
po.stdin.close(); po.wait(); print("frames",i)
