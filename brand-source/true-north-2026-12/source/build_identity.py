import sys, math, json, io, csv, re, hashlib, html
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
BUILD = ROOT.parents[1]/".brand-build"
sys.path.insert(0, str(BUILD/"python"))
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
import uharfbuzz as hb
from svglib.svglib import svg2rlg
from reportlab.graphics import renderPDF
from reportlab.pdfgen import canvas
from reportlab.lib.colors import HexColor

INK="#0D1626"; PURPLE="#6D28D9"; WHITE="#FFFFFF"; BLACK="#000000"; IVORY="#F6F4EF"
THEMES={"color-on-light":(INK,PURPLE,WHITE),"color-on-dark":(WHITE,PURPLE,BLACK),"mono-black":(BLACK,BLACK,WHITE),"mono-white":(WHITE,WHITE,BLACK)}
jobs=[]; specs=[]
def font_instance(filename, axes):
    f=instantiateVariableFont(TTFont(ROOT/"source/fonts"/filename),axes,inplace=False)
    b=io.BytesIO(); f.save(b); data=b.getvalue()
    face=hb.Face(data); hbf=hb.Font(face); hbf.scale=(face.upem,face.upem)
    return f,hbf,face.upem
news=font_instance("Newsreader.ttf",{"wght":550,"opsz":48})
inter=font_instance("Inter.ttf",{"wght":500,"opsz":14})
def outlined(text, size, font=news, tracking=0):
    f,hbf,upm=font; glyphs=f.getGlyphSet(); names=f.getGlyphOrder()
    buf=hb.Buffer(); buf.add_str(text); buf.guess_segment_properties(); hb.shape(hbf,buf,{"kern":True,"liga":True})
    x=0; paths=[]; bounds=[]
    for info,pos in zip(buf.glyph_infos,buf.glyph_positions):
        name=names[info.codepoint]; pen=SVGPathPen(glyphs)
        matrix=(size/upm,0,0,-size/upm,(x+pos.x_offset)*size/upm,-pos.y_offset*size/upm)
        glyphs[name].draw(TransformPen(pen,matrix))
        d=pen.getCommands()
        if d:
            paths.append('<path d="'+d+'"/>')
            bp=BoundsPen(glyphs); glyphs[name].draw(TransformPen(bp,matrix))
            if bp.bounds: bounds.append(bp.bounds)
        x+=pos.x_advance+tracking*upm
    left=min(v[0] for v in bounds); top=min(v[1] for v in bounds)
    right=max(v[2] for v in bounds); bottom=max(v[3] for v in bounds)
    return f'<g transform="translate({-left:.5f} {-top:.5f})">{"".join(paths)}</g>', right-left,bottom-top

def point(r, a):
    a=math.radians(a); return (64+r*math.cos(a),64+r*math.sin(a))
def arc_shape(start,end,r=43,t=6):
    a=point(r+t/2,start); b=point(r+t/2,end); c=point(r-t/2,end); d=point(r-t/2,start)
    return f'M{a[0]:.6f},{a[1]:.6f} A{r+t/2},{r+t/2} 0 0 1 {b[0]:.6f},{b[1]:.6f} L{c[0]:.6f},{c[1]:.6f} A{r-t/2},{r-t/2} 0 0 0 {d[0]:.6f},{d[1]:.6f} Z'
def compass(neutral,accent,micro=False):
    axis=-58; u=(math.cos(math.radians(axis)),math.sin(math.radians(axis))); v=(-u[1],u[0])
    base=10 if micro else 8; half=13 if micro else 11.5; tip=61
    def needle(s):
        pts=[(64+s*u[0]*tip,64+s*u[1]*tip),(64+s*u[0]*base+v[0]*half,64+s*u[1]*base+v[1]*half),(64+s*u[0]*base-v[0]*half,64+s*u[1]*base-v[1]*half)]
        return "M"+" L".join(f"{x:.6f},{y:.6f}" for x,y in pts)+" Z"
    thick=8 if micro else 6
    return f'<g fill="{neutral}"><path d="{arc_shape(-32,96,t=thick)}"/><path d="{arc_shape(148,276,t=thick)}"/><path d="{needle(-1)}"/></g><path fill="{accent}" d="{needle(1)}"/>'
