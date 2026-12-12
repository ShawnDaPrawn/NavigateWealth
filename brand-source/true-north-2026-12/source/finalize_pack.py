import sys,json,re,io,xml.etree.ElementTree as ET
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT.parents[1]/".brand-build/python"))
from svglib.svglib import svg2rlg
from reportlab.graphics import renderPDF
from reportlab.pdfgen import canvas
from PIL import Image
NS="http://www.w3.org/2000/svg"; ET.register_namespace("",NS)
p=ROOT/"05-guides/social-overview.svg"; tree=ET.parse(p); root=tree.getroot()
for i,g in list(enumerate(list(root))):
    if g.tag!="{"+NS+"}g" or g.find("{"+NS+"}title") is None: continue
    tr=g.attrib.get("transform",""); m=re.fullmatch(r"translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)",tr)
    if not m: continue
    x,y,s=map(float,m.groups()); rect=g.find("{"+NS+"}rect")
    w=float(rect.attrib["width"]);h=float(rect.attrib["height"])
    nested=ET.Element("{"+NS+"}svg",{"x":str(x),"y":str(y),"width":str(w*s),"height":str(h*s),"viewBox":f"0 0 {w} {h}","overflow":"hidden"})
    nested.extend(list(g));root.remove(g);root.insert(i,nested)
tree.write(p,encoding="utf-8",xml_declaration=False)
pdf=canvas.Canvas(str(ROOT/"05-guides/Navigate-Wealth-Identity-Guide.pdf"),pagesize=(800,550))
pdf.setTitle("Navigate Wealth | True North Identity")
for name in ["identity-overview","social-safe-areas","monochrome-and-micro"]:
    d=svg2rlg(str(ROOT/f"05-guides/{name}.svg"));pdf.saveState();pdf.scale(800/d.width,550/d.height);renderPDF.draw(d,pdf,0,0);pdf.restoreState();pdf.showPage()
pdf.save()
jobs=[]
for theme in ["color-on-light","color-on-dark"]:
    folder=ROOT/"06-web"/theme;folder.mkdir(parents=True,exist_ok=True)
    bg="#FFFFFF" if theme.endswith("light") else "#000000"
    iconmaster=(ROOT/f"01-vector-masters/{theme}/icon-micro.svg").read_text()
    (folder/"favicon.svg").write_text(iconmaster)
    avatar=Image.open(ROOT/f"04-social/youtube/{theme}/profile-800x800.png").convert("RGBA")
    for name,size in [("apple-touch-icon",180),("android-chrome",192),("android-chrome",512)]:
        avatar.resize((size,size),Image.Resampling.LANCZOS).save(folder/f"{name}-{size}x{size}.png")
    icons=[Image.open(ROOT/f"02-png/{theme}/icon-{n}px.png").convert("RGBA") for n in [16,24,32,48,64,128,256]]
    icons[-1].save(folder/"favicon.ico",format="ICO",sizes=[(n,n) for n in [16,24,32,48,64,128,256]],append_images=icons[:-1])
    master=(ROOT/f"01-vector-masters/{theme}/combined-horizontal.svg").read_text()
    m=re.search(r'viewBox="0 0 ([\d.]+) ([\d.]+)"',master);mw,mh=map(float,m.groups())
    inner=re.sub(r'^<svg[^>]*>','',master).rsplit("</svg>",1)[0]
    for name,w,h in [("open-graph",1200,630),("email-logo",600,120)]:
        aw=w*.74 if name=="open-graph" else w*.94;ah=h*.42 if name=="open-graph" else h*.80;s=min(aw/mw,ah/mh)
        x=(w-mw*s)/2;y=(h-mh*s)/2
        content=f'<svg xmlns="{NS}" width="{w}" height="{h}" viewBox="0 0 {w} {h}"><title>Navigate Wealth {name}</title><rect width="{w}" height="{h}" fill="{bg}"/><g transform="translate({x} {y}) scale({s})">{inner}</g></svg>'
        path=folder/f"{name}-{w}x{h}.svg";path.write_text(content)
        jobs.append({"input":str(path),"output":str(path.with_suffix(".png")),"width":w,"height":h})
jobs.append({"input":str(ROOT/"05-guides/social-overview.svg"),"output":str(ROOT/"05-guides/social-overview.png"),"width":1630,"height":1800})
(ROOT/"source/final-jobs.json").write_text(json.dumps(jobs,indent=2))
print("Updated guide scale, clipped contact-sheet previews; prepared web extras.")

