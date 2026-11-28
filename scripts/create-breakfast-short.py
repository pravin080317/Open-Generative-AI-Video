"""Create a six-scene illustrated documentary using the existing local renderer."""
import asyncio, json, pathlib, subprocess, sys, textwrap
from PIL import Image, ImageDraw, ImageFont

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / 'productions' / 'breakfast-rebrand'
ASSETS = OUT / 'assets'
ASSETS.mkdir(parents=True, exist_ok=True)
sys.path.insert(0, str(ROOT / '.local-tools'))
import edge_tts

BEATS = [
 ('WHO REBRANDED\nBREAKFAST?', 'Wait. How did grandma\'s breakfast lose to a chocolate tin? Welcome to Indian advertising in the nineteen eighties. The tin had a marketing department.', 'THE TIN HAD A MARKETING DEPARTMENT.', 'A brass bowl of ragi and turmeric milk face a fictional chocolate drink tin under a spotlight; retro editorial illustration.'),
 ('GRANDMA HAD\nNO AD BUDGET.', 'Ragi porridge and turmeric milk belonged to many family kitchens. Familiar food, zero jingles. Grandma had recipes. Unfortunately, she had no advertising budget.', 'FAMILIAR FOOD. ZERO JINGLES.', 'Warm Indian kitchen, brass bowl of ragi porridge, golden turmeric milk, recipe notebook, no modern appliances.'),
 ('ENTER THE\nTELEVISION.', 'Then television brought polished families and nutrition promises into the living room. Growth became a sales pitch. Apparently, childhood now needed a product upgrade.', 'CHILDHOOD: NOW WITH AN UPGRADE?', 'Reconstruction of an Indian 1980s living room: wood-cased CRT television, aerial, patterned wallpaper and fictional health-drink advertisement.'),
 ('SELL THE DREAM.\nADD A JINGLE.', 'Picture the ad agency: wood panels, giant charts, a shiny tin. Sell parents a better future in a spoon. That is marketing, with homework anxiety.', 'A BETTER FUTURE. BY THE SPOON.', 'Satirical 1980s advertising boardroom: wood panelling, overhead projector, paper growth chart, executive silhouettes, fictional product tin.'),
 ('THE LABEL\nIS THE PLOT TWIST.', 'These products can contain nutrients. But a health halo is no ingredient list. And ads alone do not prove that every family abandoned traditional food.', 'NUTRIENTS + MARKETING: READ BOTH.', 'Investigative desk with magnifying glass, nutrition label, pencil and fictional product tin. Transition from sepia history to crisp modern teal.'),
 ('7.5 g\nADDED SUGAR', 'The twist? In twenty twenty-three, Bournvita said a twenty-gram serving contained seven point five grams of added sugar. Formulas change. Read today\'s label. Grandma wants a recount.', '2023 EXAMPLE / PER 20 g POWDER', 'Modern evidence graphic showing 7.5 grams added sugar in a 20 gram serving, explicitly dated 2023; no suggestion this is an 1980s formulation.')
]
INK='#132b30'; CREAM='#f0e7d5'; GOLD='#efb54b'; RED='#b74736'
def font(size, bold=False):
 return ImageFont.truetype('C:/Windows/Fonts/' + ('arialbd.ttf' if bold else 'arial.ttf'), size)
def text(d, xy, s, size=30, color=CREAM, bold=False):
 d.multiline_text(xy, s, font=font(size,bold), fill=color, spacing=9)
def tin(d,x,y):
 d.rounded_rectangle((x,y,x+150,y+220),18,fill=RED,outline=GOLD,width=4)
 d.rectangle((x-4,y,x+154,y+25),fill=GOLD)
 text(d,(x+18,y+65),'GROW\n& GLOW',25,bold=True)
 text(d,(x+22,y+170),'FICTIONAL',16)
def bowl(d,x,y):
 d.pieslice((x,y,x+240,y+160),0,180,fill=GOLD)
 d.ellipse((x,y+10,x+240,y+65),fill='#705244',outline=CREAM,width=3)
def milk(d,x,y):
 d.rounded_rectangle((x,y,x+95,y+155),10,fill='#d2c8b0',outline=CREAM,width=3)
 d.rectangle((x+8,y+32,x+87,y+143),fill=GOLD)
