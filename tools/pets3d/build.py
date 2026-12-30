"""Builds one pet's files in models/<id>/ from its cut-out picture sheet.

Usage, in a scratch folder where masks.py has already made pets/<id>/:
    python3 /path/to/tools/pets3d/build.py tangelo
Needs numpy scipy pillow scikit-image trimesh opencv-python-headless xatlas
fast-simplification. measurements.py holds the numbers for each pet.
See docs/SCULPT_PETS.md.
"""
import numpy as np, trimesh, sys, cv2, json, struct, xatlas, fast_simplification
from skimage.measure import marching_cubes
from scipy.interpolate import PchipInterpolator as PC, splprep, splev
from scipy.ndimage import distance_transform_edt as edt, map_coordinates as mc, gaussian_filter as gf
from scipy.spatial import cKDTree
import scipy.sparse as sps
from PIL import Image
from measurements import C
name=sys.argv[1]; c=C[name]; D=f'pets/{name}/'
fx=c.get('flipx',1)
IM={};MK={}
for k in('front','side','back'):
    IM[k]=np.asarray(Image.open(D+k+'.png').convert('RGB')).astype('f4'); m=np.asarray(Image.open(D+k+'_m.png'))>127
    m=cv2.morphologyEx(m.astype('u1'),cv2.MORPH_OPEN,np.ones((9,9)))>0
    nn,lab=cv2.connectedComponents((~m).astype('u1')); bg=np.unique(np.r_[lab[0],lab[-1],lab[:,0],lab[:,-1]]); m|=~np.isin(lab,bg)
    n2,l2,st,_=cv2.connectedComponentsWithStats(m.astype('u1')); m=l2==1+np.argmax(st[1:,4]); MK[k]=m
ext={k:(np.where(m.any(1))[0][0],np.where(m.any(1))[0][-1]) for k,m in MK.items()}
Y0,Y1=ext['front']; ymap=lambda k,y:ext[k][0]+(y-Y0)*(ext[k][1]-ext[k][0])/(Y1-Y0)
def run(m,row,c0):
    r=m[int(np.clip(round(row),0,len(m)-1))]; a=int(c0)
    while a>0 and r[a-1]: a-=1
    b=int(c0)
    while b<len(r)-1 and r[b+1]: b+=1
    return a,b
def auto(rows):
    o=[]
    for y,w,f,bk in rows:
        if w is None: a,b=run(MK['front'],y,c['cx']); w=(b-a)/2
        if f is None or bk is None:
            a,b=run(MK['side'],ymap('side',y),c['cz']); f=a if f is None else f; bk=b if bk is None else bk
        o.append((y,w,f,bk))
    return o
V=6.0; cz=c['cz']; feet=Y1
xs=np.arange(-474,475,V); ys=np.arange(Y0-24,feet+20,V); zs=np.arange(-570,330,V)
X,Y,Z=[a.astype('f4') for a in np.meshgrid(xs,ys,zs,indexing='ij')]; AX=np.abs(X)
def smin(a,b,k):
    h=np.clip(.5+.5*(b-a)/k,0,1); return b+(a-b)*h-k*h*(1-h)
SM=lambda a,b,v:(lambda t:t*t*(3-2*t))(np.clip((v-a)/(b-a),0,1))
def rows(tab,x,n):
    t=np.array(tab,float); y=t[:,0]
    f=[PC(y,v)(np.clip(ys,y[0],y[-1])).astype('f4')[None,:,None] for v in t[:,1:].T]
    if len(f)==4: x=x-f[0]; f=f[1:]
    w,zf,zb=f[0],cz-f[1],cz-f[2]; c0=(zf+zb)/2*.6-4; df,db=zf-c0,c0-zb
    c0=np.clip(c0,zb+20,zf-20); df,db=zf-c0,c0-zb
    dz=np.where(Z>c0,(Z-c0)/df,(c0-Z)/db); k=(np.abs(x/w)**n+np.abs(dz)**n)**(1/n)
    d=(k-1)*np.minimum(w,np.minimum(df,db))*.95
    return np.maximum(d,np.maximum(y[0]-Y,Y-y[-1]))
def ell(x,q,r):
    a=(x-q[0])/r[0];b=(Y-q[1])/r[1];e=(Z-q[2])/r[2]
    k0=np.sqrt(a*a+b*b+e*e); return k0*(k0-1)/(np.sqrt((a/r[0])**2+(b/r[1])**2+(e/r[2])**2)+1e-6)
