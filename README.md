# Three.js-Charakter-Demo

Graue Demowelt mit einem wiederverwendbaren Animationssystem. Aktuell ist **keine Figur** geladen.

## Starten

```bash
npx serve .
```

## Was noch da ist

```
src/character/
  rig.js           humanoides Skelett aus einer Bind-Tabelle (Gelenkpositionen)
  animations.js    Laufzyklen per Bein-IK (idle, walk, run, sprint, back, strafeL/R) + Sprungposen
  locomotion.js    2D-Blendspace (Richtung × Tempo) auf AnimationMixer
  secondary.js     Federketten für Haare/Stoff
  geometry.js      Skinning-Helfer
  materials.js     Toon-Ramp, Outline
src/touchControls.js   Joystick + Sprung-Button
src/main.js            Welt, Kamera, Steuerung, Sprungphysik
```

## Neue Figur einsetzen

In `src/main.js` bei `const hero = null;` eine Figur laden. Sie braucht:

- `object` (in die Szene hängen)
- `update(dt, localVelocity, jump)`
- optional `setShading`, `setOutline`, `animations`

Clips für eigene Proportionen: `createLocomotionClips(bindTabelle)` aus `animations.js`.
