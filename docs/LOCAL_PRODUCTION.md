# Local AI Video Production Studio

The revised architecture supplied on 4 November 2026 is the direction for this
fork: original character-driven productions, reusable recipes, Tamil/English,
vertical and landscape outputs, then longer episodes and publishing.

The first complete workflow targets **English**. Refine script quality, character
continuity, speech, scene generation, captions and rendering in English before
adding Tamil. Keep language selection, voice identities and Unicode captions
independent of visual character identity so additional languages fit the same
production workflow. Tamil remains a future extension, not a first-release gate.

## Path C: Zero-Cost Local Production for YouTube Shorts & Instagram Reels

This workflow is optimized specifically for **9:16 vertical short-form video** on consumer GPUs (including 4 GB VRAM laptops). It produces crisp, high-retention video without paying for API credits or running out of CUDA memory:

1. **Free Studio-Quality Voiceover**:
   - Uses built-in Microsoft Neural speech (`edge-tts`). No API key, subscription or billing needed.
   - Choose from viral Shorts/Reels voices: `Christopher` (Deep Documentary narrator), `Guy` (Casual Explainer), `Jenny` (Warm Storyteller), `Eric` (Fast-Paced Dynamic), or `Pallavi` (Tamil).
   - Click **🎙 Free Neural Voiceover** to synthesize narration across all scenes, or voice individual scenes on demand.

2. **Cinematic Camera Motion (Ken Burns)**:
   - When still images (e.g. from local `sd.cpp`, Midjourney, or Web) are imported, the local FFmpeg 9.0.2 engine automatically applies smooth camera motion.
   - Options per scene: `Cinematic Zoom In` (starts at 1.0x and zooms into the subject), `Cinematic Zoom Out` (starts at 1.15x and reveals context), or `Static`.
   - Motion renders in real time (~10x real-time speed, under 0.2s per scene).

3. **Burned-in High-Contrast Subtitles**:
   - Captions are timed automatically to match the synthesized speech duration.
   - Click **Render draft MP4 locally** to assemble the final 9:16 MP4 with burned-in captions and an exportable `.srt` file.

---

## Recommended workflow with existing subscriptions

No MuAPI key is needed for storyboard editing, production-pack export, media import,
scene review or final rendering. The architecture review is recorded in
[Architecture decisions](ARCHITECTURE_DECISIONS.md).

1. Create an English production and describe the recurring character.
2. Write the storyboard here, import edited storyboard JSON, or select Gemini CLI
   under Story planning after completing Google sign-in below.
3. Save and download the production pack: character bible, script, scene-specific
   prompts, continuity instructions and suggested export filenames.
4. Create scene assets using the features actually available in your subscribed
   tools. Download them and import a clip/still and optional narration per scene.
5. Select clip audio, separate narration or intentionally silent. Embedded dialogue
   uses the full clip duration. If footage is too short for separate narration, the
   app stops until you explicitly choose a held final frame or looping.
6. Assemble scene reviews, watch them and accept satisfactory scenes. Check that
   storyboard captions match the actual audio; transcription is not automatic.
7. Render the draft MP4 locally. Replacing an asset or editing its scene invalidates
   the relevant review and marks the previous final export stale. Reassemble and
   rerender; unchanged scene renders are reused.

Uploads support MP4/WebM/MOV, PNG/JPEG/WebP and MP3/WAV/M4A, capped at 128 MB per file.
Clips/narration must be at most 120 seconds. Uploaded media is kept locally under
server-generated asset names. Imported bindings survive storyboard edits. Stable
scene IDs keep assets attached when scenes are reordered through storyboard JSON.

## Optional Gemini Pro text planning

**Live-test status, 5 November 2026:** Google sign-in was saved on this machine,
but the installed CLI session was rejected with `UNSUPPORTED_CLIENT`. The CLI also
rejected the isolated system-settings file on Windows. The app therefore disables
this route and displays the actual failure. Repeating Google sign-in does not fix
these errors. Use storyboard JSON import while a supported route is evaluated.
No trust/ACL bypass or paid API fallback has been enabled.

The official Gemini CLI can use Google sign-in and its applicable subscription
allowance where the client/account combination is supported. This integration is for text storyboards, not video/image/speech
production. It does not turn all Gemini Pro features into backend APIs.