def chain(pts,rs,zsq,x):
    d=np.full(X.shape,1e4,'f4');T=np.zeros(X.shape,'f4'); n=len(pts)-1
    for i in range(n):
        a=np.array(pts[i],float)*[1,1,zsq];b=np.array(pts[i+1],float)*[1,1,zsq]; ab=b-a
        t=np.clip(((x-a[0])*ab[0]+(Y-a[1])*ab[1]+(Z*zsq-a[2])*ab[2])/(ab@ab),0,1)
        q=np.sqrt((x-a[0]-t*ab[0])**2+(Y-a[1]-t*ab[1])**2+(Z*zsq-a[2]-t*ab[2])**2)-(rs[i]+(rs[i+1]-rs[i])*t)
        m=q<d; d=np.where(m,q,d); T=np.where(m,(i+t)/n,T)
    return d.astype('f4'),T.astype('f4')
head=rows(auto(c['head']),X,c['n'])
for x,y,tip,rx,ry,rz,k in c['muz']:
    head=smin(head,ell(AX if x else X,(x,y,cz-tip-rz),(rx,ry,rz)),k)
ex,ey,erx,ery=c['eye']
ix=np.argmin(abs(xs-ex)); iy=np.argmin(abs(ys-ey)); ez=zs[np.where(head[ix,iy]<0)[0][-1]]+3
lk=int(erx*1.55); lx=np.linspace(-lk,lk,15); ly=np.linspace(ey-lk,ey+lk,15)
def frontz(F,PX,PY):
    q=mc(F,np.array([(PX[...,None]-xs[0])/V*np.ones(len(zs)),(PY[...,None]-ys[0])/V*np.ones(len(zs)),np.arange(len(zs))*np.ones(PX.shape+(1,))]),order=1); o=[]
    for r in q.reshape(-1,len(zs)):
        h=np.where(r<0)[0]; h=h[-1] if len(h) else 0; o.append(round(float((zs[h]+V*r[h]/(r[h]-r[min(h+1,len(r)-1)]-1e-9))/c['S']),3) if h else 0)
    return o
lidz=frontz(head,*np.meshgrid(lx-ex,ly))
head=-smin(-head,ell(AX,(ex,ey,ez-32),(erx*.95,ery*.97,50)),10)
torso=rows(auto(c['torso']),X,2.05)
legs=rows(c['leg'],AX,2.1)
fx0,fy,ft,rx,ry,rz=c['foot']; legs_f=ell(AX,(fx0,fy,cz-ft),(rx,ry,rz))
o,ty,tt0,rx,ry,rz=c['toe']
for k in(-1,0,1): legs_f=smin(legs_f,ell(AX,(fx0+k*o,ty,cz-tt0-rz),(rx,ry,rz)),8)
legs=smin(legs,legs_f,14); body=smin(torso,legs,26)
ad,at=chain(c['arm'],c['armr'],.80,AX)
if c.get('thumb'): q=c['thumb']; ad=smin(ad,ell(AX,q[:3],q[3:]),8)
x,y,z,o,rx,ry,rz=c['fing']
for k in(-1,.1,1.2): ad=smin(ad,ell(AX,(x-abs(k)*4,y,z+k*o),(rx,ry,rz)),7)
def poly2d(ctrl,us,vs):
    p=np.array(ctrl,float); tck,_=splprep(np.r_[p,p[:1]].T,s=0,per=1,k=2); q=np.array(splev(np.linspace(0,1,240),tck)).T
    sc=8; lo=np.array([us[0],vs[0]]); im=np.zeros(((len(vs))*2,(len(us))*2),'u1')
    cv2.fillPoly(im,[np.round((q-lo)/V*2).astype('i4')],1)
    return ((edt(im==0)-edt(im==1))*V/2)[::2,::2].T
if 'flop' in c:
    F0=c['flop']; g=poly2d([(cz-px,y) for px,y in F0['poly']],zs,ys)      # (z,y)
    d2=g.T[None]; ins=np.clip(-d2,0,60); my=np.array(F0['mid'],float)
    xm=np.interp(ys,my[:,0],my[:,1])[None,:,None]+F0['slope']*(-Z-60); th=F0['th'][0]+F0['th'][1]*ins*.6
    dx=np.abs(AX-xm)-th
    ear=np.sqrt(np.maximum(d2,0)**2+np.maximum(dx,0)**2)+np.minimum(np.maximum(d2,dx),0)-3
