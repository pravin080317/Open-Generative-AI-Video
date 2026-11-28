# Local production architecture decisions

Three independent architecture reviews covered production quality, provider
entitlements/cost, and local application design. The agreed next milestone is one
original 45–60 second English video, one recurring host, reviewed scenes and a
local MP4. Tamil, unattended publishing and long-form production follow later.

## Shared foundation, replaceable providers

The local app owns the creative plan, character bible, immutable imported assets,
scene bindings, reviews, job history and renderer. A subscription interface, a CLI,
an official API or a local generation engine supplies media/text to that contract.
MuAPI remains optional rather than defining the entire production workflow.

The user's ChatGPT Plus and Google AI Pro subscriptions should be used where their
supported features fit. Browser access does not establish arbitrary API entitlement.
Gemini's official CLI provides a supported Google-sign-in route for text planning;
the current app does not claim CLI image, video or speech generation support.

## First implementation

- Export a readable production pack and editable storyboard JSON.
- Optional Gemini CLI text planning using cached Google sign-in, with an isolated
  working directory and tools/extensions/hooks/MCP disabled. No paid API fallback.
- Import downloaded scene video/stills and optional narration into the local app.
- Select clip audio, separate narration, or intentionally silent output explicitly.
- Inspect streams/durations with FFmpeg before registering an upload.
- Use source clip duration for embedded dialogue. Require an explicit hold/loop
  choice when other imported footage is too short for its timeline.
- Assemble captioned scene reviews, record acceptance, and render a draft MP4.

## State and revision model

`project.json` is the editable plan with stable scene IDs and an optimistic revision
counter. `imports.json` contains immutable file IDs, SHA-256 hashes, duration/stream
metadata and editable scene bindings. Storyboard saves never delete imported media.
`prepared.json` stores imported scene reviews keyed by their creative/media inputs.
Unchanged scene renders can be reused when another scene is replaced.

`cut.json` records the render input fingerprint. Changing the plan or a binding
makes the old final cut stale; the UI and download endpoint require a new render.
An accepted scene becomes unaccepted if its inputs change. Draft rendering remains
possible before all scenes are accepted; no approval implies automatic publication.

Existing MuAPI-generated projects retain their frozen-plan/recovery rules to avoid
unintentionally resubmitting paid tasks. Refining paid-provider scene revisions is
a later change, separate from imported-media iteration.

## Practical boundaries

This is a local, single-user application. It checks loopback Host/same Origin,
streams capped uploads to server-generated filenames, validates media and only
serves registered imported files. FFmpeg processing disables network protocols.
The JSON store is adequate for this pilot; a database and durable queue can follow
when simultaneous production or scheduling requires them.

Technical validation does not prove character consistency, factual accuracy,
intelligible dialogue or storytelling quality. Those remain explicit human review
criteria for the pilot. Synthetic test media verifies assembly, not AI quality.

## Next milestones

Live verification on 5 November 2026 rejected the installed CLI session with
`UNSUPPORTED_CLIENT` and rejected the isolated settings on Windows. Detection of
an installed CLI is not evidence of working account access. The app records this
block and stops suggesting repeated sign-in. Manual storyboard import remains
the working path until a supported, isolated planning route is verified.

1. User Google sign-in and a live English storyboard through Gemini CLI.
2. One reference character and one actual scene from available subscribed tools.
3. A reviewed six-scene English pilot, then prompt/voice/template refinement.
4. Direct media API adapters with verified credits, prices and monetary budgets
   when unattended generation is worth the additional usage cost.

Official references: [Gemini CLI authentication](https://geminicli.com/docs/get-started/authentication/),
[headless mode](https://geminicli.com/docs/cli/headless/),
[quotas](https://geminicli.com/docs/resources/quota-and-pricing/),
[Google AI plans and API distinction](https://aistudio.google.com/docs/google-ai-plans).