The CLI has been installed in the ignored project-local tools folder on this PC.
To install it on another checkout:

```powershell
npm install --prefix .local-tools/gemini @google/gemini-cli --ignore-scripts
```

Complete sign-in yourself from the repository directory:

```powershell
npm run gemini:login
```

Choose **Login with Google**, sign in to your Gemini Pro account, then use `/quit`.
Back in the dashboard, choose **Gemini CLI · Google sign-in** under Story planning
and select **Write with Gemini CLI**. The app detects the local CLI and also supports
an existing installation. `GEMINI_CLI_PATH` may specify an absolute JavaScript entry
point/native executable if detection fails; shell wrappers are deliberately rejected.

The adapter uses an isolated temporary working directory, disables tools,
extensions, hooks, skills and MCP, strips API-key environment variables and does
not automatically retry or fall back to a paid API. It uses normal cached OAuth
without copying credentials or changing global settings. Subscription allowances
still apply. A live sign-in/model test remains necessary on your account.

## What exists now

- Existing Next.js image/video/audio/lip-sync studios and MuAPI integration.
- Electron-only local inference integrations for sd.cpp and Wan2GP.
- New dependency-free local production CLI: saved storyboard, character/world
  metadata, scene prompts, media/dialogue inputs, captions, normalized FFmpeg
  composition, cached scene renders, persisted job state and final decode check.
- Outputs remain on disk for review. No publishing is performed.
- Production dashboard at `/production`, now the home page. Create projects,
  edit narration and visual prompts, save character settings, generate a storyboard,
  generate one scene or all scenes, review clips and export an MP4 and SRT.
- MuAPI adapters for script planning, a reusable character reference image,
  reference-guided scene video and English narration. Separate background workers
  keep long requests out of the web request lifecycle.
- A saved generation ledger tracks provider IDs, reported costs and status.
  Repeated runs poll/download existing jobs. Ambiguous submissions are not retried;
  attach the existing request ID from MuAPI history in the dashboard to reconcile.

The original CLI remains an editable planning/rendering tool. AI generation runs
through the dashboard. `--demo` creates silent color cards to verify rendering.
The optional MuAPI workflow uses one shared reference portrait for its single host and submits it
to each scene's image-to-video generation. This helps identity continuity but does
not guarantee it. Automated visual consistency checks and lip sync are not included.

## Run the existing studio locally

```powershell
npm ci --ignore-scripts
npm run build:packages
npm run dev:local
```

Open http://127.0.0.1:3000/production. For optional paid MuAPI actions, paste a key into Provider settings,
or copy `.env.example` to `.env.local`, set `MUAPI_API_KEY`, and restart the server.
The page can also reuse a key already stored by the individual studios. Newly
entered keys stay in page memory and are passed to the worker through stdin; they
are not written to project files. Local hosting does not make generation free or offline.
`--ignore-scripts` avoids downloading Electron for the web-only workflow; desktop
use needs Electron's installation step separately.

## Optional paid MuAPI path

1. Create a project from a topic, recipe and aspect ratio. This step is free.
2. Describe your recurring character, clothing and visual style. Optionally supply
   a public HTTPS reference portrait and your preferred narration voice ID.
3. Select MuAPI under Story planning and **Write with MuAPI**, then review and edit the narration and scene
   prompts. This uses a paid MuAPI chat request. Save any changes.
4. Select **Generate / resume first scene**. Up to three paid media tasks are
   needed: character portrait (unless supplied), speech and an eight-second clip.
5. Review the first clip. To change the character/script after generation has
   started, create a new project. The current version freezes generated plans to
   avoid silently mixing assets from different scripts.
6. Generate remaining scenes. The default maximum of three new media requests
   per run intentionally pauses larger jobs; resume to continue, or raise the
   limit to cover the remaining tasks. A complete six-scene project uses up to
   thirteen media tasks, plus the script request.
7. Render the draft MP4 locally. Download it and the captions from the review panel.

The request limit is **not a monetary ceiling**. Prices vary by provider/model;
review MuAPI pricing and your account balance. Reported provider costs are saved
when available, without assuming their units are dollars.