else:
    g=poly2d(c['ear'],xs,ys); g=np.where(xs[:,None]>=0,g,g[::-1]); d2=g[:,:,None]
    a,s1,x0,s2,y0=c['ezm']; t0,t1,bowl=c['eth']; yb=max(p[1] for p in c['ear'])
    zm=a-s1*(AX-x0)-s2*np.maximum(y0-Y,0); ins=np.clip(-d2,0,60)
    bk=zm-(t0+t1*ins); fr=zm+(8+.10*ins)-bowl*SM(8,34,ins)*SM(yb-65,yb-135,Y)
    dz=np.maximum(Z-fr,bk-Z); ear=np.sqrt(np.maximum(d2,0)**2+np.maximum(dz,0)**2)+np.minimum(np.maximum(d2,dz),0)-2
ear=ear.astype('f4')
if 'ball' in c:
    q=c['ball']; td=ell(X,(q[0],q[1],cz-q[2]),q[3:]).astype('f4'); tt=np.ones_like(td)
else:
    tp=PC(np.linspace(0,1,len(c['tail'])),np.array(c['tail'],float)*[fx,1,1])(np.linspace(0,1,14))
    tr=np.interp(np.linspace(0,1,14),[0,.2,.5,.85,1],c['tailr']); td,tt=chain(tp,tr,1,X)
F=smin(head,ear,14); bod=smin(smin(body,ad,20),td,14 if 'ball' in c else 16); F=np.maximum(smin(F,bod,7),Y-feet)
from scipy.ndimage import label
lb,_n=label(F<0); F=np.where((lb>0)&(lb!=np.argmax(np.bincount(lb.ravel())[1:])+1),3,F).astype('f4'); F+=1e-3*(np.abs(F)<1e-4)
v,f,_,_=marching_cubes(F,0,spacing=(V,)*3); org=np.array([xs[0],ys[0],zs[0]]); v+=org
m=trimesh.Trimesh(v,f); print('raw watertight',m.is_watertight); trimesh.smoothing.filter_taubin(m,iterations=8)
v,f=fast_simplification.simplify(m.vertices.astype('f4'),m.faces.astype('i4'),target_count=21000)
S=c['S']; toW=lambda p:np.c_[p[:,0]/S,(feet-p[:,1])/S,p[:,2]/S]
W=toW(v); mm=trimesh.Trimesh(W,f,process=False); mm.fix_normals()
if mm.volume<0: mm.invert()
f=np.array(mm.faces); n=np.array(mm.vertex_normals)
print(name,'watertight',mm.is_watertight,'winding',mm.is_winding_consistent)
fc=v[f].mean(1); gi=((fc-org)/V).T; G=np.stack([mc(q,gi,order=1,mode='nearest') for q in np.gradient(F)],1)*[1,-1,1]; bad=(mm.face_normals*G).sum(1)<0; print('against the shape',bad.sum(),'at',np.round(fc[bad][:4]))
idx=((v-org)/V).T; s0={k:mc(a,idx,order=1,mode='nearest') for k,a in dict(head=head.astype('f4'),ear=ear,torso=body.astype('f4'),legs=legs.astype('f4'),trunk=torso.astype('f4'),arm=ad.astype('f4'),armt=at,tail=td,tailt=tt).items()}
# ---------- texture
T=2048
vm,fi,uv=xatlas.parametrize(W.astype('f4'),f.astype('u4'),n.astype('f4')); uvp=uv*T
fid=np.full((T,T),-1,'i4');B=np.zeros((T,T,3),'f4')
for k,(a,b,e) in enumerate(fi):
    p=uvp[[a,b,e]]; lo=np.maximum(np.floor(p.min(0)-1).astype(int),0); hi=np.minimum(np.ceil(p.max(0)+1).astype(int),T-1)
    x,y=np.meshgrid(np.arange(lo[0],hi[0]+1)+.5,np.arange(lo[1],hi[1]+1)+.5)
    d=(p[1,1]-p[2,1])*(p[0,0]-p[2,0])+(p[2,0]-p[1,0])*(p[0,1]-p[2,1])
    if abs(d)<1e-9: continue
    w0=((p[1,1]-p[2,1])*(x-p[2,0])+(p[2,0]-p[1,0])*(y-p[2,1]))/d; w1=((p[2,1]-p[0,1])*(x-p[2,0])+(p[0,0]-p[2,0])*(y-p[2,1]))/d; w2=1-w0-w1
    q=(w0>-.02)&(w1>-.02)&(w2>-.02); yy,xx=(y[q]-.5).astype(int),(x[q]-.5).astype(int); fid[yy,xx]=k; B[yy,xx]=np.c_[w0[q],w1[q],w2[q]]