WM=outlined("Navigate Wealth",120,news,tracking=-.005)
def logo(kind,neutral,accent):
    text,tw,th=WM
    if kind in ["icon","icon-micro"]: return compass(neutral,accent,kind=="icon-micro"),128,128
    if kind=="wordmark": return f'<g fill="{neutral}">{text}</g>',tw,th
    if kind=="combined-horizontal":
        iw=156; gap=32; h=max(iw,th)
        return f'<g transform="scale({iw/128})">{compass(neutral,accent)}</g><g transform="translate({iw+gap} {(h-th)/2-2})" fill="{neutral}">{text}</g>',iw+gap+tw,h
    if kind=="combined-stacked":
        iw=190; gap=34; h=iw+gap+th; w=tw
        return f'<g transform="translate({(w-iw)/2} 0) scale({iw/128})">{compass(neutral,accent)}</g><g transform="translate(0 {iw+gap})" fill="{neutral}">{text}</g>',w,h
    raise ValueError(kind)

def svg_doc(w,h,content,title="",background=None):
    bg=f'<rect width="{w}" height="{h}" fill="{background}"/>' if background else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" role="img"><title>{html.escape(title)}</title>{bg}{content}</svg>'
def write_svg(rel,w,h,content,title="",background=None,png=False,png_width=None):
    p=ROOT/rel; p.parent.mkdir(parents=True,exist_ok=True)
    p.write_text(svg_doc(w,h,content,title,background),encoding="utf-8")
    if png:
        out=p.with_suffix(".png"); jobs.append({"input":str(p),"output":str(out),"width":png_width or int(w),"height":None})
    return p
def label(text,x,y,size=16,color=INK,tracking=.1):
    paths,w,h=outlined(text,size,inter,tracking)
    return f'<g transform="translate({x} {y})" fill="{color}">{paths}</g>'
def placed(kind,x,y,maxw,maxh,neutral=INK,accent=PURPLE,align="center"):
    c,w,h=logo(kind,neutral,accent); s=min(maxw/w,maxh/h)
    dx=x+(maxw-w*s)/2 if align=="center" else x
    dy=y+(maxh-h*s)/2
    return f'<g transform="translate({dx} {dy}) scale({s})">{c}</g>'
def line(x1,y1,x2,y2,color="#E2DDD3",width=1):
    return f'<path d="M{x1},{y1} L{x2},{y2}" fill="none" stroke="{color}" stroke-width="{width}"/>'

# Production vector masters, raster counterparts, and vector PDFs.
for theme,(n,a,bg) in THEMES.items():
    for kind in ["wordmark","combined-horizontal","combined-stacked","icon","icon-micro"]:
        c,w,h=logo(kind,n,a); pad=0 if kind.startswith("icon") else 24
        w=math.ceil(w+2*pad); h=math.ceil(h+2*pad); content=f'<g transform="translate({pad} {pad})">{c}</g>'
        p=write_svg(f"01-vector-masters/{theme}/{kind}.svg",w,h,content,f"Navigate Wealth {kind} {theme}")
        out=ROOT/f"02-png/{theme}/{kind}-transparent.png"; out.parent.mkdir(parents=True,exist_ok=True)
        jobs.append({"input":str(p),"output":str(out),"width":1024 if kind.startswith("icon") else 3000,"height":None})
        pdfpath=ROOT/f"03-pdf/{theme}/{kind}.pdf"; pdfpath.parent.mkdir(parents=True,exist_ok=True)
        proof=svg_doc(w,h,content,f"Navigate Wealth {kind}",bg)
        drawing=svg2rlg(io.BytesIO(proof.encode())); renderPDF.drawToFile(drawing,str(pdfpath),title=f"Navigate Wealth - {kind}")
        if theme.startswith("color"):
            placedp=write_svg(f"02-png/{theme}/{kind}-on-{'white' if theme.endswith('light') else 'black'}.svg",w,h,content,"Navigate Wealth",bg)
            jobs.append({"input":str(placedp),"output":str(placedp.with_suffix(".png")),"width":1024 if kind.startswith("icon") else 3000,"height":None})
    for px in [16,24,32,48,64,128,256,512]:
        kind="icon-micro" if px<32 else "icon"
        jobs.append({"input":str(ROOT/f"01-vector-masters/{theme}/{kind}.svg"),"output":str(ROOT/f"02-png/{theme}/icon-{px}px.png"),"width":px,"height":px})