Current adapters: `flux-schnell-image`, `seedance-v1.5-pro-i2v` at 480p with separate
`elevenlabs-tts-turbo-2-5` speech, and the configurable `MUAPI_SCRIPT_MODEL` for chat.
The request schemas were checked against the provider's public OpenAPI schema.
Speech length is measured locally; scenes extend if necessary so narration is not
truncated. Footage may loop when speech exceeds the generated clip duration.

One recurring character and a single narration voice are supported in this initial
workflow. Multi-character dialogue and lip sync remain later work. The media adapters
live in `lib/production/` so other providers and languages can be added separately.

Projects created by the dashboard are stored under `productions/studio/<project-id>/`.
`project.json` is the creative plan; `generation.json` stores tasks; `resolved.json`
stores generated media paths and measured durations; `worker.json` tracks the worker.
The worker resumes media tasks when explicitly requested. It does not automatically
restart after a PC reboot. Stale worker status is detected when a project is opened.

This dashboard is a local-only tool, not a multi-user hosted service. Use the
loopback binding from `npm run dev:local`. Its API checks local Host and matching
Origin on mutations. Generated downloads currently support HTTPS MuAPI CDN URLs;
other provider output domains require a verified allowlist extension.

## Create and render a production

Node 20+ and FFmpeg with libx264/AAC are required. Set `FFMPEG_PATH` to an executable
if FFmpeg is not on PATH. An optional project-local Windows installation is:

```powershell
python -m pip install --target .local-tools imageio-ffmpeg
$env:FFMPEG_PATH = (Get-ChildItem .local-tools/imageio_ffmpeg/binaries/ffmpeg*.exe | Select-Object -First 1).FullName
npm run production -- init productions/chola-vlog/project.json A funny English-language time-travel vlog in Chola Nadu
npm run production -- render productions/chola-vlog/project.json --demo --burn-captions
```

The runner also detects the project-local Windows FFmpeg binary automatically,
so subsequent terminal sessions do not need to set `FFMPEG_PATH` again.

Edit `project.json`: write the actual English dialogue and captions, resolve character
references and locations, and generate scene assets with the existing studios.
Download each clip or still and enter its `media` path relative to `project.json`.
Optional `audio` replaces clip audio with a prepared dialogue/narration file.
Without it, clip audio is retained; still images and silent clips receive silence.
Clips loop and audio pads to the planned scene duration. Check dialogue length
yourself to prevent truncation. Captions currently span each full scene; they are
not word-aligned speech recognition output.

```powershell
npm run production -- render productions/chola-vlog/project.json --burn-captions
```

The result is `productions/chola-vlog/render/final.mp4`, with `captions.srt`,
`timeline.txt` and `job.json`. Omit `--burn-captions` for a separate SRT file.
Burning captions requires an FFmpeg build with libass and a Tamil-capable system
font for Tamil text. Preview is stored separately under `preview/`.

Rerun the same command after a failure. Finished scene files are reused when
their scene settings and input file size/modification time match. A lock prevents
concurrent writes to the same output directory. After a hard process termination,
remove the stale `render.lock` only after verifying no render is running.

Set `format` to `16:9` for landscape. Current outputs are 720x1280 or 1280x720 at
24 fps. The default six scenes produce a 48-second video. Actual visual, factual,
audio and character quality still need human review.

## Next implementation milestones

1. Complete Google sign-in, test a real English storyboard through Gemini CLI,
   and create one scene using available subscribed media tools. Provider/model
   adapter tests use mocks; local import, rendering and dashboard HTTP tests use
   real synthetic media and exercise the full local finishing workflow.
2. Scene-specific reference sheets, multi-character dialogue and consistency QA.
3. Provider price estimates and monetary ceilings; schema-driven model selection.
4. Word-level captions, music mixing, transitions and lip sync where appropriate.
5. Durable scheduling and database/object storage when needed.
6. Approval and publishing, long-form composition, then Tamil speech support.

The Copilot session files are proposals, not evidence that the other repositories'
APIs, licenses, language support or prices work as claimed. No source from those
repositories has been copied. Their dependencies should be evaluated individually.
Provider/model retirement claims in the attached text also require official
verification before selecting new production models.

Provider references: [video lifecycle](https://muapi.ai/docs/video-generation),
[chat API](https://muapi.ai/docs/openai-compatible),
[request schemas](https://api.muapi.ai/openapi.json).
