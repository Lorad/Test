# Krieger – Three.js-Charakter

Der Krieger aus `assets/warrior.glb` mit automatischem Rig, Laufanimationen, Sprung und Stoffphysik am Waffenrock. Die Demowelt ist eine kleine graue Fläche.

![preview](preview.png)

## Starten

```bash
npx serve .        # oder: python3 -m http.server
```
Dann die angezeigte Adresse im Browser öffnen. Ein Build-Schritt ist nicht nötig, Three.js 0.170 wird per Importmap geladen.

## Steuerung

| Taste | Aktion |
|---|---|
| W / S | vorwärts laufen / rückwärts gehen |
| A / D | seitlich laufen (Strafe) |
| Shift | Sprint |
| C / Alt | langsam gehen |
| Leertaste | springen (auch auf die niedrigen Blöcke) |
| Maus | Kamera drehen, Mausrad: Zoom |
| T | PBR- oder Toon-Shading |
| O | Outline an/aus (nur im Toon-Modus) |
| G | gerigten Krieger als GLB exportieren (inkl. Animationen) |

**Handy/Tablet:** Joystick unten links: wenig gedrückt = gehen, mittel = laufen, ganz zum Rand = Sprint. Button „Sprung“ unten rechts. Mit einem Finger wischen dreht die Kamera, Pinch zoomt.

## Wie das Modell animiert wird

`warrior.glb` ist ein statisches Mesh ohne Skelett. `WarriorCharacter.js` riggt es beim Laden:

1. Das Mesh wird auf 1,8 m skaliert und zentriert.
2. Ein humanoides Skelett wird an gemessene Gelenkpositionen gesetzt (`WARRIOR_BIND`).
3. Die Skin-Weights werden automatisch aus dem Abstand zu den Knochen berechnet.
4. Schwert und Schild sind starr an rechter Hand bzw. linkem Unterarm befestigt.
5. Der Waffenrock zwischen Gürtel und Saum hängt an vier Federketten.

Die Laufzyklen werden für genau diese Proportionen per Bein-IK erzeugt, deshalb gleiten die Füße nicht. Mit **G** lässt sich das Ergebnis als gerigte GLB-Datei mit allen Clips exportieren.

## Struktur

```
assets/warrior.glb            Quellmodell
src/character/
  WarriorCharacter.js         Laden, Auto-Rig, Skin-Weights, Materialien, öffentliches API
  rig.js                      humanoides Skelett aus einer Bind-Tabelle
  animations.js               Gait-Generator mit 2-Bone-IK, Idle- und Sprungposen
  locomotion.js               2D-Blendspace (Richtung × Tempo) auf AnimationMixer
  secondary.js                Verlet-Federketten mit Kollidern
  geometry.js, materials.js   Skinning-Helfer, Toon-Ramp, Outline
src/touchControls.js          Joystick und Sprung-Button für Touch-Geräte
src/main.js                   Demowelt, Steuerung, Kamera, Sprungphysik
```

## Integration

```js
import { WarriorCharacter } from './src/character/WarriorCharacter.js';

const hero = await WarriorCharacter.load('assets/warrior.glb');
scene.add(hero.object);

// pro Frame: Geschwindigkeit im Charakter-Raum (x = links, z = vorwärts, m/s)
hero.update(dt, new THREE.Vector3(0, 0, 3.7));
```

`hero.animations` enthält die Clips `idle`, `walk`, `run`, `sprint`, `back`, `strafeL`, `strafeR` sowie die Sprungposen `jumpUp`, `jumpFall` und `jumpLand`. Deren Gewichte steuert das optionale dritte Argument: `hero.update(dt, vel, { air, fall, land })`.
