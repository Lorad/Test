# Third-Person-Charakter – Three.js

Ein fertig geriggter, animierter Charakter in einer grauen Demowelt. Dazu gehören ein Third-Person-Controller, eine Kamera und eine Animations-State-Machine mit Crossfades.

**Modell:** „RobotExpressive“ von Quaternius, Lizenz CC0. Details stehen in [`public/assets/CREDITS.md`](public/assets/CREDITS.md).

## 1. Starten

```bash
npx serve .          # oder: python3 -m http.server 8000
```
Dann die angezeigte Adresse öffnen. Ein Build-Schritt ist nicht nötig. Three.js 0.170 wird per Importmap (`index.html`) geladen.

Steuerung:

| Taste | Aktion |
|---|---|
| W / A / S / D | laufen (relativ zur Kamera) |
| Shift | sprinten |
| Leertaste | springen |
| Maus ziehen / Mausrad | Kamera drehen / zoomen |
| G | vorbereiteten Charakter als GLB exportieren |

Auf dem Handy gibt es einen Joystick unten links und einen Sprung-Button unten rechts.

## 2. Wie der Charakter geladen wird

```
public/assets/character.glb   ← Modell (glTF-Binary mit Skelett, Skinning und Animationen)
```

`Character.load(url)` (`src/Character.js`) erledigt beim Laden Folgendes:

1. **Laden:** Die Datei wird mit `GLTFLoader` geladen.
2. **Rig prüfen:** `CharacterRig` sucht Skinned Meshes, Skelett und die wichtigen Bones (Hips, Head, Füße).
3. **Normalisieren:**
   - Höhe auf 1,8 m skalieren
   - horizontal zentrieren
   - Füße auf y = 0 setzen
4. **Clips vorbereiten:** `prepareClips()` übernimmt diesen Schritt (siehe Abschnitt 4).
5. **Prüfen:** `character.verify()` gibt einen Bericht in der Konsole aus, z. B.:
   `height: 1.8, feetOnGround: true, bones: 43, states: {idle, walk, run, jump, fall, land}`

Ein anderes Modell testest du mit `index.html?model=pfad/zu/modell.glb`. Ein Modell, das nicht in +Z schaut, korrigierst du mit `Character.load(url, { rotationY: Math.PI })`.

## 3. Wie das Rig funktioniert

- Das Modell bringt sein eigenes Skelett mit (`THREE.Skeleton`, `THREE.Bone`). Die Meshes sind `THREE.SkinnedMesh` mit `skinIndex`- und `skinWeight`-Attributen.
- `CharacterRig` ordnet die Bones Rollen zu (`hips`, `leftFoot` …). Die Muster verstehen die Namensschemata von Quaternius, Mixamo (`mixamorig:Hips`) und Ready Player Me.
- Die Animationen bewegen die Bones. Das Skinning verformt die Meshes auf der GPU.

## 4. Wie die Animationen funktionieren

| Datei | Aufgabe |
|---|---|
| `AnimationStates.js` | States (`idle`, `walk`, `run`, `jump`, `fall`, `land`), Clip-Aliase und Clip-Vorbereitung |
| `CharacterAnimator.js` | `AnimationMixer`: ein State aktiv, Crossfades, Abspielrate passend zum Tempo |
| `CharacterController.js` | Eingabe, Physik und Wahl des States anhand des Bewegungszustands |

Zuordnung der States:

| Zustand | Animation |
|---|---|
| keine Bewegung | Idle |
| langsam | Walk |
| schnell | Run |
| Absprung und Steigen | Jump |
| Fallen | Fall |
| Bodenkontakt nach dem Sprung | Land, danach Idle oder Walk |

Was `prepareClips()` automatisch macht:

