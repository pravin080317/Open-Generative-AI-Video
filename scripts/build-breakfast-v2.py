"""Cinematic revision: generated photography, unhurried voice, word-timed captions."""
import asyncio, json, pathlib, re, subprocess, sys, math, random, wave, array
ROOT=pathlib.Path(__file__).resolve().parents[1]
OUT=ROOT/'productions/breakfast-rebrand-v2'; ASSETS=OUT/'assets'
ASSETS.mkdir(parents=True,exist_ok=True)
sys.path.insert(0,str(ROOT/'.local-tools'))
import edge_tts
FF=next((ROOT/'.local-tools/imageio_ffmpeg/binaries').glob('ffmpeg*.exe'))
LINES=[
 'Your parents wanted you taller. Advertisers wanted this tin in your kitchen. Guess who had the bigger budget? Not Grandma. The chocolate tin.',
 'Ragi porridge. Turmeric milk. Grandma had a breakfast menu before brands gave breakfast a marketing department.',
 'In eighties India, television turned nutrition into aspiration. Happy children. Proud parents. A shiny tin promising more.',
 'The clever bit? Sell the dream of a better child. Suddenly, plain milk needed a supporting actor.',
 'To be fair, these powders can contain nutrients. But flip the tin. The plot twist is on the back.',
 'In twenty twenty-three, Bournvita reported seven point five grams of added sugar per twenty-gram serving. That is over a third of the powder. Formulas change. Read the label. Grandma wants a recount.'
]
LABELS=['GUESS WHO HAD THE BIGGER BUDGET?','GRANDMA HAD NO MARKETING TEAM.','1980s / SELLING ASPIRATION','PLAIN MILK NEEDED A SUPPORTING ACTOR?','FLIP THE TIN.','7.5 g ADDED SUGAR / 20 g POWDER']
def run(args,**kw): return subprocess.run([str(FF),'-hide_banner','-loglevel','error','-y',*args],check=True,**kw)
def duration(p):
 r=subprocess.run([str(FF),'-i',str(p)],capture_output=True,text=True)
 h,m,s=map(float,re.search(r'Duration: (\d+):(\d+):(\d+\.\d+)',r.stderr).groups())
 return 3600*h+60*m+s
async def voices():
 for i,line in enumerate(LINES):
  audio=ASSETS/f'voice-{i+1}.mp3'; meta=ASSETS/f'words-{i+1}.json'
  if audio.exists() and meta.exists():continue
  words=[]
  with audio.open('wb') as f:
   async for part in edge_tts.Communicate(line,'en-US-AndrewMultilingualNeural',rate='+0%',boundary='WordBoundary').stream():
    if part['type']=='audio':f.write(part['data'])
    elif part['type']=='WordBoundary':words.append(part)
  meta.write_text(json.dumps(words),encoding='utf-8')
  print(f'Voice {i+1}: {duration(audio):.2f}s',flush=True)
 (OUT/'script.json').write_text(json.dumps(dict(lines=LINES,labels=LABELS,voice='en-US-AndrewMultilingualNeural'),indent=2),encoding='utf-8')

def ass_time(t):
 c=round(t*100)
 return f'{c//360000}:{c//6000%60:02}:{c//100%60:02}.{c%100:02}'
def srt_time(t):
 m=round(t*1000)
 return f'{m//3600000:02}:{m//60000%60:02}:{m//1000%60:02},{m%1000:03}'
def soundbed(lengths):
 # Original restrained documentary pulse with gentle transition swishes.
 rng=random.Random(42); boundaries=[]; t=0
 for length in lengths[:-1]:t+=length;boundaries.append(t)
 samples=array.array('h'); sr=48000; previous=0
 for n in range(sr*60):
  t=n/sr; beat=t%1.25; freq=[55,55,65.406,49][int(t/10)%4]
  bass=.022*math.sin(2*math.pi*freq*t)*math.exp(-beat*5)
  pad=.006*(math.sin(2*math.pi*110*t)+.5*math.sin(2*math.pi*164.81*t))
  noise=rng.uniform(-1,1); high=noise-previous; previous=noise
  swish=sum(.015*high*max(0,1-abs(t-b)/.20) for b in boundaries)
  envelope=min(1,t/1.5,max(0,(60-t)/1.5))
  samples.append(round((bass+pad+swish)*envelope*32767))
 if sys.byteorder!='little':samples.byteswap()
 with wave.open(str(OUT/'original-score.wav'),'wb') as w:
  w.setnchannels(1);w.setsampwidth(2);w.setframerate(sr);w.writeframes(samples.tobytes())