def social(platform,name,w,h,theme,style="cover",maxbytes=None):
    n,a,bg=THEMES[theme]; muted="#A5A5AC" if theme.endswith("dark") else "#626873"; rule="#202027" if theme.endswith("dark") else "#E7E5E0"
    content=""
    if style=="avatar":
        s=min(w,h)*.67
        content=placed("icon",(w-s)/2,(h-s)/2,s,s,n,a)
    elif platform=="youtube" and name.startswith("channel-banner"):
        # Essential logo is wholly within 1544x423 centre safe area.
        content=placed("combined-horizontal",w/2-570,h/2-118,1140,236,n,a)
        for yy in [h/2-210,h/2+210]: content+=line(0,yy,w,yy,rule,2)
        # Quiet oversized compass field well outside essential logo.
        content+=f'<g opacity=".06" transform="translate({w-830} {h-1020}) scale(8)">{compass(n,n)}</g>'
    elif platform=="x" and name=="header":
        content=placed("combined-horizontal",450,145,850,170,n,a)
        content+=line(450,352,1310,352,rule,2)
        content+=f'<g opacity=".06" transform="translate(1030 -70) scale(5)">{compass(n,n)}</g>'
    elif platform=="linkedin" and "company-cover" in name:
        content=placed("combined-horizontal",450,70,795,116,n,a)
        content+=line(450,210,1255,210,rule,1)
        content+=f'<g opacity=".05" transform="translate(1310 -110) scale(3.2)">{compass(n,n)}</g>'
    elif platform=="linkedin" and "personal-cover" in name:
        content=placed("combined-horizontal",520,115,820,150,n,a)
        content+=line(520,304,1350,304,rule,1)
    elif style=="story":
        # Key logo at 32% height; leaves ample story/advert UI safe areas.
        content=placed("combined-stacked",w*.14,h*.24,w*.72,h*.25,n,a)
        content+=line(w*.10,h*.16,w*.90,h*.16,rule,max(1,w/700))
        content+=line(w*.10,h*.68,w*.90,h*.68,rule,max(1,w/700))
        content+=f'<g opacity=".045" transform="translate({w*.40} {h*.64}) scale({w/128*1.15})">{compass(n,n)}</g>'
    elif style=="portrait":
        content=placed("combined-stacked",w*.12,h*.24,w*.76,h*.37,n,a)
        content+=line(w*.09,h*.12,w*.91,h*.12,rule,max(1,w/700))
        content+=line(w*.09,h*.85,w*.91,h*.85,rule,max(1,w/700))
        content+=f'<g opacity=".04" transform="translate({w*.56} {h*.65}) scale({w/128*.9})">{compass(n,n)}</g>'
    elif style=="square":
        content=placed("combined-stacked",w*.11,h*.22,w*.78,h*.49,n,a)
        content+=line(w*.09,h*.10,w*.91,h*.10,rule,max(1,w/700))
        content+=line(w*.09,h*.89,w*.91,h*.89,rule,max(1,w/700))
    else:
        content=placed("combined-horizontal",w*.15,h*.34,w*.70,h*.30,n,a)
        content+=line(w*.08,h*.14,w*.92,h*.14,rule,max(1,w/700))
        content+=line(w*.08,h*.86,w*.92,h*.86,rule,max(1,w/700))
        content+=f'<g opacity=".045" transform="translate({w*.72} {h*.18}) scale({h/128*1.2})">{compass(n,n)}</g>'
    path=write_svg(f"04-social/{platform}/{theme}/{name}-{w}x{h}.svg",w,h,content,f"Navigate Wealth {platform} {name}",bg,png=True)
    specs.append({"platform":platform,"asset":name,"theme":theme,"width":w,"height":h,"file":str(path.with_suffix(".png").relative_to(ROOT)).replace("\\","/"),"max_bytes":maxbytes})