- **Walk/Run-Tempo:** Die Geschwindigkeit wird aus der Fußbewegung gemessen (Walk 1,64 m/s, Run 2,32 m/s). Controller und Abspielrate verwenden diese Werte, damit die Füße möglichst wenig gleiten.
- **Jump aufteilen:** Hat das Modell keine eigenen Fall- und Land-Clips, wird der Jump-Clip zerlegt:
  - Jump: Ausholen und Absprung
  - Fall: Luftphase als Schleife
  - Land: Aufprall und Abfedern
- **Sprunghöhe:** Die im Jump-Clip eingebaute Höhe wird entfernt, weil die Höhe aus der Physik des Controllers kommt (Schwerkraft, Sprunggeschwindigkeit).

Der Wechsel zwischen den States läuft immer über `crossFadeTo`. Walk und Run behalten beim Wechsel die Schrittphase.

## 5. Eigene Animationen hinzufügen

**Variante 1: im Modell.** Den Clip in Blender oder bei Mixamo hinzufügen und als GLB exportieren. Heißt er anders als erwartet, ergänzt du den Namen in `CLIP_ALIASES` (`AnimationStates.js`), z. B. `fall: ['Fall', 'Falling', 'MeinFallClip']`.

**Variante 2: neuer State.**

1. In `STATE_CONFIG` einen Eintrag ergänzen, z. B. `wave: { loop: false, fadeIn: 0.2 }`.
2. In `CLIP_ALIASES` den Clipnamen eintragen, z. B. `wave: ['Wave']`.
3. Den State auslösen: `animator.play('wave')`. Oder du ergänzt eine Bedingung in `CharacterController.#chooseState()`.

**Variante 3: Clips aus einer zweiten Datei mit gleichem Skelett** (z. B. Mixamo „Without Skin“):

```js
const extra = await new GLTFLoader().loadAsync('public/assets/falling.glb');
character.clips.fall = extra.animations[0];   // vor new CharacterAnimator(...)
```

## 6. Als GLB/GLTF exportieren

- Im Browser **G** drücken. `character.exportGLB()` nutzt den `GLTFExporter` und lädt `character_prepared.glb` herunter. Die Datei enthält Mesh, Skelett und die vorbereiteten Clips `idle`, `walk`, `run`, `jump`, `fall` und `land`.
- Als glTF (JSON) statt GLB: In `Character.exportGLB()` `binary: false` setzen.
- In Blender: *File → Import → glTF 2.0*, bearbeiten, dann *File → Export → glTF 2.0 (.glb)* mit aktivierter Option *Animation*.

## Anderes professionelles Modell verwenden

Die Datei ersetzt du einfach unter `public/assets/character.glb`.

Geeignete Quellen:

- **Mixamo** (https://www.mixamo.com, Adobe-Login nötig):
  - Charakter plus die Animationen *Idle*, *Walking*, *Running*, *Jump*, *Falling Idle* und *Falling To Landing* als FBX laden.
  - In Blender zusammenführen und als GLB exportieren.
  - Mixamo-Assets dürfen in Projekten genutzt, aber nicht als Rohdateien weiterverteilt werden.
- **Quaternius** (https://quaternius.com), z. B. die „Ultimate Animated Character Pack“: CC0, mit Walk, Run, Jump und Idle.
- **Ready Player Me:** Avatare als GLB; Animationen werden separat ergänzt (z. B. von Mixamo).

## Projektstruktur

```
index.html
public/assets/character.glb      Modell (CC0)
public/assets/CREDITS.md         Lizenz und Quelle
src/main.js                      Szene, Demowelt, Loop, Export
src/Character.js                 Laden, Normalisieren, Prüfen, Export
src/CharacterRig.js              Skelett-Analyse und Bone-Rollen
src/CharacterAnimator.js         AnimationMixer, Crossfades, Abspielrate
src/CharacterController.js       Bewegung, Schwerkraft, Sprung, Kollision, Wahl des States
src/CameraController.js          Third-Person-Kamera
src/AnimationStates.js           States, Clip-Aliase, Clip-Vorbereitung
src/TouchControls.js             Joystick und Sprung-Button (Touch)
```
