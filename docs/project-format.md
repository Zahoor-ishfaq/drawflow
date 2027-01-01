# The `.drawflow.json` project format

A DrawFlow project is one JSON file. Everything the video needs is inside it —
element artwork as SVG path data, pictures and audio as `data:` URLs — so a
file can be copied, versioned, mailed or rendered on another machine with no
side folder of assets. The formal description is
[`schema/drawflow.schema.json`](../schema/drawflow.schema.json) (JSON Schema
draft-07); this page explains the ideas behind it.

```jsonc
{
  "app": "drawflow",
  "format": 2,
  "savedAt": 1789900000000,
  "project": { /* settings, scenes, markers, custom hands and fonts */ },
  "elements": [ /* what gets drawn, in play order */ ],
  "audioClips": [ /* clips on the music / voice / sfx lanes */ ],
  "sources": [ /* audio files the clips reference, base64 */ ]
}
```

## Project

| Field | Meaning |
|---|---|
| `width`, `height`, `fps` | Video size and frame rate (24/25/30/50/60). |
| `exportHeight` | Optional: the output height `render()`, the CLI and the MCP server use when none is given (720, 1080, 2160…); default 1080. |
| `background`, `paper` | Paper colour and style (`plain`, `grid`, `dots`, `lined`, `cream`, `chalkboard`, `kraft`). |
| `backgroundImage` | Optional picture filling the frame behind everything: `{ src: data URL, width, height, opacity?, fit?: cover|contain }`. |
| `hand` | Default hand: `marker`, `pen`, `chalk` (right hands), `marker-left`, `pen-left`, `chalk-left`, `none` or `custom:<id>`. |
| `cameraEasing`, `cameraFill`, `zoomAtEnd`, `endHold` | Camera behaviour; `duration` is derived and recomputed on load. |
| `scenes[]` | `{ id, name, transition: cut|fade|wipe, transitionDuration, clearBefore?, paper?, background?, backgroundImage? }`; a scene without its own `backgroundImage` shows the project's. Elements point at a scene by `sceneId`; scene order is the element order. |
| `markers[]` | `{ id, time, name, color }` on the timeline ruler. |
| `handOffset`, `handSmoothing` | Hand picture nudge and motion smoothing. |
| `customHands[]`, `fonts[]` | Uploaded hand photos (with pen tip) and TTF/OTF fonts, embedded. |
| `subtitles` | Optional: `{ show, font, size, position: top\|middle\|bottom, color, box, style?, accent?, group?, safeArea?, cues? }`. `size` is in pixels on a 1080p frame. `cues[]` come from an imported `.srt` (`{ start, end, text, words? }` in timeline seconds) and replace the voice clips' own subtitles. `style` is `plain` (whole lines, the default) or a word-by-word style: `highlight`, `pop`, `karaoke`, `typewriter`; `accent` colours the word being said and key words (default `#ffd60a`); `group` shows that many words at a time (0 keeps whole lines); `safeArea` keeps a vertical video's words clear of the phone apps' buttons. A cue's `words[]` are `{ text, start, end, emphasis?, color? }` on the same clock as the cue (estimated from the text when missing); `emphasis` makes a key word, drawn in the accent colour and popping bigger. |

## Elements

Elements play one after another in `zIndex` order. Each element's `startTime`
is **derived** from the sequence: it starts when the previous element's slot
(draw + emphasis + pause) has ended, plus its own `transitionIn`. An element
with `withPrevious: true` starts together with the one before it. Hidden
elements take no time and are not rendered.

