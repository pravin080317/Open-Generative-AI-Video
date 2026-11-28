#!/usr/bin/env node
// End-to-end production builder for the 1980s Health Drinks vs Ragi Short.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const store = require('../lib/production/store.cjs');
const tts = require('../lib/production/local-tts.cjs');
const { render, ffmpegPath } = require('./production.cjs');

const scenesData = [
  {
    id: 'scene-1',
    direction: 'Hook: High energy direct address comparing traditional vs commercial drinks',
    dialogue: 'Did you know 1980s ads tricked millions of Indian parents into ditching traditional superfoods for sugar bombs?',
    caption: 'Did you know 1980s ads tricked millions of Indian parents into ditching traditional superfoods for sugar bombs?',
    motion: 'zoom-in',
    bg: '#1a1423',
    accent: '#f39c12',
    label: '1980s HEALTH DRINK TRAP',
    emoji: '⚠️ 🥛'
  },
  {
    id: 'scene-2',
    direction: 'Tradition: Nutrient-rich Ragi and warm turmeric milk',
    dialogue: 'For generations, Indian kids grew up strong on nutrient-rich Ragi porridge and soothing warm golden turmeric milk.',
    caption: 'For generations, Indian kids grew up strong on nutrient-rich Ragi porridge and soothing warm golden turmeric milk.',
    motion: 'zoom-out',
    bg: '#2c1e11',
    accent: '#f1c40f',
    label: 'ANCESTRAL SUPERFOODS: RAGI & TURMERIC',
    emoji: '🌾 🫖'
  },
  {
    id: 'scene-3',
    direction: '1980s TV Era: Commercials promising taller, sharper, faster kids',
    dialogue: 'Then came clever 1980s TV commercials promising taller, sharper, and faster kids using glowing scientific buzzwords.',
    caption: 'Then came clever 1980s TV commercials promising taller, sharper, and faster kids using glowing scientific buzzwords.',
    motion: 'zoom-in',
    bg: '#112233',
    accent: '#00d2d3',
    label: 'THE 1980s ADVERTISING BLITZ',
    emoji: '📺 ⚡'
  },
  {
    id: 'scene-4',
    direction: 'Marketing Psychology: Weaponizing motherly guilt',
    dialogue: "They targeted motherly guilt, convincing families that plain milk was not enough without their magical chocolate powders.",
    caption: "They targeted motherly guilt, convincing families that plain milk was not enough without their magical chocolate powders.",
    motion: 'zoom-out',
    bg: '#2c1122',
    accent: '#ff6b6b',
    label: 'WEAPONIZING PARENTAL GUILT',
    emoji: '🍫 🎯'
  },
  {
    id: 'scene-5',
    direction: 'The Twist: Exposing up to 50% refined sugar content',
    dialogue: 'The dirty truth? Most of these famous health drinks contained up to fifty percent refined white sugar.',
    caption: 'The dirty truth? Most of these famous health drinks contained up to fifty percent refined white sugar.',
    motion: 'zoom-in',
    bg: '#331111',
    accent: '#ee5253',
    label: 'THE SHOCKING TRUTH: 50% REFINED SUGAR',
    emoji: '☠️ 🍬'
  },
  {
    id: 'scene-6',
    direction: 'Payoff: Swapping real nutrition for glorified dessert powder',
    dialogue: 'We swapped ancestral superfoods for glorified dessert powders. Did your parents fall for this tasty marketing trap?',
    caption: 'We swapped ancestral superfoods for glorified dessert powders. Did your parents fall for this tasty marketing trap?',
    motion: 'zoom-out',
    bg: '#1b2a1a',
    accent: '#2ed573',
    label: 'ANCESTRAL NUTRITION WINS',
    emoji: '🥣 🏆'
  }
];

