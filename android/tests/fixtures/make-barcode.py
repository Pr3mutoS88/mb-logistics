# Erzeugt ean.png (EAN-13 4006381333931) für den Kamera-Test in tests/e2e.mjs
from PIL import Image, ImageDraw
import os
L={'0':'0001101','1':'0011001','2':'0010011','3':'0111101','4':'0100011','5':'0110001','6':'0101111','7':'0111011','8':'0110111','9':'0001011'}
G={k:''.join('1' if c=='0' else '0' for c in v)[::-1] for k,v in L.items()}
R={k:''.join('1' if c=='0' else '0' for c in v) for k,v in L.items()}
P=['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL']
base='400638133393'
s=sum(int(d)*(1 if i%2==0 else 3) for i,d in enumerate(base)); code=base+str((10-s%10)%10)
bits='101'
for i,d in enumerate(code[1:7]): bits+=(L if P[int(code[0])][i]=='L' else G)[d]
bits+='01010'
for d in code[7:]: bits+=R[d]
bits+='101'
W,H=1280,720; img=Image.new('RGB',(W,H),(235,235,230)); dr=ImageDraw.Draw(img)
m=6; x0=(W-len(bits)*m)//2
dr.rectangle([x0-60,200,x0+len(bits)*m+60,540],fill=(255,255,255))
for i,b in enumerate(bits):
  if b=='1': dr.rectangle([x0+i*m,230,x0+i*m+m-1,510],fill=(0,0,0))
here=os.path.dirname(os.path.abspath(__file__))
img.save(os.path.join(here,'ean.png')); open(os.path.join(here,'code.txt'),'w').write(code)