for theme in ["color-on-light","color-on-dark"]:
    social("youtube","channel-banner",2560,1440,theme,maxbytes=6000000)
    social("youtube","profile",800,800,theme,"avatar",15000000)
    social("youtube","video-endcard-4k",3840,2160,theme,maxbytes=2000000)
    social("youtube","video-thumbnail-background",1280,720,theme,maxbytes=2000000)
    social("youtube","shorts-cover",2160,3840,theme,"story",2000000)
    social("instagram","profile",1080,1080,theme,"avatar")
    social("instagram","feed-square",1080,1080,theme,"square")
    social("instagram","feed-portrait",1080,1350,theme,"portrait")
    social("instagram","story-reel-cover",1080,1920,theme,"story")
    social("x","profile",400,400,theme,"avatar",2000000)
    social("x","header",1500,500,theme,maxbytes=5000000)
    social("x","post-landscape",1600,900,theme)
    social("linkedin","company-logo",400,400,theme,"avatar",3000000)
    social("linkedin","company-cover",1512,256,theme,maxbytes=3000000)
    social("linkedin","personal-cover",1584,396,theme,maxbytes=8000000)
    social("linkedin","post-landscape",1200,627,theme,maxbytes=5000000)
    social("linkedin","post-square",1080,1080,theme,"square")
    # Video watermark: transparent isolated icon, ready to overlay.
    n,a,bg=THEMES[theme]; p=write_svg(f"04-social/youtube/{theme}/watermark-150x150.svg",150,150,placed("icon",10,10,130,130,n,a),"Navigate Wealth video watermark",png=True)
    specs.append({"platform":"youtube","asset":"watermark","theme":theme,"width":150,"height":150,"file":str(p.with_suffix(".png").relative_to(ROOT)).replace("\\","/"),"max_bytes":1000000})

# Hero overview board: plain final identity, exact vectors.
board=label("NAVIGATE WEALTH / TRUE NORTH",64,40,17,INK)
board+=label("FINAL IDENTITY / V1",1220,42,13,"#626873")
board+=line(64,86,1536,86)
board+=label("WORDMARK",64,120,14,"#626873")
board+=placed("wordmark",130,173,1340,138)
board+=line(64,368,1536,368)
board+=label("LOGO + ICON",64,405,14,"#626873")
board+=placed("combined-horizontal",64,474,1050,164)
board+=line(1150,403,1150,691)
board+=label("ICON",1207,405,14,"#626873")
board+=placed("icon",1230,465,240,240)
board+='<rect x="0" y="746" width="1600" height="354" fill="#000000"/>'
board+=placed("combined-horizontal",64,823,1010,152,WHITE,PURPLE)
board+=line(1130,800,1130,1025,"#303038")
for x,s in [(1180,130),(1332,90),(1450,56)]:
    board+=placed("icon",x,850+(130-s)/2,s,s,WHITE,PURPLE)
