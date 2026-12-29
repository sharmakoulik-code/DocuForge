# DocuForge M1 Acceptance Report

## Status

PASS for spoken-narration and real-media verification.

The narration fixture is spoken TTS audio converted to WAV. It is not human microphone
recording evidence, and it is not a sine tone. Real footage is the downloaded
`formation_of_clouds (1080p).mp4` sample, not FFmpeg `testsrc2` output.

## Deliverables

- Markdown and TXT script import
- FFprobe narration import and duration measurement
- Paragraph, beat, narration segment, and shot JSON graph
- Hybrid FFmpeg/motion-graphics foundation
- Individual scene rendering
- 1920x1080, 16:9, 30 FPS H264/AAC final assembly
- Atomic temporary-output validation
- Input hashes and FFmpeg/FFprobe tool-version manifest
- CLI and API import/storyboard/render surfaces
- Web script, narration import, and storyboard controls

## Automated verification

- 36 Vitest tests passed
- Engine and API TypeScript builds passed
- Web production build passed
- Dependency doctor passed
- Smoke MP4 validated as 1920x1080, 30 FPS, H264/AAC, 10 seconds

## Manual acceptance output

A 77.040-second mixed-documentary project was created at `projects/m1-test-film`.
The test used:

- A 77.040-second spoken WAV fixture imported through the narration importer
- FFprobe-confirmed PCM S16LE audio at 24 kHz, mono
- Markdown/TXT script import
- Twelve 5-second scenes
- Chapter transition, kinetic text, quote, timeline, map, chart, still, video and title scenes
- A Ken Burns still-image scene using `zoompan`
- A real H264 cloud-footage scene using a downloaded MP4
- Representative frame extraction for still, kinetic typography and footage scenes

Final output:

- `projects/m1-test-film/final/final.mp4`
- Duration: 77.040 seconds
- Resolution: 1920x1080
- Frame rate: 30 FPS
- Video: H264
- Audio: AAC
- File size: 3,267,246 bytes
- Output SHA-256: `7c1b45f2dfb54f965f580b04f22e7a6889e1d3def6b30c8ae58aca270d028ab3`

Narration duration:

- FFprobe: `77.040000` seconds
- PCM S16LE, 24 kHz, mono
- Narration SHA-256: `d4fdcc8f932e3566c0b851070255cf8da5e653a6eef66c5d122896ba5bb0aa61`

Duration comparison:

- Narration: `77.040000` seconds
- Final video: `77.040000` seconds
- Difference: `0.000000` seconds
- 30 FPS frame period: `0.033333` seconds
- Difference is 0 frames

Final FFprobe output:

```text
streams:
  h264: 1920x1080, 30/1
  aac: 24000 Hz, mono
format:
  duration: 77.040000
  size: 3267246
```

Real footage:

- Source: `C:\Users\ronni\Downloads\formation_of_clouds (1080p).mp4`
- SHA-256: `d251b16c4f8f8e18cc62ecc2c1260e198d80593aee82a0ba726e1cbc66b25dd2`
- H264, 1920x1080, 25 FPS, 22.880 seconds
- A representative frame was extracted at 52 seconds into the final MP4 and visually confirms cloud video footage.

Still/Ken Burns/typography verification:

- Still source SHA-256: `2043e7a3398dac28d389e2cc451544f35fbc5b25374f29ac2237e21ac049dfae`
- Still scene uses `scale`, `crop` and `zoompan`
- Representative still frame and kinetic-typography frame were extracted successfully
- The extracted kinetic frame visibly contains the `DOCUMENTARY TIMELINE` composition

The complete MP4 passed a full FFmpeg decode to the null output with no decoding errors.

## Known limitations

- The corrected spoken narration is existing spoken TTS audio converted to WAV, not a
  human user's own microphone recording.
- Chart and map scenes are currently typed text compositions, not data-bound graphical engines.
- No -16 LUFS measurement or final loudness normalization has been added.
- Persistent SQLite jobs and resumable job execution remain outside M1.
- Captioning, archive licensing, rights reporting and AI assistance remain outside M1.
- M1 does not add Kokoro, Ollama, faster-whisper, GPU dependencies or paid APIs.