M=fid>=0; FF=fi[fid[M]]; bb=B[M][:,:,None]; at_=lambda A:(A[vm][FF]*bb).sum(1)
P=at_(v.astype('f4'));N=at_(n.astype('f4'));N/=np.linalg.norm(N,axis=1,keepdims=True)+1e-9; s={k:at_(a[:,None])[:,0] for k,a in s0.items()}
def fill(im,ok):
    i=edt(~ok,return_distances=False,return_indices=True); r=im[i[0],i[1]]; g=np.stack([gf(r[...,q],3) for q in range(3)],-1); return np.where(ok[...,None],im,g)
er=lambda m,k:edt(m)>k
inp=lambda im,m,r=6:cv2.inpaint(np.clip(im,0,255).astype('u1'),(m*255).astype('u1'),r,cv2.INPAINT_TELEA).astype('f4')
samp=lambda im,x,y:cv2.remap(im,x.astype('f4'),y.astype('f4'),cv2.INTER_LINEAR,borderMode=cv2.BORDER_REPLICATE)
def patch(im,m,src,k=30):
    a=np.clip(edt(~m)/k,0,1);a=1-a*a*(3-2*a); return im*(1-a[...,None])+src*a[...,None]
def pmask(p,sh):
    i=np.zeros(sh,'u1');cv2.fillPoly(i,[np.array(p,'i4')],1);return i>0
fr=IM['front'];H,Wd=fr.shape[:2];yy,xx=np.mgrid[:H,:Wd].astype('f4'); cx=c['cx']
fm=fr.copy()
if c['lo']:
    U=np.array(c['up'],float);L=np.array(c['lo'],float); uy=np.interp(xx[0]-cx,U[:,0],PC(U[:,0],U[:,1])(U[:,0])); 
    uu=PC(U[:,0],U[:,1])(np.clip(xx[0]-cx,U[0,0],U[-1,0])); ll=PC(L[:,0],L[:,1])(np.clip(xx[0]-cx,L[0,0],L[-1,0]))
    ins=(np.abs(xx-cx)<U[-1,0]+8)&(yy>uu[None]+1)&(yy<ll[None]+9)
    src=samp(fr,xx,np.maximum(2*(ll[None]+12)-yy,ll[None]+12)); src=np.stack([gf(src[...,q],1) for q in range(3)],-1)
    fm=patch(fr,ins,src,5)
    ln=np.exp(-((yy-uu[None]-2)/2.2)**2)*np.clip((U[-1,0]+4-np.abs(xx-cx))/14,0,1); fm*=(1-.5*ln)[...,None]
eyes=np.zeros((H,Wd),bool)
for q in(-1,1): eyes|=((xx-cx-q*ex)/(erx+13))**2+((yy-ey)/(ery+14))**2<1
if c.get('darkeye'): # keep the eye patch dark: borrow only from dark fur
    near=np.zeros((H,Wd),bool)
    for q in(-1,1): near|=((xx-cx-q*ex)/(erx+70))**2+((yy-ey)/(ery+70))**2<1
    light=cv2.dilate((near&(gf(fm.mean(2),2)>85)).astype('u1'),np.ones((9,9)))>0; eyef=inp(fm,eyes|light)
else: eyef=inp(fm,eyes)
fr2=fill(np.where(eyes[...,None],eyef,fm),er(MK['front'],c.get('er',9)))
# back view without the tail
bk=IM['back'];hb,wb_=bk.shape[:2];yb,xb=np.mgrid[:hb,:wb_].astype('f4');cb=c['cb'];be=er(MK['back'],c.get('er',9))
t0,xa,xe,t1=c['backtail']
if 'ball' in c: bk2=fill(bk,be)
elif c.get('centretail'):
    hole=(yb>t0)&(yb<t1)&(xb>xa)&(xb<xe); u=np.clip((xb-xa)/(xe-xa),0,1)[...,None]
    bk2=patch(bk,hole,samp(bk,2*xa-xb-6,yb)*(1-u)+samp(bk,2*xe-xb+6,yb)*u,18); bk2=fill(bk2,be)
else:
    sel=(yb>t0-20)&(xb>cb+25); mir=2*cb-xb; bk2=np.where(sel[...,None],samp(bk,mir,yb),bk); be=np.where(sel,samp(be.astype('f4'),mir,yb)>.5,be)
    hole=(yb>t0-20)&(yb<t1)&(xb>=xa)&(xb<=2*cb-xa); u=np.clip((xb-xa)/(2*cb-2*xa),0,1)[...,None]
    crotch=run(MK['back'],0,0); src=samp(bk2,2*xa-xb-6,yb)*(1-u)+samp(bk2,2*(2*cb-xa)-xb+6,yb)*u
    bk2=fill(patch(bk2,hole&(yb<c['torso'][-1][0]),src,18),be)
