# Packs downloaded CC0 scans into web/src/app/scans: <slug>-color.jpg, -normal.jpg, -arm.jpg
import os, json
from PIL import Image, ImageOps, ImageStat
import sys
# Usage: python3 tools/scans/pack-scans.py <ambientCG 1K-JPG folder> <Poly Haven 1K folder> <out folder>
A, P, OUT = (d.rstrip('/') + '/' for d in sys.argv[1:4])
L=[('metal-brushed','acg','Metal009',0),('metal-brushed-fine','acg','Metal012',0),('metal-brushed-circular','acg','Metal051A',0),
('metal-scratched','acg','Metal038',0),('metal-cast','acg','Metal006',0),('metal-rough','acg','Metal050B',0),('powder-coat','acg','Metal029',0),
('diamond-plate','acg','DiamondPlate008A',0),('carbon-fibre','acg','Fabric004',0),('plastic-textured','acg','Plastic018A',1),('plastic-smooth','acg','Plastic012A',1),
('rubber-speckled','acg','Rubber001',0),('rubber','acg','Rubber004',1),('leather-black','acg','Leather032',0),('leather-smooth','acg','Leather037',0),
('leather-brown','ph','brown_leather',0),('leather-tan','ph','fabric_leather_02',0),('leather-white','ph','leather_white',1),
('suede','ph','scuba_suede',1),('linen','ph','rough_linen',1),('denim','ph','denim_fabric',0),
('oak','ph','oak_veneer_01',0),('walnut','ph','walnut_veneer',0),('plywood','ph','plywood',0),('concrete','ph','concrete_floor_02',0),('rusty-metal','ph','rusty_metal_02',0)]
def acg(i,m):
    f=f'{A}{i}_1K-JPG_{i}_1K-JPG_{m}.jpg'; return Image.open(f) if os.path.exists(f) else None
meta={}
for slug,src,i,tint in L:
    if src=='acg':
        col=acg(i,'Color').convert('RGB'); nor=acg(i,'NormalGL').convert('RGB'); r=acg(i,'Roughness').convert('L')
        ao=acg(i,'AmbientOcclusion'); me=acg(i,'Metalness')
        ao=ao.convert('L') if ao else Image.new('L',r.size,255); me=me.convert('L') if me else Image.new('L',r.size,255)
        arm=Image.merge('RGB',(ao.resize(r.size),r,me.resize(r.size)))
    else:
        col=Image.open(f'{P}{i}_diff.jpg').convert('RGB'); nor=Image.open(f'{P}{i}_nor_gl.jpg').convert('RGB'); arm=Image.open(f'{P}{i}_arm.jpg').convert('RGB')
    gain=1.0
    if tint:
        g=ImageOps.grayscale(col); lin=[((v/255)**2.2) for v in range(256)]
        h=g.histogram(); mean=sum(lin[v]*n for v,n in enumerate(h))/sum(h)
        k=0.8/mean; lut=[min(255,round(255*min(1,lin[v]*k)**(1/2.2))) for v in range(256)]
        col=Image.merge('RGB',[g.point(lut)]*3); gain=1.25
    # Metal scans: base colour is the reflectance; dark scans (linear mean under 0.5) read as black
    # metal, so they are lifted to a steel-like 0.55 keeping their variation.
    if slug.startswith(('metal','diamond')):
        lin=[((v/255)**2.2) for v in range(256)]; g=ImageOps.grayscale(col); h=g.histogram()
        mean=sum(lin[v]*n for v,n in enumerate(h))/sum(h)
        if mean<0.5:
            k=0.55/mean; lut=[min(255,round(255*min(1,lin[v]*k)**(1/2.2))) for v in range(256)]
            col=col.point(lut*3); print(slug,'lifted',round(mean,3))
    col.resize((1024,1024),Image.LANCZOS).save(f'{OUT}{slug}-color.jpg',quality=84,optimize=True,progressive=True)
    nor.resize((1024,1024),Image.LANCZOS).save(f'{OUT}{slug}-normal.jpg',quality=90,optimize=True)
    arm.resize((512,512),Image.LANCZOS).save(f'{OUT}{slug}-arm.jpg',quality=88,optimize=True)
    # mean roughness and metal, so presets can report them
    st=ImageStat.Stat(arm.resize((64,64)))
    meta[slug]={'source':src,'id':i,'tint':bool(tint),'gain':gain,'rough':round(st.mean[1]/255,2),'metal':round(st.mean[2]/255,2)}
json.dump(meta,open(OUT + 'scans.json','w'),indent=1)
print(json.dumps(meta))
