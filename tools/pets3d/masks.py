"""Cuts the front, side and back view out of each picture sheet.

Usage, in a scratch folder: python3 masks.py <folder with the sheets>
The sheets are named 93230.jpg to 93235.jpg (not in this repository, see
ASSETS.md). Needs onnxruntime and isnet.onnx in the scratch folder: the
isnet-general-use model from the rembg project's GitHub release v0.0.0.
"""
import sys
import numpy as np, onnxruntime as ort, os
from PIL import Image,ImageDraw,ImageOps
U=os.path.join(sys.argv[1],'')
S={'tangelo':'93235','fox':'93234','panda':'93233','bunny':'93232','cat':'93231','dog':'93230'}
# front/side/back x ranges, native px
X={'tangelo':[(0,960),(960,1840),(1720,2688)],'fox':[(60,940),(960,1830),(1770,2620)],'panda':[(20,1000),(1000,1690),(1700,2640)],'bunny':[(80,950),(1030,1680),(1740,2600)],'cat':[(100,960),(850,1700),(1730,2590)],'dog':[(40,950),(960,1720),(1740,2640)]}
s=ort.InferenceSession('isnet.onnx')
for p,f in S.items():
    im=Image.open(U+f+'.jpg').convert('RGB'); os.makedirs('pets/'+p,exist_ok=True)
    for n,(a,b) in zip(['front','side','back'],X[p]):
        c=im.crop((a,80,b,1440))
        if n=='side' and p in('cat','dog'): c=ImageOps.mirror(c)
        side=max(c.size); q=Image.new('RGB',(side,side),(255,255,255)); q.paste(c,(0,0))
        x=np.asarray(q.resize((1024,1024),3),np.float32)/255-0.5
        o=s.run(None,{s.get_inputs()[0].name:x.transpose(2,0,1)[None]})[0][0,0]; o=(o-o.min())/(o.max()-o.min())
        m=Image.fromarray((o*255).astype('uint8')).resize((side,side),3).crop((0,0)+c.size)
        c.save(f'pets/{p}/{n}.png'); m.save(f'pets/{p}/{n}_m.png')
        A=np.asarray(m)>127; ys,xx=np.where(A); print(p,n,c.size,'x',xx.min(),xx.max(),'y',ys.min(),ys.max())
        z=np.asarray(c).copy(); z[~A]=(0,90,200); i=Image.fromarray(z); d=ImageDraw.Draw(i)
        for k in range(0,i.width,50): d.line([(k,0),(k,i.height)],fill=(0,0,0) if k%100==0 else (120,120,120))
        for k in range(0,i.height,50): d.line([(0,k),(i.width,k)],fill=(0,0,0) if k%100==0 else (120,120,120))
        for k in range(0,i.width,100): d.text((k+2,2),str(k),fill=(255,255,0),font_size=22)
        for k in range(100,i.height,100): d.text((2,k+2),str(k),fill=(255,255,0),font_size=22)
        i.save(f'pets/{p}/{n}_g.png')
    w=[Image.open(f'pets/{p}/{n}_g.png') for n in('front','side','back')]
    o=Image.new('RGB',(sum(i.width for i in w),1360)); t=0
    for i in w: o.paste(i,(t,0)); t+=i.width
    o.save(f'pets/{p}/g.png')