def render():
 ds=[duration(ASSETS/f'voice-{i+1}.mp3') for i in range(6)]
 # Keep natural voice timing; time-scale the whole project only if absolutely needed.
 if sum(ds)>58.8:raise RuntimeError(f'Voice needs a shorter script: {sum(ds)} seconds; no artificial speedup applied.')
 extra=(60-sum(ds))/6; lengths=[d+extra for d in ds]
 header='''[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 2

[V4+ Styles]
Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding
Style: Caption,Arial,66,&H00FFFFFF,&H0000FFFF,&H00100D0B,&H80000000,-1,0,0,0,100,100,0,0,1,4,2,2,80,80,320,1
Style: Tag,Arial,28,&H00FFFFFF,&H0000FFFF,&H00202020,&H80000000,0,0,0,0,100,100,1,0,1,1,0,7,64,64,100,1
Style: Reveal,Arial,93,&H0053DFFF,&H0000FFFF,&H00100D0B,&H80000000,-1,0,0,0,100,100,0,0,1,4,2,5,80,80,0,1

[Events]
Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text
'''
 events=[]; cues=[]; elapsed=0
 for i,seconds in enumerate(lengths):
  source=ASSETS/f'scene-{i+1}.png'
  if not source.exists():raise FileNotFoundError(source)
  words=json.loads((ASSETS/f'words-{i+1}.json').read_text())
  for j in range(0,len(words),3):
   group=words[j:j+3]; start=elapsed+group[0]['offset']/1e7
   end=elapsed+(words[j+3]['offset']/1e7 if j+3<len(words) else (group[-1]['offset']+group[-1]['duration'])/1e7+.1)
   phrase=' '.join(w['text'] for w in group)
   events.append(f'Dialogue: 1,{ass_time(start)},{ass_time(end)},Caption,,0,0,0,,{phrase}')
   cues.append(f'{len(cues)+1}\n{srt_time(start)} --> {srt_time(end)}\n{phrase}\n')
  tag='HISTORICAL RECONSTRUCTION' if i<4 else ('ILLUSTRATIVE PRODUCT SHOT' if i==4 else '2023 EXAMPLE / FORMULAS CHANGE')
  events.append(f'Dialogue: 0,{ass_time(elapsed)},{ass_time(elapsed+seconds)},Tag,,0,0,0,,{tag}')
  if i==0:
   events.append(f'Dialogue: 0,0:00:00.00,0:00:03.20,Reveal,,0,0,0,,{{\\an8\\pos(540,230)\\fs78}}WHO SOLD YOUR PARENTS\\N{{\\c&H0053DFFF&}}THE “HEALTH” DRINK?')
  if i==5:
   events.append(f'Dialogue: 0,{ass_time(elapsed+1)},{ass_time(elapsed+seconds-1)},Reveal,,0,0,0,,7.5 g ADDED SUGAR\\N{{\\fs48}}PER 20 g POWDER\\N{{\\fs30}}BOURNVITA / 2023 STATEMENT')
  frames=round(seconds*30)
  # Three reframings per scene, maintaining a subtle moving camera between cuts.
  z=f'1.02+0.00022*on+if(gte(on,{int(frames*.38)}),0.09,0)+if(gte(on,{int(frames*.72)}),0.07,0)'
  vf=f"scale=1200:2134:force_original_aspect_ratio=increase,crop=1200:2134,zoompan=z='{z}':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d={frames}:s=1080x1920:fps=30,setsar=1"
  clip=OUT/f'scene-{i+1}.mp4'
  newest=max(source.stat().st_mtime,(ASSETS/f'voice-{i+1}.mp3').stat().st_mtime,pathlib.Path(__file__).stat().st_mtime)
  cache=OUT/f'scene-{i+1}.cache.json'
  signature=dict(seconds=seconds,sourceTime=newest,filter=vf)
  if not clip.exists() or not cache.exists() or json.loads(cache.read_text())!=signature:
   run(['-i',str(source),'-i',str(ASSETS/f'voice-{i+1}.mp3'),'-vf',vf,'-af','apad,loudnorm=I=-16:TP=-1.5:LRA=9','-t',str(seconds),'-c:v','libx264','-preset','fast','-crf','19','-pix_fmt','yuv420p','-c:a','aac','-ar','48000','-ac','2',str(clip)])
   cache.write_text(json.dumps(signature))
  elapsed+=seconds
  print(f'Rendered scene {i+1}: {seconds:.2f}s',flush=True)
 (OUT/'captions.ass').write_text(header+'\n'.join(events),encoding='utf-8')
 (OUT/'captions.srt').write_text('\n'.join(cues),encoding='utf-8')
 (OUT/'timeline.txt').write_text('\n'.join(f"file 'scene-{i+1}.mp4'" for i in range(6)))
 soundbed(lengths)
 run(['-f','concat','-safe','1','-i','timeline.txt','-i','original-score.wav','-filter_complex','[0:v]ass=captions.ass[v];[0:a][1:a]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95,afade=t=out:st=59.5:d=0.5[a]','-map','[v]','-map','[a]','-t','60','-c:v','libx264','-preset','fast','-crf','19','-c:a','aac','-movflags','+faststart','breakfast-rebrand-v2.mp4'],cwd=OUT)
 run(['-v','error','-xerror','-i',str(OUT/'breakfast-rebrand-v2.mp4'),'-f','null','-'])
 print(OUT/'breakfast-rebrand-v2.mp4')

if __name__=='__main__':
 if '--render' in sys.argv:render()
 else:asyncio.run(voices())



