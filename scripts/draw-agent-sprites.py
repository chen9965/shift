"""Draw Shift's 24-pixel agent animation atlas. Run with Python and Pillow."""
from pathlib import Path
from PIL import Image, ImageDraw

# Each mask describes the stepped contour of a shell, one scanline at a time.
# Rows are centered horizontally. Eyes, limbs and equipment are drawn per pose.
DESIGNS = [
    # shell                     equipment   locomotion   face       shadow     shell      light
    ([8,12,14,14,14,14,12,8],   "radar",     "treads",    "visor",   "#466e82","#88c1d1","#dbf2ed"),
    ([6,10,12,14,14,12,10,6],   "ears",      "feet",      "twin",    "#9f583e","#ec9866","#ffe1aa"),
    ([6,8,10,14,16,16,12,6],    "sprout",    "feet",      "round",   "#43775f","#87c28d","#d7ecae"),
    ([10,14,16,16,16,16,14,8],  "hood",      "rollers",   "wide",    "#70638e","#b5a2cf","#efe0fc"),
    ([4,8,12,14,16,14,10,6],    "wings",     "hover",     "mono",    "#936536","#e3b45f","#fff1ba"),
    ([6,10,12,12,12,14,14,10],  "fork",      "tracks",    "visor",   "#3d7779","#77bcb5","#d8f6e1"),
    ([6,10,14,16,16,16,12,8],   "crab",      "legs",      "twin",    "#955951","#e99b8b","#ffe1c8"),
    ([14,16,16,14,12,10,8,6],   "dish",      "hover",     "wide",    "#517399","#8cbbeb","#e0edfa"),
    ([6,8,12,14,14,12,10,6],    "plume",     "legs",      "mono",    "#866381","#cc9ec0","#fae0f0"),
    ([8,12,14,16,16,14,12,8],   "port",      "treads",    "round",   "#776840","#cbb474","#f6eac4"),
    ([8,12,12,12,14,16,14,10],  "chimneys",  "tracks",    "wide",    "#54738a","#97b4c6","#e1ecf1"),
    ([6,10,12,16,16,14,10,6],   "fins",      "hover",     "visor",   "#466c9c","#95aee7","#e0e4fc"),
    ([8,14,16,16,14,14,12,8],   "horns",     "feet",      "round",   "#7a7550","#bfc28b","#f4f0c9"),
    ([10,14,14,14,14,12,10,8],  "handle",    "rollers",   "mono",    "#956743","#ddb386","#fae6c6"),
    ([4,8,12,16,16,16,12,8],    "beacon",    "legs",      "twin",    "#577787","#86bfcb","#d2eff1"),
    ([8,12,16,16,16,14,10,6],   "satellite", "hover",     "visor",   "#775c88","#bfa0d5","#eee0fc"),
]
INK = "#293542"
GLASS = "#354759"
LED = "#eaffeb"
SIZE = 24

