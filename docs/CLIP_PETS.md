# Pets made from video clips

Tangelo is drawn from short video clips of the owner's own Gemini character
instead of still pictures. `js/clip-pet.js` plays them; it has the same view
interface as `js/hero-pet.js`, so games, songs and bedtime work unchanged.

## How it works

- **One clip at a time.** Each clip is a WebM (VP9) with the picture on top and
  its cut-out mask below, joined in a WebGL shader. The old clip's last picture
  fades out over the new one, and its video decoder is released straight away.
- **Talking.** The mouth is five small pictures cut from the talking clip,
  pinned to the head and chosen by loudness. It works for any voice, and in the
  idle, dancing and sleeping clips. Eating, surprised and giggling move the
  mouth themselves.
- **Head position.** `js/clips/<pet>.js` lists where the head is in every frame.
  Hats, glasses, food and head paint follow it. Neckwear stays with the body.
- **Paint** recolours the fur in the shader and leaves eyes, nose and tongue
  alone. The tail shares the body's colour.
- **Fallback.** Without VP9 or WebGL, or if the idle clip can't load, the pet
  is shown by `hero-pet.js` from `js/hero-art/<pet>.js`, and the console says so.

## Which clip plays when

| Clip | Used for |
| --- | --- |
| `idle` | resting, listening, talking, every game |
| `sleep` | sleep, bedtime |
| `dance` | dance, songs, ball, trampoline, feet poke, end-of-game cheer |
| `eat` | feed, milk (the app draws the food) |
| `surprise` | head and tail poke, dizzy, pie, toot |
| `giggle` | tummy poke |

`giggle` is cut from the eating clip. Replace it if a clip made for that moment
arrives. The surprised clip leaves the ground, so its restored legs tuck up and
spread to match, and `lift` in `js/clips/<pet>.js` moves the scarf, the foot
paint and the shadow along with the hop.

## Making clips for another pet

1. One main picture: whole body, facing the viewer, on flat bright green.
2. Clips that start and end in that pose with a still camera. Use the same shape
   (portrait or square) as the picture, or the ears and feet get cut off.
   Tangelo's clips were wide, so ears and feet were restored from the picture.
3. Cut out the green, track the head, choose loop points, and export the WebMs
   and the module. Then add the pet to `LOADERS` in `js/clip-pet.js`, to `sw.js`,
   and to `ASSETS.md`.

About 4.6 MB per pet. The source pictures and clips are not in this repository.