async function main() {
  console.log('=== Building 60s Short: 1980s Health Drinks vs Ragi ===');
  const ffmpeg = ffmpegPath();

  // 1. Create project
  const projectId = store.create({
    topic: 'How 1980s ads tricked Indian parents into replacing Ragi with sugary drinks',
    recipe: 'HISTORY_VLOG',
    format: '9:16'
  });
  console.log('Project created:', projectId);

  const projectDir = store.folder(projectId);
  const assetsDir = path.join(projectDir, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });

  const project = store.load(projectId);
  project.characters[0].identity = 'Witty investigative journalist exposing vintage advertising tricks';
  project.characters[0].voice = 'en-US-ChristopherNeural';
  project.scenes = [];

  // Helper to measure duration
  function getDuration(file) {
    const res = spawnSync(ffmpeg, ['-hide_banner', '-i', file], { encoding: 'utf8', windowsHide: true });
    const match = res.stderr?.match(/Duration: (\d+):(\d+):(\d+\.\d+)/);
    if (!match) return 8;
    return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  }

  // 2. Synthesize audio and generate 9:16 visual cards
  for (let i = 0; i < scenesData.length; i++) {
    const s = scenesData[i];
    console.log(`Processing Scene ${i + 1}/6: ${s.id}...`);

    // A. Synthesize Voiceover
    const audioPath = path.join(assetsDir, `${s.id}.mp3`);
    await tts.synthesize(s.dialogue, audioPath, { voice: 'en-US-ChristopherNeural' });
    const audioDuration = getDuration(audioPath);
    const sceneDuration = Math.max(6, Math.ceil(audioDuration + 0.3));

    // B. Generate High-Impact 9:16 Thematic Still Card with FFmpeg
    const stillPath = path.join(assetsDir, `${s.id}.png`);
    // Create retro documentary card: 720x1280 vertical canvas
    const drawArgs = [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'lavfi',
      '-i', `color=c=${s.bg}:s=720x1280:d=1`,
      '-vf', [
        // Top banner box
        `drawbox=x=0:y=120:w=720:h=90:color=${s.accent}@0.9:t=fill`,
        // Top banner label text
        `drawtext=text='${s.label}':fontcolor=black:fontsize=24:x=(w-text_w)/2:y=155`,
        // Middle visual block
        `drawbox=x=40:y=280:w=640:h=480:color=black@0.4:t=fill`,
        `drawbox=x=40:y=280:w=640:h=480:color=${s.accent}@0.5:t=4`,
        // Large icon
        `drawtext=text='${s.emoji}':fontsize=100:x=(w-text_w)/2:y=440`,
        // Scene number pill
        `drawbox=x=40:y=820:w=120:h=45:color=${s.accent}@0.9:t=fill`,
        `drawtext=text='SCENE ${i + 1}':fontcolor=black:fontsize=20:x=60:y=833`,
        // Watermark tag
        `drawtext=text='THE 1980s FOOD CON':fontcolor=white@0.4:fontsize=18:x=(w-text_w)/2:y=1220`
      ].join(','),
      '-frames:v', '1',
      stillPath
    ];

    const cardGen = spawnSync(ffmpeg, drawArgs, { encoding: 'utf8', windowsHide: true });
    if (cardGen.status !== 0) {
      // Fallback: plain color image if font rendering is unavailable
      spawnSync(ffmpeg, ['-hide_banner', '-y', '-f', 'lavfi', '-i', `color=c=${s.bg}:s=720x1280:d=1`, '-frames:v', '1', stillPath], { windowsHide: true });
    }

    project.scenes.push({
      id: s.id,
      direction: s.direction,
      prompt: `1980s documentary investigation card. ${s.label}`,
      dialogue: s.dialogue,
      caption: s.caption,
      durationSeconds: sceneDuration,
      media: `assets/${s.id}.png`,
      audio: `assets/${s.id}.mp3`,
      motion: s.motion,
      characters: ['HOST-1'],
      location: 'LOCATION-1'
    });
  }

  // 3. Save project
  const projectFile = path.join(projectDir, 'project.json');
  store.write(projectFile, store.safeProject(project));
  console.log('Project configuration written.');

  // 4. Render Final Video with FFmpeg 9.0.2 (Ken Burns zooms + burned subtitles)
  console.log('Rendering 9:16 Short with camera motion and subtitles...');
  render(projectFile, { burn: true });

  const finalVideo = path.join(projectDir, 'render', 'final.mp4');
  const finalCaptions = path.join(projectDir, 'render', 'captions.srt');

  console.log('=== Production Complete! ===');
  console.log('Final MP4:', finalVideo);
  console.log('Captions:', finalCaptions);
  const stat = fs.statSync(finalVideo);
  console.log(`File size: ${(stat.size / 1024 / 1024).toFixed(2)} MB`);
  console.log(`Total duration: ${getDuration(finalVideo).toFixed(1)} seconds`);
  console.log(`Project ID: ${projectId}`);
}

main().catch(err => {
  console.error('Build failed:', err);
  process.exit(1);
});
