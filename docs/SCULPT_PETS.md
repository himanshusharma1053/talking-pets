# The six picture-sheet pets

Biscuit, Miso, Clover, Dumpling, Rusty and Tangelo are 3D bodies shaped from
the outlines of their picture sheets, wearing the sheets' own fur. Rights and
sources are in [`ASSETS.md`](../ASSETS.md).

## Files

| Where | What |
| --- | --- |
| `models/<id>/pet.bin` | The body: about 21,000 triangles bent by seven joints. Layout in `unpack()`, `js/sculpt.js` |
| `models/<id>/pet.json` | Measurements: joints, eyes, mouth, neck, crown, and the depth of the face |
| `models/<id>/coat.webp`, `lid.webp`, `mouth.webp` | Fur picture, closed-eye fur, and the open mouth for pets whose sheet shows one |
| `js/sculpt.js` | Loads a pet and dresses the joints `js/pet3d.js` animates: fur layers, eyes, eyelids, mouth, whiskers, painting, taps, and moving hats, glasses, necklaces, gloves, food and mud onto the new body |
| `icons/pets/<id>.webp` | Still picture for the picker, and for when 3D cannot load |

A pet is about 0.8 MB and is downloaded only when picked. The files of one pet
belong together: when any change, bump `CACHE` in `sw.js`.

## Changing how a pet looks

1. In a scratch folder: `python3 tools/pets3d/masks.py <folder of sheets>`,
   then `python3 tools/pets3d/build.py <id>`. The numbers for each pet are in
   `tools/pets3d/measurements.py`, in pixels on the cut-out views.
2. Look at it: `npm start`, then `/tools/pets3d/preview.html?pet=fox&yaw=0.6`
   (also `mouth`, `eyes`, `arm`, `dist`).
3. Remake the stills with `/tools/pets3d/stills.html`, run `npm test`, and
   bump `CACHE`.

## Drawing cost

Each fur layer redraws the whole body. `SCULPT_BUDGET` in `js/sculpt.js` allows
3 layers on weak phones, 5 by default and 7 on strong ones, and `thin()` drops
to 3, 1 and 0 when frames run long. This has not been measured on a real
phone: see [`PERFORMANCE.md`](PERFORMANCE.md).