sd=IM['side'];hs,ws_=sd.shape[:2];Ys,Xs=np.mgrid[:hs,:ws_].astype('f4')
q=c['seye']; e2=((Xs-q[0])/(q[2]+6))**2+((Ys-q[1])/(q[3]+8))**2<1; sd=np.where(e2[...,None],inp(sd,e2),sd); se=er(MK['side'],9)
full=fill(sd,se)
sdT=full.copy()
if c['armpoly']:
    ap=np.array(c['armpoly'],float); x0,x1=ap[:,0].min(),ap[:,0].max(); b0,b1,yt=c['sidefill']
    bx=np.interp(Xs,[x0,x1],[b0,b1]); by=np.maximum(Ys,yt+(Ys-yt)*.3); by=ext['back'][0]+(by-ext['side'][0])*(ext['back'][1]-ext['back'][0])/(ext['side'][1]-ext['side'][0])
    sdT=patch(sdT,pmask(ap,(hs,ws_)),samp(bk2,bx,by))
ep=np.array(c['earpoly'],float); x0,x1=ep[:,0].min(),ep[:,0].max(); u=np.clip((Xs-x0-40)/(x1-x0-80),0,1)[...,None]
yy2=np.maximum(Ys+20,c['head'][3][0]+15)
xr=run(MK['side'],ymap('side',ep[:,1].max()),cz)[1]
sdH=patch(full,pmask(ep,(hs,ws_)),samp(full,x0-6-(Xs-x0)*.5,yy2)*(1-u)+samp(full,np.minimum(x1+8+(x1-Xs)*.12,xr-14),yy2)*u,22)
smp=lambda im,x,y:np.stack([mc(im[...,q],[y,x],order=1,mode='nearest') for q in range(3)],-1)
x,y,z=P.T; ax=abs(x); yS=ymap('side',y); yB=ymap('back',y)
# round the arms the pictures wrap by angle, so the outer side is fur and not a stretched edge
aq=PC(np.linspace(0,1,len(c['arm'])),np.array(c['arm'],float))(np.linspace(0,1,300)); ar=np.interp(np.linspace(0,1,300),np.linspace(0,1,len(c['armr'])),c['armr'])
_,ak=cKDTree(aq*[1,1,.8]).query(np.c_[ax,y,z*.8]); atn=np.gradient(aq,axis=0)[ak][:,:2]; atn/=np.linalg.norm(atn,axis=1,keepdims=True); apn=np.c_[atn[:,1],-atn[:,0]]
ao=np.c_[ax,y]-aq[ak][:,:2]; au=(ao*apn).sum(1); al_=(ao*atn).sum(1); ph=np.arctan2(au,np.abs(z-aq[ak][:,2])*.8+1e-6)/(np.pi/2)
wrap=np.clip((s['torso']-s['arm'])/14+.5,0,1)*(au>0); off=ar[ak]*.80*ph; axy=aq[ak][:,:2]+apn*off[:,None]+atn*al_[:,None]
xw=x*(1-wrap)+np.sign(x)*axy[:,0]*wrap; yw=y*(1-wrap)+axy[:,1]*wrap
cf=smp(fr2,cx+xw,yw);cB=smp(bk2,cb-xw,ymap('back',yw))
hp=np.minimum(s['head'],s['ear']); ishead=hp<np.minimum(np.minimum(s['torso'],s['arm']),s['tail']); istail=s['tail']<np.minimum(np.minimum(s['torso'],hp),s['arm'])
isear=np.clip((s['head']-s['ear'])/16+.3,0,1)*ishead; flop='flop' in c
cs=np.where(ishead[:,None],smp(sdH,cz-z,yS),smp(sdT,cz-z,yS))
if flop: cs=cs*(1-isear[:,None])+smp(full,cz-z,yS)*isear[:,None]
wf=(np.clip(N[:,2]+.22,0,2)/1.22)**4;wbk=(np.clip(-N[:,2]+.22,0,2)/1.22)**4;ws=np.clip(abs(N[:,0]),0,1)**4*1.3
armw=np.clip((s['torso']-s['arm'])/14+.5,0,1)*(~ishead)
if not flop: ws*=1-isear
ws*=1-armw
if flop: ws=ws*(1+3*isear*(N[:,0]*np.sign(x)>0))
crot=c['torso'][-1][0]; low=(~ishead)&(y>crot-30)
ws*=~(low&(y<fy-ry-20)&(cz-z<c['leg'][2][3]-5)); ws*=~(low&(np.sign(x)*N[:,0]*np.sign(c['leg'][2][1]-ax)>0))
if c['lo']: ws*=1-np.clip((c['up'][-1][0]+22-ax)/18,0,1)*(abs(y-c['up'][3][1]-15)<60)
if c.get('sidearm'): # Dumpling: the arm covers the flank; front and back already meet there
    ws*=np.where(~ishead,0,1)