def draw_agent(design, frame):
    widths, gear, base, face, shade, color, light = design
    tile = Image.new("RGBA", (SIZE, SIZE))
    pen = ImageDraw.Draw(tile)
    step = max(0, frame - 2)
    working = frame >= 2
    moving = working and step in (1, 2)
    lift = int(moving and base in ("hover", "feet", "legs"))
    def box(x, y, w, h, paint):
        pen.rectangle((x, y-lift, x+w-1, y+h-1-lift), fill=paint)
    def line(coords, paint):
        pen.line([(x, y-lift) for x,y in coords], fill=paint, width=1)

    if base in ("treads", "tracks", "rollers"):
        box(5,17,14,4,INK)
        box(6,18,12,2,shade)
        for x in range(6 + (step%2 if working else 0), 18, 3):
            box(x,19,1,1,light)
        if base == "rollers":
            box(10,19,4,2,(0,0,0,0))
    elif base == "hover":
        for x in (8,14):
            box(x,16,3,2,INK)
            box(x+1,18,1,1+int(moving),light)
    else:
        for index,x in enumerate((5,15)):
            offset = int(working and step%2 == index)
            box(x+1,16,2,3,INK)
            box(x,19-offset,4,2,color)
            box(x,20-offset,4,1,INK)
        if base == "legs":
            line([(5,15),(3,17),(3,19-step%2)],INK)
            line([(18,15),(20,17),(20,18+step%2)],INK)
    for row,w in enumerate(widths):
        x,y=(SIZE-w)//2,8+row
        box(x,y,w,1,INK)
        if 0 < row < len(widths)-1:
            box(x+1,y,w-2,1,shade if row >= len(widths)-2 else color)
            box(x+1,y,2,1,light if row<4 else color)
            box(x+w-3,y,2,1,shade)
    # Equipment changes the silhouette, including in monochrome.
    if gear in ("ears","horns","fins"):
        for x,dx in ((5,1),(18,-1)):
            line([(x,10),(x,5),(x+dx*3,8)],INK)
            box(x if dx==1 else x-1,7,2,3,light)
            if gear=="fins": box(x-dx*2,10,2,5,shade)
            if gear=="horns": box(x,4,1,2,shade)
    elif gear in ("radar","dish","satellite"):
        x=10 if gear=="radar" else 15
        line([(x,8),(x,6),(x+2,4)],INK)
        box(x-2,3,6,2,shade)
        box(x-1+(step%2 if working else 0),2,3,1,light)
        if gear=="satellite":
            box(2,10,3,5,shade)
            box(19,10,3,5,shade)
    elif gear in ("sprout","plume"):
        box(11,5,2,4,INK)
        box(7,3,4,2,shade)
        box(9,5,3,1,color)
        box(13,3-step%2,3,2,light)
        if gear=="plume": box(15,1,2,3,shade)
    elif gear in ("crab","wings"):
        for x,dx in ((2,1),(21,-1)):
            box(x,8-int(moving),1,5,INK)
            box(min(x,x+2*dx),10-int(moving),3,3,color)
            line([(x,13),(x+3*dx,15)],shade)
            if gear=="crab": box(x+2*dx,8-int(moving),1,2,shade)
    elif gear in ("fork","chimneys"):
        for x in (7,15):
            box(x,4,2,5,INK)
            box(x,4,2,2,light)
            if gear=="chimneys": box(x-1,5,4,1,shade)
    elif gear=="handle":
        box(8,4,8,1,INK)
        box(7,5,2,4,shade)
        box(15,5,2,4,shade)
    elif gear=="beacon":
        box(10,4,4,4,shade)
        box(11,3,2,2,light if moving else color)
    elif gear=="port":
        box(3,9,3,6,INK)
        box(3,10,2,3,light)
    elif gear=="hood":
        box(6,7,12,2,shade)
        box(5,9,14,2,light)
    blink = frame == 1
    scan = int(working and step in (2,3))
    if face in ("wide","visor"):
        box(7,11,11,4,GLASS)
        if face=="visor": box(8+scan,12,7,1 if blink else 2,LED)
        else:
            box(8+scan,12,2,1 if blink else 2,LED)
            box(14+scan,12,2,1 if blink else 2,LED)
    elif face=="mono":
        box(9,10,7,6,GLASS)
        box(10+scan,12,3,1 if blink else 2,LED)
    else:
        for x in (8,14):
            box(x,11,3,3 if face=="round" else 2,GLASS)
            box(x+scan,12,2,1 if blink else 2,LED)
    return tile

def main():
    atlas=Image.new("RGBA",(SIZE*6,SIZE*len(DESIGNS)))
    for row,design in enumerate(DESIGNS):
        for frame in range(6):
            atlas.paste(draw_agent(design,frame),(frame*SIZE,row*SIZE))
    directory=Path(__file__).resolve().parents[1]/"desktop"/"src"/"assets"
    atlas.save(directory/"agent-sprites.png",optimize=True)

if __name__ == "__main__":
    main()
