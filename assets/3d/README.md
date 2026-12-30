# Six-pet GLB asset contract

This directory is the production asset drop location for the six hero pets. The app's existing procedural Three.js pets remain the fallback until each model has been delivered, validated and integrated. Do not put placeholder, scraped, or unlicensed models here.

## Required files

```
assets/3d/
  biscuit/biscuit.glb
  miso/miso.glb
  clover/clover.glb
  dumpling/dumpling.glb
  rusty/rusty.glb
  tangelo/tangelo.glb
```

## Shared technical contract

- glTF 2.0 binary (.glb), self-contained; no external texture URLs or files.
- Units: metres; +Y up; +Z forward. Character faces +Z.
- Grounded at Y=0, centred at X=0, consistent overall height and camera framing across all six pets.
- Original character design and geometry. Do not imitate a named third-party character, franchise, game or artist's recognisable design.
- Skinned mesh with a stable, documented skeleton. Include a root node named `Root`.
- Animation clips (exact names): `Idle`, `Blink`, `Talk`, `Walk`, `Jump`, `Dance`. Clips should loop cleanly where appropriate and return to a neutral pose.
- Facial morph targets preferred, exact names: `Blink_L`, `Blink_R`, `Mouth_Open`. If facial animation is bone-based instead, document the node names and ranges.
- Android-friendly PBR materials; 1K textures preferred, 2K maximum per texture. Bake fine fur detail into textures; no real-time hair/particle fur.
- Keep draw calls, material slots and transparent surfaces low. Avoid expensive layered transparency and unnecessary geometry.
- Deliver source project (for future edits) alongside the GLB when available.

## Character briefs

| File | Character | Required visual identity |
| --- | --- | --- |
| `biscuit.glb` | Biscuit, puppy | Rounded cream puppy; warm caramel floppy ears; soft muzzle and subtle caramel markings. |
| `miso.glb` | Miso, kitten | Medium grey coat; darker grey stripes and ear tips; pale muzzle and tummy; pink nose; green eyes; upright ears and curved tail. |
| `clover.glb` | Clover, bunny | Soft white coat; long expressive ears with pink inner surfaces; pink nose; blue eyes; small cotton tail. |
| `dumpling.glb` | Dumpling, panda | White body; charcoal ears, limbs and eye patches; warm brown eyes; friendly rounded silhouette. |
| `rusty.glb` | Rusty, fox | Rust-orange coat; cream cheeks, chest and tail tip; dark paws and ear accents; amber eyes; large brush tail. |
| `tangelo.glb` | Tangelo, kitten | Bright orange coat with darker orange markings; cream muzzle and tummy; pink nose; amber-brown eyes. |

## Provenance gate

Before an asset is committed, record its creator, source URL or commissioned delivery, licence name, commercial-app redistribution rights, date acquired, and any attribution requirements in `ASSETS.md`. If the rights cannot be demonstrated, do not add the model to the app or repository.

## Integration status

The GLBs are not included yet. This contract does not claim that models have been created, licensed, rigged or tested. The current procedural models are retained until real assets pass the checks above and a runtime loader/animation adapter has been browser-tested.
