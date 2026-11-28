# Anime-Schwertkämpfer – Three.js-Charakter

Prozedural erzeugter Anime-Charakter mit Rig (SkinnedMesh), Laufanimationen und Sekundärbewegung. Die Demowelt ist eine kleine graue Fläche.

![preview](preview.png)

## Starten

```bash
npx serve .        # oder: python3 -m http.server
```
Dann `http://localhost:3000` (bzw. `:8000`) öffnen. Ein Build-Schritt ist nicht nötig, Three.js 0.170 wird per Importmap geladen.

## Steuerung

| Taste | Aktion |
|---|---|
| W / S | vorwärts laufen / rückwärts gehen |
| A / D | seitlich laufen (Strafe) |
| Shift | Sprint |
| Leertaste | Springen (auch auf die niedrigen Blöcke) |
| C / Alt | langsam gehen |
| Maus | Kamera drehen, Mausrad: Zoom |
| T | Toon- oder PBR-Shading |
| O | Outline an/aus |
| G | Charakter als GLB exportieren (inkl. Animationen) |

**Handy/Tablet:** Joystick unten links – wenig gedrückt = gehen, mittel = laufen, ganz zum Rand = Sprint. Button „Sprung“ unten rechts. Mit einem Finger wischen dreht die Kamera, Pinch zoomt.

## Struktur

```
src/character/
  Character.js     AnimeCharacter: das öffentliche API
  rig.js           humanoides Skelett (root → hips → spine → chest → neck/head, Arme, Beine)
  geometry.js      Lathe-, Strähnen- und Panel-Geometrie, Skinning-Helfer
  parts/body.js    Körper, Kopf, Face-Decal, Kleidung, Gürtel, Schleife, Schurz/Tassets
  parts/hair.js    mehrlagige Haare: Scalp, Mähne, Seitensträhnen, Pony, Spikes
  parts/sword.js   Schwert + Energiebänder (Shader) + Funken
  textures.js      prozedurale Canvas-Texturen (Gesicht, Muster, Streifen …)
  materials.js     Toon-Shader mit Rimlight, PBR-Varianten, Skinning-fähige Outline
  animations.js    Gait-Generator mit 2-Bone-IK → AnimationClips
  locomotion.js    2D-Blendspace (Richtung × Tempo) auf AnimationMixer
  secondary.js     Verlet-Federketten für Haare/Stoff/Bänder mit Körper-Kollidern
```

## Integration

```js
import { AnimeCharacter } from './src/character/Character.js';

const hero = new AnimeCharacter();          // { shading: 'toon' | 'pbr', outline: true }
scene.add(hero.object);

// pro Frame: Geschwindigkeit im Charakter-Raum (x = links, z = vorwärts, m/s)
hero.update(dt, new THREE.Vector3(0, 0, 3.7));
```

`hero.animations` enthält die Clips `idle`, `walk`, `run`, `sprint`, `back`, `strafeL`, `strafeR` sowie die Sprungposen `jumpUp`, `jumpFall` und `jumpLand`. Deren Gewichte steuert das optionale dritte Argument: `hero.update(dt, vel, { air, fall, land })`.

Die Laufzyklen sind in place. Das Tempo des Blendspace richtet sich nach der tatsächlichen Geschwindigkeit, deshalb gleiten die Füße nicht. Gemessen am Ballen liegt die Restbewegung in der Standphase unter 3 cm/s.
