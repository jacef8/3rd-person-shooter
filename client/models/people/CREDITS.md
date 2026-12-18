# People models

All of these come from **Mixamo** (Adobe, https://www.mixamo.com): its characters and animations are
free to use, royalty-free, in personal and commercial projects, games included. They reached this
project through two public repositories, rebuilt by `tools/build_people.mjs`:

- **Characters** `swat1`, `swat2`, `swat3` (SWAT officers) and `james`, `liza`, `remy` (civilians):
  from https://github.com/MaxiGarcia13/conter-strai (Apache-2.0), `assets/glb/characters/`
  `soldiers/swat-1..3.glb` and `civilians/{james,liza,remy}.glb`.
- **Animations** (rifle aiming idle, rifle hold, idle, sprint, crouch idle, and 8-way rifle walk,
  run and crouch-walk): from https://github.com/chetansinghsajwan/unity-titanfall (MIT),
  `Assets/Charcters/Animations/Locomotions/*.fbx`.

- **More animations** (an upright idle, walk, jog and sprint with empty hands; a pistol at the ready,
  aimed, fired and reloaded; crouching): Quaternius's **Universal Animation Library** (the free
  Standard pack), CC0 1.0 (https://quaternius.com/packs/universalanimationlibrary.html), through
  https://github.com/j-ponzo/gltf-universal-animation-library `glTF/AnimationLibrary_Godot_Standard.gltf`.
  Retargeted onto the Mixamo skeleton by `tools/build_ual.mjs` and added to `anims.glb` (the clips
  whose names start `u_`).
- **Side-steps and crouch-walks** (an upright side-step walk and jog each way, a crouched walk, a crouched
  side-step each way): Mixamo, through https://github.com/kirbycope/godot-3d-player-controller-addon
  (MIT), `addons/3d_player_controller/assets/mixamo/animations/source/*.fbx`. Retargeted onto our skeleton,
  played in place, by `tools/build_mixamo.mjs` and added to `anims.glb` (the clips whose names start `m_`).

**Changes:** each character keeps only its mesh and skin, with fewer triangles (about 22,000) and its
textures shrunk (colour 1024 px JPEG, others 512 px; hair and lashes cut-outs as PNG). The clips are
read with three.js's FBXLoader, the hips keys turned to the characters' armature, the other bones'
positions and every scale dropped, and packed into `anims.glb`.
