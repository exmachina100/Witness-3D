# Packs downloaded CC0 scans into web/src/app/scans: <slug>-color.jpg, -normal.jpg, -arm.jpg
import os, json
from PIL import Image, ImageFilter, ImageOps, ImageStat
import sys
# Usage: python3 tools/scans/pack-scans.py <ambientCG 1K-JPG folder> <Poly Haven 1K folder> <out folder>
A, P, OUT = (d.rstrip('/') + '/' for d in sys.argv[1:4])
L=[('metal-brushed','acg','Metal009',0),('metal-brushed-fine','acg','Metal012',0),('metal-brushed-circular','acg','Metal051A',0),
('metal-scratched','acg','Metal038',0),('metal-cast','acg','Metal006',0),('metal-rough','acg','Metal050B',0),('powder-coat','acg','Metal029',0),
('diamond-plate','acg','DiamondPlate008A',0),('carbon-fibre','acg','Fabric004',0),('plastic-textured','acg','Plastic018A',1),('plastic-smooth','acg','Plastic012A',1),
('rubber-speckled','acg','Rubber001',0),('rubber','acg','Rubber004',1),('leather-black','acg','Leather032',0),('leather-smooth','acg','Leather037',0),
('leather-brown','ph','brown_leather',0),('leather-tan','ph','fabric_leather_02',0),('leather-white','ph','leather_white',1),
('suede','ph','scuba_suede',1),('linen','ph','rough_linen',1),('denim','ph','denim_fabric',0),
('oak','ph','oak_veneer_01',0),('walnut','ph','walnut_veneer',0),('plywood','ph','plywood',0),('concrete','ph','concrete_floor_02',0),('rusty-metal','ph','rusty_metal_02',0),
# 2026-12-11: stone, paper and foam for the measured presets, and see-through meshes (HOLES below).
('marble-white','acg','Marble001',0),('marble-black','acg','Marble006',0),('granite','acg','Granite002A',0),('terrazzo','acg','Terrazzo005',0),
('asphalt','acg','Asphalt020S',0),('brick','acg','Bricks059',0),('clay','acg','Clay002',0),('terracotta','acg','Clay003',0),
('cardboard','acg','Cardboard002',0),('paper','acg','Paper001',0),('kraft-paper','acg','Paper006',0),('styrofoam','acg','Styrofoam001',0),
('cork','acg','Cork003',0),('osb','acg','Chipboard004',0),
('chips-dark','acg','Terrazzo003',1),
('perforated','acg','SheetMetal002',0),('wire-mesh','acg','Fence007A',1),('fine-mesh','acg','Fence008A',1),('expanded-metal','acg','MetalWalkway013',1)]
# Sets with an Opacity map: the colour file is a PNG whose alpha is the opacity (holes are cut out).
HOLES={'perforated','wire-mesh','fine-mesh','expanded-metal'}
THICKEN={'fine-mesh':7,'wire-mesh':5}
def acg(i,m):
    f=f'{A}{i}_1K-JPG_{i}_1K-JPG_{m}.jpg'; return Image.open(f) if os.path.exists(f) else None
# Sets already packed stay as they are when their source isn't in the folders given.
meta=json.load(open(OUT+'scans.json')) if os.path.exists(OUT+'scans.json') else {}
for slug,src,i,tint in L:
    if (src=='acg' and not acg(i,'Color')) or (src=='ph' and not os.path.exists(f'{P}{i}_diff.jpg')): continue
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
    col=col.resize((1024,1024),Image.LANCZOS)
    if slug in HOLES:
        op=acg(i,'Opacity').convert('L').resize((1024,1024),Image.LANCZOS).point(lambda v:255 if v>=128 else 0)
        # Thin wires vanish when the texture is seen small: thicken them a little.
        if slug in THICKEN: op=op.filter(ImageFilter.MaxFilter(THICKEN[slug]))
        # 64 colours keep the PNG small; the alpha stays a clean cut-out.
        # Colour under the holes is never seen: one flat value there compresses far better.
        col=Image.composite(col,Image.new('RGB',col.size,tuple(int(v) for v in ImageStat.Stat(col).mean)),op)
        q=col.quantize(48,method=Image.Quantize.MEDIANCUT).convert('RGB'); q.putalpha(op)
        q.save(f'{OUT}{slug}-color.png',optimize=True)
    else: col.save(f'{OUT}{slug}-color.jpg',quality=84,optimize=True,progressive=True)
    nor.resize((1024,1024),Image.LANCZOS).save(f'{OUT}{slug}-normal.jpg',quality=90,optimize=True)
    arm.resize((512,512),Image.LANCZOS).save(f'{OUT}{slug}-arm.jpg',quality=88,optimize=True)
    # mean roughness and metal, so presets can report them
    st=ImageStat.Stat(arm.resize((64,64)))
    meta[slug]={'source':src,'id':i,'tint':bool(tint),'gain':gain,'rough':round(st.mean[1]/255,2),'metal':round(st.mean[2]/255,2),**({'holes':True} if slug in HOLES else {})}
json.dump(meta,open(OUT + 'scans.json','w'),indent=1)
print(json.dumps(meta))
