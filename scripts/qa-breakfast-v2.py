import pathlib, subprocess, json
from PIL import Image
ROOT=pathlib.Path(__file__).resolve().parents[1]
OUT=ROOT/'productions/breakfast-rebrand-v2'
FF=next((ROOT/'.local-tools/imageio_ffmpeg/binaries').glob('ffmpeg*.exe'))
movie=OUT/'breakfast-rebrand-v2.mp4'
times=[1.5,14,24,34,42,51]
sheet=Image.new('RGB',(972,1152))
for i,t in enumerate(times):
 file=OUT/f'qa-{i+1}.jpg'
 subprocess.run([str(FF),'-v','error','-y','-ss',str(t),'-i',str(movie),'-frames:v','1',str(file)],check=True)
 with Image.open(file) as frame:sheet.paste(frame.resize((324,576)),((i%3)*324,(i//3)*576))
sheet.save(OUT/'contact-sheet.jpg')
report=subprocess.run([str(FF),'-hide_banner','-i',str(movie),'-af','volumedetect','-vn','-f','null','-'],capture_output=True,text=True)
(OUT/'validation.txt').write_text(report.stderr,encoding='utf-8')
print(report.stderr[-2500:])
print('Final size:',movie.stat().st_size)