if c.get('darkeye'): ws*=1-ishead*SM(-10,90,z)*SM(ey-170,ey-80,y)*(1-SM(ey+70,ey+140,y))
ey1=((ax-ex)/(erx*1.3))**2+((y-ey)/(ery*1.3))**2<1; ey1&=z>0; ws*=~ey1; wbk*=~ey1; wf=np.where(ey1,1,wf)
wf+=1e-4*(N[:,2]>=0)+1e-7;wbk+=1e-4*(N[:,2]<0)+1e-7
col=(cf*wf[:,None]+cB*wbk[:,None]+cs*ws[:,None])/(wf+wbk+ws)[:,None]
if istail.any():
    q=P[istail]
    if 'ball' in c:
        bq=c['ball']; bc=np.array([bq[0],bq[1],cz-bq[2]]); u=(q-bc)/np.array(bq[3:]); u/=np.linalg.norm(u,axis=1,keepdims=True)
        th=np.arccos(np.clip(-u[:,2],-1,1)); rr=np.sin(np.minimum(th,1.25))/np.maximum(np.sin(th),1e-3)
        col[istail]=smp(bk,cb-u[:,0]*rr*bq[3]*.86,ymap('back',bq[1]+u[:,1]*rr*bq[4]*.86))
    else:
        tc=np.array(c['tailc'],float); Lc=np.r_[0,np.cumsum(np.hypot(*np.diff(tc,axis=0).T))]; ci=PC(Lc/Lc[-1],tc)
        dense=PC(np.linspace(0,1,len(tp)),tp)(np.linspace(0,1,400)); _,k=cKDTree(dense).query(q);t=k/399
        tan=np.gradient(dense,axis=0)[k];tan/=np.linalg.norm(tan,axis=1,keepdims=True); sidev=np.array([1.,0,0]) if c.get('centretail') else np.cross(tan,[0,-1,0]); up=np.cross(tan,sidev); up*=np.sign((up*[0,-1,-1e-3]).sum(1))[:,None]; up/=np.linalg.norm(up,axis=1,keepdims=True)
        if c.get('centretail'): up=np.cross(sidev,tan); up/=np.linalg.norm(up,axis=1,keepdims=True); up*=np.where((np.cross(up,tan)@np.array([1.,0,0]))>0,1,1)[:,None]
        off=((q-dense[k])*up).sum(1);al=((q-dense[k])*tan).sum(1); dt=ci(t,1);dt/=np.linalg.norm(dt,axis=1,keepdims=True);nt=np.c_[dt[:,1],-dt[:,0]]
        sp=ci(t)+nt*(off*.84)[:,None]+dt*(np.clip(al,-30,30)*.8)[:,None]; col[istail]=smp(full,sp[:,0],sp[:,1])