def card(i):
 im=Image.new('RGB',(720,1280),INK); d=ImageDraw.Draw(im)
 for y in range(0,1280,8): d.line((0,y,720,y),fill='#183237')
 d.rectangle((38,54,44,98),fill=GOLD)
 text(d,(60,60),'THE BREAKFAST REBRAND',24,bold=True)
 text(d,(40,145),BEATS[i][0],57,GOLD,True)
 d.rounded_rectangle((40,335,680,835),22,fill=CREAM)
 if i in (0,1):
  bowl(d,75,540); milk(d,345,460)
  if i==0: tin(d,490,460)
  else:
   d.rectangle((480,440,625,665),fill='#fff9e9',outline=INK,width=3)
   text(d,(491,467),'FAMILY\nRECIPES',23,INK,True)
   for y in range(550,640,22): d.line((495,y,610,y),fill=INK,width=2)
  text(d,(75,730),'RAGI + TURMERIC MILK',26,INK,True)
 elif i==2:
  d.rounded_rectangle((85,410,635,740),30,fill='#704f38')
  d.rounded_rectangle((108,434,520,705),28,fill=INK)
  tin(d,230,452)
  for y in range(450,700,9): d.line((115,y,512,y),fill='#294449',width=1)
  d.ellipse((551,460,600,509),fill=GOLD); d.ellipse((551,540,600,589),fill=GOLD)
  d.line((300,410,250,365),fill=INK,width=5);d.line((300,410,365,360),fill=INK,width=5)
 elif i==3:
  for x in range(50,680,55): d.line((x,345,x,825),fill='#d7c5a7',width=2)
  d.rectangle((95,390,435,630),fill='white',outline=INK,width=4)
  text(d,(120,415),'PARENTAL\nASPIRATIONS',24,INK,True)
  d.line((130,585,210,560,280,545,380,500),fill=RED,width=9)
  d.ellipse((70,625,650,770),fill='#77543e');tin(d,480,440)
  text(d,(120,785),'AD AGENCY / RECONSTRUCTION',21,INK,True)
 elif i==4:
  d.rectangle((110,390,490,765),fill='white',outline=INK,width=4)
  text(d,(135,420),'INGREDIENTS\n& NUTRITION',32,INK,True)
  for y in range(530,730,38): d.line((140,y,450,y),fill=INK,width=3)
  d.ellipse((350,540,590,780),outline=RED,width=18)
  d.line((550,740,630,815),fill=RED,width=22)
 else:
  text(d,(85,365),'BOURNVITA / 2023 STATEMENT',24,INK,True)
  text(d,(85,425),'7.5 g',110,RED,True)
  text(d,(90,560),'ADDED SUGAR',42,INK,True)
  text(d,(90,627),'PER 20 g SERVING OF POWDER',26,INK,True)
  d.rectangle((90,690,630,735),fill='#ccc2b0')
  d.rectangle((90,690,292,735),fill=RED)
  text(d,(90,758),'DATED EXAMPLE. FORMULAS CHANGE.',23,INK,True)
 text(d,(42,875),textwrap.fill(BEATS[i][2],30),30,GOLD,True)
 text(d,(42,1188),f'{i+1:02d} / 06    ILLUSTRATED DOCUMENTARY',20)
 if i in (2,3): text(d,(42,1230),'SATIRICAL RECONSTRUCTION / NOT ARCHIVE',18)
 im.save(ASSETS/f'scene-{i+1}.png')

async def main():
 scenes=[]
 ffmpeg=next((ROOT/'.local-tools/imageio_ffmpeg/binaries').glob('ffmpeg*.exe'))
 for i,(_,dialogue,_,prompt) in enumerate(BEATS):
  card(i)
  audio=ASSETS/f'scene-{i+1}.mp3'
  if not audio.exists():
   await edge_tts.Communicate(dialogue,'en-IN-PrabhatNeural',rate='+12%').save(str(audio))
  probe=subprocess.run([str(ffmpeg),'-i',str(audio)],capture_output=True,text=True)
  import re
  h,m,s=map(float,re.search(r'Duration: (\d+):(\d+):(\d+\.\d+)',probe.stderr).groups())
  duration=h*3600+m*60+s
  # Fit each complete line into its 10-second scene; leave a short breath.
  tempo=max(1,duration/9.65)
  subprocess.run([str(ffmpeg),'-v','error','-y','-i',str(audio),'-af',f'atempo={tempo},apad','-t','10',str(ASSETS/f'voice-{i+1}.wav')],check=True)
  scenes.append(dict(id=f'scene-{i+1}',durationSeconds=10,direction=prompt,prompt=prompt,dialogue=dialogue,caption=dialogue,media=f'assets/scene-{i+1}.png',audio=f'assets/voice-{i+1}.wav',motion='zoom-in' if i%2==0 else 'zoom-out'))
  print(f'Scene {i+1}: audio {duration:.2f}s, complete line fitted to 10s',flush=True)
 project=dict(version=1,topic='The Breakfast Rebrand: Indian health-drink advertising',recipe='HISTORY_VLOG',language='en',format='9:16',scenes=scenes)
 (OUT/'project.json').write_text(json.dumps(project,indent=2),encoding='utf-8')
 (OUT/'storyboard.md').write_text('\n\n'.join(f'## Scene {i+1} | {i*10}-{(i+1)*10}s\n\n{b[1]}\n\nVisual: {b[3]}' for i,b in enumerate(BEATS)),encoding='utf-8')
 subprocess.run(['node','scripts/production.cjs','render',str(OUT/'project.json')],cwd=ROOT,check=True)
 print(OUT/'render/final.mp4',flush=True)

if __name__=='__main__': asyncio.run(main())