| Field | Meaning |
|---|---|
| `kind` | `text`, `shape`, `svg` or `image`. |
| `paths[]` | SVG path `d` strings in the element's local units. For images this is the scribble path the hand follows. |
| `pathFills[]`, `pathStrokes[]`, `fillRule` | Per-path colours for imported coloured artwork. |
| `x`, `y`, `scale`, `rotation`, `flipX`, `flipY`, `opacity`, `crop` | Transform. |
| `drawDuration`, `pauseAfter`, `transitionIn` | Animate / Pause / Transition, in seconds. |
| `style` | Entrance: `draw`, `appear`, `fade`, `slide`, `wipe`, `scale`, `pop`, `bounce`, `typewriter` or `plugin:<id>`. `slideFrom` and `easing` refine it. |
| `strokeOrder`, `revealMode` | How the hand draws vector art / reveals a photo. |
| `emphasis` | `{ kind, duration, delay, repeat }` played after drawing; the next element waits for it. |
| `motion` | Optional motion path `{ points, duration, delay, smooth?, easing?, orient?, facing? }`: the element travels through `points` (`{ x, y }` offsets in canvas px from its centre, the first normally `{ x: 0, y: 0 }`) over `duration` seconds, setting off `delay` seconds after it has appeared, and stays at the last point. `smooth` (default true) makes a curve through the points; `easing` defaults to `easeInOut`; `orient` turns it so the side named by `facing` (`right` by default, or `left`, `top`, `bottom`) leads along the route. Like an exit, it does not hold up later elements. |
| `exit` | `{ kind, duration, delay, direction }` played `delay` seconds after the element's slot; later elements keep drawing meanwhile. |
| `camera`, `cameraZoom`, `customCamera` | Framing while the element draws: `auto`, `previous`, `custom`, `scene`, `whole`. |
| `hand` | Per-element hand override. |
| `layer` | Stacking offset on top of play order. |
| `groupChildren[]` | The elements a group was made from (for ungroup). |
| `text`, `fontSize`, `fontFamily`, `fontWeight`, `italic`, `align`, `lineHeight`, `letterSpacing`, `rtl` | Text metadata used to regenerate the glyph paths. |
| `image` | `{ src: data URL, width, height }` for `kind: image`. |
| `video` | A video clip: `{ src: data:video/… URL, duration, loop?, start?, hasAudio? }`. The element is an `image` whose `image` is the clip's poster frame; at time t it shows the frame `start + (t - startTime)` seconds into the file (looped, or held on the last frame). |
| `pathWidths[]` | Optional line width per path, in local units so it grows with the element (`null` uses `strokeWidth`). Charts use it for their thick arcs and thin text. |
| `chart` | Optional chart data `{ type: bar\|line\|pie\|donut\|gauge, title?, labels[], series[{ name, values[], color? }], colors?, width, height, font?, fontSize?, textColor?, roughness, fill: solid\|hachure\|none, showValues, countUp?, prefix?, suffix?, max?, seed? }`. The element's paths are drawn from it and rebuilt when it changes; pie, donut and gauge use the first series. With `countUp` (and `showValues`) each number counts up from 0 as the hand reaches it. |
| `counters` | A chart whose numbers count up keeps them out of its paths: `{ glyphs: { char: { d, w } }, items: [{ x, y, size, align, color, value, decimals, prefix, suffix, after }] }`. The glyphs are drawn at size 100 and placed at each number's baseline; `after` is how many paths the hand draws before it reaches the number. Rebuilt from `chart`. |
| `frame` | Optional frame around a picture or video clip: `{ shape: circle\|squircle\|rounded\|ring, border, borderWidth, sketchy?, shadow? }`. `borderWidth` is in screen pixels; `sketchy` draws a hand-drawn border. |
| `pinned` | Stays in the same place on screen while the camera moves, and takes no turn in the play order: it starts with the element before it (a presenter in the corner). |
| `presenter` | For a pinned element: `{ fullScreen?: [{ start, end }], dodge? }`. In each `fullScreen` span (seconds into the video) it grows over 0.7 s to fill the screen, its frame opening to a rectangle, and goes back to its corner after `end`. With `dodge` it slides to the other side while an element is drawn where it would cover it (worked out from the camera when the video is drawn). |
| `avatar` | A talking avatar (`kind: svg`): `{ hair: short\|long\|curly\|bun\|none, skin, hairColor, shirt, backdrop, glasses?, lane? }`. Its paths are drawn from it (and drawn again when the file is opened); while the video plays, its mouth opens with the loudness of `lane` (default `voice`) and it blinks every few seconds. It is normally `pinned`, with no `sceneId`, so it stays through every scene. |

## Audio

`audioClips[]` place pieces of a source on a lane (`music`, `voice`, `sfx`):
`startTime` on the timeline, `offset` into the source, `duration`, `volume`
(0–1.5), `fadeIn`/`fadeOut`, `muted`, `solo`, optional `sceneId` (the clip
moves with the scene). `sources[]` hold the bytes: `{ id, name, type, data }`.
A voice clip can also hold its `transcript` and its subtitles as `cues[]`
(`{ start, end, text }` in seconds into the source, so they follow the clip when
it moves or is trimmed).

An element's picture stays as one `image.src` data URL. An animated GIF keeps
its original bytes there; its frames are worked out when it is shown. A video
clip keeps its file in `video.src` and a still frame in `image.src`.

## Compatibility

Files are validated on open: missing fields get defaults, unusable elements
are dropped, duplicate ids are fixed, and the list of fixes is shown. `format`
is 2; format-1 files (single-checkpoint era) open unchanged.