img=np.zeros((T,T,3),'f4');img[M]=col;i=edt(~M,return_distances=False,return_indices=True);img=img[i[0],i[1]]
Image.fromarray(np.clip(img,0,255).astype('u1')).save(D+'tex.png')
Image.fromarray(np.clip(fr2,0,255).astype('u1')).save(D+'fr2.png')
# ---------- skin weights: torso head armL armR tail earL earR
vx,vy,vz=v.T; S1=s0; nk=c['neck']; hd=np.minimum(S1['head'],S1['ear'])
hw=np.where(hd<np.minimum(S1['torso'],np.minimum(S1['arm'],S1['tail'])),SM(nk+16,nk-28,vy),SM(nk-6,nk-39,vy)); lim=c['torso'][1][1]
hw=np.where((abs(vx)>lim)&(vy>nk-30)&(hd>S1['arm']),0,hw)
aw=SM(.06,.30,S1['armt'])*np.clip((S1['tail']-S1['arm'])/16+.5,0,1)*np.clip((S1['torso']-S1['arm'])/16+.5,0,1)*(1-hw)
tw=(1 if 'ball' in c else SM(0,.25,S1['tailt']))*np.clip((S1['torso']-S1['tail'])/16+.5,0,1)*(1-hw)*(1-aw)
if flop: ew=np.clip((S1['head']-S1['ear'])/24+.1,0,1)*SM(240,330,vy)
else: lo=max(p[1] for p in c['ear']); hi=min(p[1] for p in c['ear']); ew=np.clip((S1['head']-S1['ear'])/24+.1,0,1)*SM(lo-(lo-hi)*.12,lo-(lo-hi)*.55,vy)
wt=np.zeros((len(v),7)); wt[:,1]=hw*(1-ew); wt[:,5]=hw*ew*(vx<0); wt[:,6]=hw*ew*(vx>=0); wt[:,2]=aw*(vx<0); wt[:,3]=aw*(vx>=0); wt[:,4]=tw; wt[:,0]=1-wt.sum(1)
E=np.r_[f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]];A=sps.coo_matrix((np.ones(len(E)),(E[:,0],E[:,1])),shape=(len(v),)*2).tocsr();A=A+A.T;A=sps.diags(1/np.maximum(np.asarray(A.sum(1))[:,0],1))@A
for _ in range(5): wt=.5*wt+.5*(A@wt)
wt=np.clip(wt,0,1); order=np.argsort(-wt,1)[:,:4]; w4=np.take_along_axis(wt,order,1); w4=np.round(w4/w4.sum(1,keepdims=True)*255); w4[:,0]+=255-w4.sum(1)
# fur length
dist=lambda q,r:np.sqrt((((v-np.array(q))/np.array(r))**2).sum(1)); mz=c['muz'][0]
fur=np.ones(len(v)); fur*=.15+.85*SM(1.0,1.9,dist((0,mz[1]-8,cz-mz[2]-20),(mz[0]+44,60,75)))
fur*=np.where(dist((0,c['nose'][1],cz-c['muz'][2][2]-15),(c['nose'][2],c['nose'][3],50))<1.25,0,1)
for q in(-1,1): fur*=.1+.9*SM(.95,1.6,dist((q*ex,ey,ez-20),(erx,ery,80)))
fur*=np.where(vy>fy-20,.4,1); fur*=1-.55*SM(.75,1,S1['armt'])*aw; fur*=1+.35*tw
if not flop: fur*=np.where((S1['ear']<S1['head']-6)&(n[:,2]>.2),.3,1)
# paint regions: head ears belly arms feet tail
rg=np.zeros(len(v),'u1'); rg[hd<np.minimum(np.minimum(S1['torso'],S1['arm']),S1['tail'])]=0
nh=hd>=np.minimum(np.minimum(S1['torso'],S1['arm']),S1['tail']); rg[nh]=2; rg[nh&(S1['arm']<S1['torso'])]=3; rg[nh&(S1['tail']<np.minimum(S1['torso'],S1['arm']))]=5; rg[nh&(rg==2)&(vy>fy-ry-22)]=4; rg[(~nh)&(S1['ear']<S1['head']-4)]=1
rg[(~nh)&(dist((0,c['nose'][1],cz-c['muz'][2][2]-15),(c['nose'][2],c['nose'][3],50))<1)]=6
# lid + mouth pictures
k=lk; q=fr2[int(ey-k):int(ey+k),int(cx-ex-k):int(cx-ex+k)]
lo_=np.stack([gf(q[...,j],7,mode='nearest') for j in range(3)],-1); hx,hy=c.get('lidsrc',(cx-ex*.55,ey-ery-70)); d=fr[int(hy-k):int(hy+k),int(hx-k):int(hx+k)]; hi_=d-np.stack([gf(d[...,j],6) for j in range(3)],-1)
if hi_.shape!=lo_.shape: hi_=np.zeros_like(lo_)
gy_,gx_=np.mgrid[-k:k,-k:k]; em=np.clip((np.sqrt((gx_/(erx+13))**2+(gy_/(ery+14))**2)-1)/.12,0,1)[...,None]
Image.fromarray(np.clip((lo_+np.clip(hi_,-18,18)*.7)*(1-em)+q*em,0,255).astype('u1')).resize((256,256),3).save(D+'lid.png')
mouth=None
if c['lo']:
    a,b,t,u_=c['up'][0][0]-8,c['up'][-1][0]+8,min(p[1] for p in c['up'])-6,max(p[1] for p in c['lo'])+6
    Image.fromarray(fr[t:u_,cx+a:cx+b].astype('u1')).resize((256,int(256*(u_-t)/(b-a))),3).save(D+'mouth.png'); mouth=[a,t,b,u_]
