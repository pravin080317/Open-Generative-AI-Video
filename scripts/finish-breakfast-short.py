import json, pathlib, subprocess, textwrap
from PIL import Image
ROOT=pathlib.Path(__file__).resolve().parents[1]
OUT=ROOT/'productions/breakfast-rebrand'
FF=next((ROOT/'.local-tools/imageio_ffmpeg/binaries').glob('ffmpeg*.exe'))
p=json.loads((OUT/'project.json').read_text())
def stamp(t):
 ms=round(t*1000)
 return f'{ms//3600000:02}:{ms//60000%60:02}:{ms//1000%60:02},{ms%1000:03}'
cues=[]
for i,s in enumerate(p['scenes']):
 words=s['dialogue'].split(); chunks=[words[j:j+9] for j in range(0,len(words),9)]
 start=i*10+.1
 for chunk in chunks:
  end=min((i+1)*10,start+9.7*len(chunk)/len(words))
  cues.append(f'{len(cues)+1}\n{stamp(start)} --> {stamp(end)}\n'+textwrap.fill(' '.join(chunk),37)+'\n')
  start=end
(OUT/'render/captions.srt').write_text('\n'.join(cues),encoding='utf-8')
subprocess.run([str(FF),'-v','error','-y','-i','final.mp4','-vf',"subtitles=captions.srt:force_style='FontName=Arial,FontSize=11,Bold=1,Outline=2,MarginV=32'",'-c:v','libx264','-crf','20','-c:a','copy','-movflags','+faststart','breakfast-rebrand-60s.mp4'],cwd=OUT/'render',check=True)
subprocess.run([str(FF),'-v','error','-xerror','-i',str(OUT/'render/breakfast-rebrand-60s.mp4'),'-f','null','-'],check=True)
frames=[]
for i in range(6):
 target=OUT/'render'/f'qa-{i+1}.png'
 subprocess.run([str(FF),'-v','error','-y','-ss',str(i*10+5),'-i',str(OUT/'render/breakfast-rebrand-60s.mp4'),'-frames:v','1',str(target)],check=True)
 frames.append(Image.open(target).resize((288,512)))
sheet=Image.new('RGB',(864,1024))
for i,frame in enumerate(frames): sheet.paste(frame,((i%3)*288,(i//3)*512))
sheet.save(OUT/'render/contact-sheet.jpg')
print(OUT/'render/breakfast-rebrand-60s.mp4')