board+=label("WHITE BACKGROUND",64,702,12,"#626873")
board+=label("BLACK BACKGROUND",64,1038,12,"#AAAAB1")
write_svg("05-guides/identity-overview.svg",1600,1100,board,"Navigate Wealth final identity overview",WHITE,png=True)
# Multi-page vector guide from SVG proof pages.
guidepages=[]
guidepages.append(ROOT/"05-guides/identity-overview.svg")
safe=label("SOCIAL ARTWORK / SAFE AREAS",64,40,18)
safe+=label("Guides only. Upload artwork without these overlays.",64,80,18,"#626873",0)
safe+=label("YOUTUBE / 2560 x 1440",64,139,15)
scale=.45; ox=224; oy=188
safe+=f'<g transform="translate({ox} {oy}) scale({scale})"><rect width="2560" height="1440" fill="#F6F4EF"/>{placed("combined-horizontal",710,602,1140,236)}<rect x="508" y="508.5" width="1544" height="423" fill="none" stroke="{PURPLE}" stroke-width="5" stroke-dasharray="16 12"/></g>'
safe+=label("Keep the complete logo within the central 1544 x 423 area.",64,873,18,"#626873",0)
safe+=label("Profile images include circular-crop clearance.",64,923,18,"#626873",0)
safe+=label("X headers reserve the left side for the profile overlap.",64,963,18,"#626873",0)
safe+=label("Story / Reel logos remain clear of top and bottom controls.",64,1003,18,"#626873",0)
guidepages.append(write_svg("05-guides/social-safe-areas.svg",1600,1100,safe,"Social safe areas",WHITE,png=True))
mono=label("ONE COLOUR / SMALL SIZES",64,40,18)
mono+=placed("combined-horizontal",90,155,1400,170,BLACK,BLACK)
mono+='<rect x="0" y="410" width="1600" height="350" fill="#000000"/>'
mono+=placed("combined-horizontal",90,505,1400,170,WHITE,WHITE)
mono+=label("STANDARD ICON",64,822,15)
mono+=placed("icon",65,890,145,145,INK,PURPLE)
mono+=label("MICRO ICON",320,822,15)
mono+=placed("icon-micro",320,890,145,145,INK,PURPLE)
mono+=label("Use the micro drawing at 16 px and 24 px.",600,872,20,"#626873",0)
mono+=label("Keep clear space of at least 25% of the icon width.",600,927,20,"#626873",0)
mono+=label("SVG master lettering is outlined; no font installation needed.",600,982,20,"#626873",0)
guidepages.append(write_svg("05-guides/monochrome-and-micro.svg",1600,1100,mono,"Monochrome and micro logo guide",WHITE,png=True))
pdf=canvas.Canvas(str(ROOT/"05-guides/Navigate-Wealth-Identity-Guide.pdf"),pagesize=(800,550))
pdf.setTitle("Navigate Wealth | True North Identity")
for p in guidepages:
    d=svg2rlg(str(p)); pdf.saveState(); pdf.scale(800/d.width,550/d.height); renderPDF.draw(d,pdf,0,0); pdf.restoreState(); pdf.showPage()
pdf.save()

# Social overview contact sheet with exact artwork rendered as thumbnails.
sheet=label("NAVIGATE WEALTH / SOCIAL ARTWORK",52,35,20)
thumbs=[
("youtube","channel-banner",2560,1440),
("instagram","feed-square",1080,1080),
("instagram","feed-portrait",1080,1350),
("instagram","story-reel-cover",1080,1920),
("x","header",1500,500),
("linkedin","company-cover",1512,256)]
for col,theme in enumerate(["color-on-light","color-on-dark"]):
    x=52+col*790; y=95
    sheet+=label("WHITE BACKGROUND" if col==0 else "BLACK BACKGROUND",x,y,14,"#626873")
    for plat,nam,w,h in thumbs:
        p=ROOT/f"04-social/{plat}/{theme}/{nam}-{w}x{h}.svg"
        inner=re.sub(r'^<svg[^>]*>','',p.read_text()); inner=inner.rsplit('</svg>',1)[0]
        height=200 if h/w>1 else 148; width=min(710,height*w/h); xx=x
        yy=y+60
        sheet+=label(f"{plat.upper()} / {nam.upper()} / {w} x {h}",x,y+33,11,"#626873",.04)
        sheet+=f'<svg x="{xx}" y="{yy}" width="{width}" height="{h*width/w}" viewBox="0 0 {w} {h}" overflow="hidden">{inner}</svg>'
        sheet+=f'<rect x="{xx}" y="{yy}" width="{width}" height="{h*width/w}" fill="none" stroke="#DDDDE1"/>'
        y+=height+75
write_svg("05-guides/social-overview.svg",1630,1800,sheet,"Navigate Wealth social artwork overview","#F4F4F6",png=True)

# Delivery index.
(ROOT/"source/render-jobs.json").write_text(json.dumps(jobs,indent=2))
(ROOT/"source/asset-specifications.json").write_text(json.dumps(specs,indent=2))
with (ROOT/"asset-manifest.csv").open("w",newline="",encoding="utf-8") as f:
    writer=csv.DictWriter(f,fieldnames=["platform","asset","theme","width","height","file","max_bytes"]); writer.writeheader(); writer.writerows(specs)
print(json.dumps({"svg_count":len(list(ROOT.rglob("*.svg"))),"pdf_count":len(list(ROOT.rglob("*.pdf"))),"raster_jobs":len(jobs),"social_artworks":len(specs),"wordmark_dimensions":WM[1:]},indent=2))