gy0=min(p[1] for p in c['up'])-45; gy1=(max(p[1] for p in c['lo']) if c['lo'] else max(p[1] for p in c['up'])+80)+30; GX=np.linspace(-120,120,25);GY=np.linspace(gy0,gy1,25); grid=[]
ray=mc(F,np.array([((GX[None,:,None]*np.ones((25,1,len(zs))))-xs[0])/V,((GY[:,None,None]*np.ones((1,25,len(zs))))-ys[0])/V,np.arange(len(zs))[None,None]*np.ones((25,25,1))]),order=1)
for r in ray:
    for q in r:
        h=np.where(q<0)[0]; h=h[-1] if len(h) else 0; grid.append(round(float((zs[h]+V*q[h]/(q[h]-q[min(h+1,len(q)-1)]-1e-9))/S),3) if h else 0)
w1=lambda px,py:[round(px/S,4),round((feet-py)/S,4)]
arm=np.array(c['arm'],float); sh=arm[0]*.35+arm[1]*.65 if name=='panda' else arm[0]*.6+arm[1]*.4; paw=arm[-2]
if flop: ej=[(150)/S,(feet-250)/S,-60/S]
else: el=np.array([p for p in c['ear'] if p[1]>lo-60],float); ej=[el[:,0].mean()/S,(feet-lo+(lo-hi)*.18)/S,c['ezm'][0]/S-.05]
tj=[0,(feet-c['ball'][1])/S,(cz-c['ball'][2]+c['ball'][5]*.7)/S] if 'ball' in c else [0,(feet-c['tail'][0][1])/S,c['tail'][0][2]/S]
meta=dict(v=1,joints=dict(head=[0,round((feet-nk+20)/S,4),0],arm=[round(sh[0]/S,4),round((feet-sh[1])/S,4),round(sh[2]/S,4)],paw=[round(paw[0]/S,4),round((feet-paw[1])/S,4),round(paw[2]/S,4)],tail=[round(t,4) for t in tj],ear=[round(t,4) for t in ej]),
 eye=dict(at=[*w1(ex,ey),round(float(ez)/S,4)],r=round(erx*1.07/S,4),sy=round(ery/erx,3),ir=round(c['iris'][1]/S,4),ix=round((c['iris'][0]-ex)/S,4),lid=round(k/S,4),lidZ=lidz,colors=c['iris'][2:]),
 up=[w1(*p) for p in c['up']],lo=[w1(*p) for p in c['lo']] if c['lo'] else None,mouthBox=[*w1(mouth[0],mouth[1]),*w1(mouth[2],mouth[3])] if mouth else None,rest=c.get('rest',0),drop=c.get('drop',.2),whiskers=c['whisk'],
 face=dict(x=round(120/S,4),y0=round((feet-gy0)/S,4),y1=round((feet-gy1)/S,4),z=grid),nose=[*w1(0,c['nose'][1]),round((cz-c['muz'][2][2])/S,4)],top=round(float(W[:,1].max()),3),crown=round((feet-c['head'][1][0])/S,3),
 belly=round((cz-min(r[2] for r in auto(c['torso'])))/S,3),neck=[round((feet-nk)/S,3),round(auto(c['torso'])[1][1]/S,3)])
# ---------- pack: int16 pos, int8 normal, u16 uv, u8 joints/weights/fur/region, u16 index
nv=len(vm);bb0,bb1=W.min(0),W.max(0); pq=np.round((W[vm]-bb0)/(bb1-bb0)*65535).astype('<u2')
parts=[np.c_[pq,np.zeros(nv,'<u2')].astype('<u2'),np.round(np.clip(uv,0,1)*65535).astype('<u2'),np.c_[np.round(n[vm]*127),np.zeros(nv)].astype('i1'),order[vm].astype('u1'),w4[vm].astype('u1'),np.c_[np.round(np.clip(fur[vm]/1.4,0,1)*255),rg[vm],np.zeros((nv,2))].astype('u1'),fi.astype('<u2').reshape(-1)]
meta.update(verts=nv,index=fi.size,min=[round(float(t),5) for t in bb0],size=[round(float(t),5) for t in bb1-bb0])
open(D+'pet.bin','wb').write(b''.join(p.tobytes() for p in parts)); 
import os,shutil; OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','..','models',name,''); os.makedirs(OUT,exist_ok=True)
json.dump(meta,open(OUT+'pet.json','w'),separators=(',',':'),default=float); shutil.copy(D+'pet.bin',OUT+'pet.bin')
Image.open(D+'tex.png').save(OUT+'coat.webp',quality=84,method=5); Image.open(D+'lid.png').save(OUT+'lid.webp',quality=88)
if mouth: Image.open(D+'mouth.png').save(OUT+'mouth.webp',quality=90)

print(name,'verts',nv,'tris',len(fi),'top',meta['top'],'ez',meta['eye'],meta['joints'])
