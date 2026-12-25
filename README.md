# Fractal zoom generator

Pick some settings, press **Generate**, and get a deep fractal zoom as an MP4 with
a soundtrack composed from the same spot in the fractal. The music also exports as
[Strudel](https://strudel.cc) code. Everything runs in your browser on your own
graphics card; nothing is uploaded.

## Run it

```sh
npm start        # needs Node 20+, no install step
```

Open http://localhost:5173 in a current Chrome, Edge, Safari or Firefox. (The page
must be served; opening `index.html` as a file will not work.)

## What you can set

| Group | Settings |
| --- | --- |
| Zoom | Fractal (Mandelbrot, cubic, Burning Ship, tricorn), where to dive, length of the video and music (10 min by default, 15 s to 20 min), speed, direction, destination, spin |
| Colour | Palette, colour bands, colour drift, relief, flash on the beat |
| Music | Style, key, scale, tempo, busyness, brightness, echo and room, how closely it follows the fractal, which layers play |
| Output | Size (720p to 4K, vertical, square), frame rate, detail, how many videos to make |

The **seed** decides the location and the tune. The same seed and settings always
give the same video. **Surprise me** changes everything except the output settings.

**Length** is the running time of the finished video and its soundtrack, rounded to
whole 4-bar phrases so the two always line up. How long rendering takes depends on your
graphics card, the size and the **Detail** setting; an estimate appears once it starts.
A 10-minute 1080p video is a file of roughly 800 MB.

Keep the tab open while it renders. You can queue more videos meanwhile. Finished
videos live only in the tab, so save the ones you want.

## Strudel export

Each video has *Open in Strudel*, *Copy* and *Save* buttons. The code is one `stack` per
section joined with `arrange`, one cycle per bar. Notes, rhythm, levels and filter
settings match the soundtrack exactly. The sound itself will differ a little: Strudel
plays its own synths, effects and TR-909 samples, and the app has its own versions.

## How it works

- `src/scout.js` walks into the fractal's edge at random and locks on to the exact centre of a hidden mini-set.
- `src/math.js` does the arbitrary-precision orbit; pixels are computed as small offsets from it (perturbation with rebasing and a series skip).
- `src/renderer.js` computes one "plate" per 2× of zoom on the GPU, then draws each frame by sliding between plates.
- `src/music.js` composes one score. `src/synth.js` plays it and `src/strudel.js` writes it as code.
- `src/worker.js` runs the job; `src/encode.js` writes the MP4 with WebCodecs.

Depth limits are about 10^66 for the Mandelbrot set, 10^42 for the cubic and 10^48 for the others.

## Tests

```sh
npm install      # only needed for tests
npm test
```

They compare the fast zoom maths with exact arithmetic, and run the exported code
through the real Strudel engine to check it plays the same notes as the soundtrack.

`vendor/mp4-muxer.mjs` is [mp4-muxer](https://github.com/Vanilagy/mp4-muxer) 5.2.2 (MIT).
