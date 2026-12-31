# Deadzone (working title)

A prototype **third-person shooter** set in one **persistent, always-PvP 18.6 × 18.6 mile open world**
laid out on the real area around **Bristol, Florida** at **real 1:1 scale**: Bristol, Blountstown,
Hosford, Telogia, Estiffanulga and Lake Mystic, the Apalachicola River, the real highways and the SR 20
bridge, the Torreya bluffs and the Apalachicola National Forest. It is built from open data: **real
ground elevation, the real river, every real road by name and every real building as a place you can
walk into** (see "The real-world map" below). Stash houses are **claimed with a claim
marker** (a room, house, cave, vehicle or open ground) and **level up**, and there's **DayZ-style base building**.

- **Level-based progression, not random drops.** You earn XP by playing: time alive in the zone,
  kills (players are worth more, especially high-level ones), breaching stash houses, building gear.
  Levels 1–30 unlock weapon platforms, attachments, armor and paints on a fixed schedule. There are no
  random stat rolls anywhere.
- **Gunsmith.** At the bench in your stash house you can change ten things on any gun you own: sight,
  muzzle, barrel, forearm, underbarrel, magazine, ammunition, stock, trigger and skin. Every slot has
  at least three real choices on every long gun, and each says who it is for. It has a live 3D preview
  with an exploded view, and highlighting an option shows how each stat bar would change. Parts are
  trade-offs, not upgrades: a suppressor hides your tracers but costs damage and range; a drum mag
  doubles capacity but slows reloads, handling and movement.
  - **13 sights**, from night sights to a 12x scope. Two flip between magnifications while you aim.
    The **spotter scope** tags whoever you aim at for your crew and reads the range. The **thermal
    sight** makes people and animals glow and sees through optical camo. The **12x** lens flashes
    when you aim, so the target gets a warning.
  - **Ammunition:** hollow points hit harder on Rogues and animals and poorly on armor;
    armor-piercing cracks players' plates; subsonic with a suppressor gives nothing away.
- **Parts** are the one resource. You find them as fixed caches in the world, take them from Rogues,
  or steal them from stashes. You spend them to build new guns and armor from the blueprints you've
  unlocked. Swapping attachments is free. Guns are physical items, so you can lose them, loot them
  and stash them. Your level and unlocks can never be taken from you.
- **Tech and hacking, Future Soldier-style.** Stun an enemy (stun grenade, or a takedown from
  behind), then **data-hack** them: their whole crew lights up for your crew through walls and on
  the map, and you learn where their stash house is. Hacking a terminal scans the area for enemies.
  Also: tag targets (F), sensor grenades (G), optical camo (V), and silent lock bypass.
- **A living world.** World events (riots, a county fair, hog hunts, armed convoys, market swings)
  pull players across the map. Travelling merchants and farm and fish-camp settlers trade even when few
  players are on. There's freight hauling, market stalls that sell while you're offline, and
  face-to-face trades. Tripwires, motion alarms, sentry guns and guard dogs protect your place while
  you're away, and an away log tells you what happened.
- **The river.** Buy or build a jon boat or an airboat at a river landing and run the Apalachicola:
  river freight between landings, swamp camps reachable only by water, where you can trade tupelo
  honey, moonshine and gator hides, and boats that can be hotwired or sunk. See `docs/STORY.md` for how
  the county ended up like this.
- **Crews: a team game.** Permanent crews of up to 6 (leader, officers, members) that survive
  logging off. They share one stash house, revive each other when downed, hack faster together
  (while the hacker shows up to enemies nearby), split contract rewards and climb a crew board.
  There's no friendly fire, and tags and sensor reveals are shared. The leader sets the crew objective
  with a ping and can Rally the crew. See [docs/DESIGN.md](docs/DESIGN.md#crews-playing-as-a-team-division-style).
- **What loot is for:** parts build guns and armor, tech powers gadgets, and intel is XP, but only
  once you get it home to your stash. See [docs/DESIGN.md](docs/DESIGN.md) for the full loop.
- Combat: headshots, damage falloff, armor that regenerates out of combat, crouch behind cover.
- **Open world:** about 40 towns joined by roads, with farms, forests and wrecks between them.
  Contacts in every town hand out contracts, supply drops land every ~10 minutes, and salvage out in
  the map pays for **stash house upgrades** (door, storage, alarm, generator, infirmary, workbench).
  You deploy by picking your stash house on the map; after a death you redeploy at home, at a
  discovered Contact, or at a landing zone. Fast travel only goes out from home. See
  [docs/DESIGN.md](docs/DESIGN.md).
- **Helicopter extraction** gets loot home without the long walk. At any Contact (its panel) or
  landing zone (press E on the yellow helipad), fire a red flare and hold within 80 ft of it for 90
  seconds. The helicopter then flies you, any squadmates in the zone and everything you carry to your stash
  houses. Everyone within half a mile is alerted and can try to stop you. Leaving the zone or going down aborts it,
  and the pilot then needs 5 minutes before the next call.
- **Living off the land:** hunger, farm plots with crops that grow in real time (and can be stolen),
  fishing, hunting deer and hogs, campfire cooking, and cash with a **trading post at every Contact**
  whose prices depend on the town, so hauling goods across the map pays. One shared world that never resets.
- **Units:** distances, ranges and radii are shown in feet and miles.
- **Real buildings:** every building in the county stands where it really is, at its real angle and in its real shape (L, T and wings), built from the real outlines. **Enterable buildings:** town buildings, houses, warehouses, farmhouses, barns and ranger stations
  have doorways, a ceiling and loot inside. Bigger ones have an interior wall, so you can fight room
  to room. Only the ground floor is open for now; upper storeys are solid. **Any of them can be
  claimed** as a stash house: plant a marker inside for a stash locker and lockable doors.
- **Building:** chop trees (hatchet) and mine rocks (pickaxe) for wood and stone, then place
  frames and upgrade them into wooden or stone walls, gates, barricades and stash crates, anywhere
  in the wild. Raid other bases with hatchets, pickaxes, gate hacks or breach charges (see fair raids below).
- **New players are shielded:** below level 5 other players can't hurt you, until you attack someone.
  Your claim marker and tools never drop when you die. **Solo players** go down instead of dying if
  they carry a medkit, and can patch themselves up (once every 10 minutes).
- Open-world rules: no safe zones, no instancing. When you die, everything you carried drops in a bag
  anyone can loot. When you log off, your character stays where you stood.
- **Stash houses are part of the live world, and raids are fair.** Your home stays in the world when
  you log off, and it can be raided, under these rules:
  - **While anyone who lives there is online** (or was in the last 15 minutes), it can be attacked at
    full strength at any hour. Come home and defend it.
  - **Once you're all offline,** it's sealed except during the **raid window** you pick (4 hours a
    day, county time), and inside the window it takes only 35% damage.
  - **One raid carries off only a share** of a stash: 35% of what's in it (50% if you were around),
    counted once a day. The rest stays in your strongbox.
  - **Better locks take longer** to bypass (8 s and 15 tech for a basic door, up to 32 s and 60 tech
    for a vault door). **Hatchets and pickaxes wear out.**
  - **A broken home becomes a ruin,** not a loss: it keeps its level and upgrades, and you rebuild it
    with a hammer. Your away log tells you what happened while you were gone.
- AI "Rogues" patrol the city, fight anyone they see, and drop parts, tech, intel and ammo.
- **Locals' camps** stand out in the country (timber crews, deer hunters, moonshiners, beekeepers, trappers,
  scrappers, hog hunters): not soldiers, and not hostile until you make them so. Step on a camp's ground and
  whoever sees you tells you once to leave, with a count; go and nothing happens. Stay, shoot, hurt one of
  them or be seen taking from their stores, and the camp turns on you until you've been gone a while. They
  want you gone, not dead: get well clear of their ground and they stop shooting, unless you shot at them or
  hurt one of them. Each kind keeps something by its fire you get nowhere else, or far more of it than
  anywhere else.

## Play the test build

**https://deadzone-server-production-c9ff7400.up.railway.app** (hosted on Railway; redeploys on every push to this branch). Works on phones with a controller. See [docs/TESTING.md](docs/TESTING.md) for what to try.

Railway's start command is set to `node server/hub.js`, not `npm start`: on every redeploy Railway
stops the old server, and npm reports that stop as a failure ("npm error signal SIGTERM"), which
Railway counts as a crash and emails about. Run directly, the hub saves every world and exits cleanly.

## Game rules are data

Every number and table (weapons, gunsmith parts, levels, XP, gadgets, stash upgrades, home levels,
building, contracts, loot, extraction, combat and AI tuning, and the real Bristol map) is in
`shared/data/*.json`. Edit those to rebalance the game; see [shared/data/README.md](shared/data/README.md).
They're engine-neutral so they carry over to the planned move to Unreal Engine 5.

## Run it

```bash
npm install
npm start            # http://localhost:8080  (lobby + 1 world)
```

Open the URL in several browser tabs (or on several machines on your network) to play against
each other. Options are environment variables: `PORT`, `SEED` (map), `WORLD_SIZE` (metres, default 30000; smaller maps crop the same 1:1 layout around Bristol),
`BOTS` (roaming rogues kept around each player, default 6), `LOCALS` (`0`: the locals' camps stand empty; what they are and how they behave is in `shared/data/locals.json`), `SUPPLY_EVERY_MS` (supply drop
interval), `EXTRACT_HOLD_MS` (how long to hold an extraction, default 90000), `DATA_FILE` (where world 1 is saved; default `data/world.json`; other worlds and the lobby's accounts sit next to it), `WORLDS` (how many worlds the lobby runs, default 1), `WORLD_CAP` (players per world, default 100). `DEV_KIT=1` with `DEV_KIT_TOKEN` (the developer's login token) turns the testing kit on; it is off otherwise. `npm run start:world` runs a single world without the lobby.

## The real-world map

The world is built from open data for the real place, in `data/real/` (about 3.8 MB, in the repo):

- **Ground:** real lidar elevation on a 10 m grid (the USGS 3D Elevation Program's 1 m bare-earth
  survey of 2020). Bristol sits on the high east bank about 130 ft above the river; Blountstown is
  down on the floodplain; the Torreya bluffs and their ravines rise about 230 ft off the water. Hills
  are drawn 2.5x taller than life (`RELIEF` in `shared/terrain.js`) so they read from the shoulder
  camera, and no slope is left too steep to climb out of.
- **Woods, fields and town:** ESA WorldCover's 10 m satellite land cover (2021) says where the real
  woods are (72% of the map; thick pine flatwoods and hardwoods), where the pasture and cut-over
  ground is open, where the farm fields are and where town lawns are. Trees grow only where the real
  woods are, and the ground and the map are coloured to match.
- **Infrastructure:** the real cell and radio towers (with their red lights), water towers, storage
  tanks, substations, power lines on their real steel towers and wooden poles with the wires strung
  between, the Flowers Creek solar farm, and the railways (the Apalachicola Northern through Hosford
  and Telogia, the Marianna & Blountstown, and Bristol's park train). Bristol's and Blountstown's
  boat landings are at their real public ramps, and the map names sheriff's offices, fire stations,
  the hospital, parks, overlooks and campgrounds (not churches, and no shop brands; of the schools, Hosford School only, by request).
- **Lamar's Pawn** (10508 FL-20, Bristol): the real building there is a pawn shop. Lamar buys guns
  and armor at half their value (more for attachments), sells at full price, and whatever players
  sell goes in his case for the next customer. He also buys and sells goods and supplies. No
  fighting inside, and it can't be claimed. Prices are in `shared/data/pawn.json`.
- **Towns are their real downtowns:** nothing invented. Each Contact works out of an ordinary
  commercial building near the centre ("Bristol trading post" and so on; never a courthouse, school,
  church or emergency station), and the area-scan terminals stand on real sidewalks. Buildings dress
  by type: brick storefronts and halls, lap-sided houses, metal barns and warehouses.
- **Water:** the Apalachicola follows its real course, with its real width, islands and side channels,
  and 335 real lakes, ponds and reservoirs are cut in (OpenStreetMap, via Overture Maps).
- **Roads:** every real road, 2,129 stretches of them. 1,234 carry a real name or route number
  (496 different names: Church Street, Pea Ridge Road, SR 20…). The rest are service roads and forest
  tracks, which have no names in real life either; unpaved ones are drawn as dirt. The five state
  highways (SR 20, 12, 65, 69, 71) follow their real lines, and SR 20 crosses the river on a bridge where
  the real one stands. The road you're on shows under the minimap, and the map labels roads when you zoom in.
- **Buildings:** every real building footprint, about 7,400 placed (Microsoft's open building
  footprints and OpenStreetMap, via Overture). Each is a building you can walk into, at its real size
  and position on a level pad cut into the real ground: houses with siding and pitched roofs, barns,
  warehouses, shops with glass fronts, and public buildings with rows of tall windows in stone surrounds and their name on a board over the door. 26 landmarks keep their real names (Liberty County
  Courthouse, Bristol City Hall, the libraries, churches, the Apalachicola Ranger Station). Shop and
  brand names are left out on purpose. Any of them can be claimed as a stash house.
- **Towns:** the game's own part of each town is now just the Authority's compound (the Contact, a
  couple of quarters, terminals, barricades), set on the emptiest ground near the real centre.
- **No fog:** you see to the horizon. The whole county's ground is drawn in the distance, with
  simple stand-ins for buildings and trees out to about a mile.

Limits: walls run north-south and east-west only, so a building turned more than 25° off that
becomes a square of the same floor area. Buildings have real heights where the data has them
(about 4 in 10) and a sensible guess otherwise.

To refresh the data (a new Overture release, or a different map size):

```bash
pip install pyarrow shapely numpy pillow
python3 tools/import_real_world.py        # reads only the parts of the open datasets that cover the map
```

Sources and licences are in `data/real/ATTRIBUTION.md` (OpenStreetMap is ODbL: keep the credit).
Set `REAL_DATA=0` to run on the old generated stand-in world (the automated tests do).
The save file is tied to the map, so new data starts a fresh world.

**Controls:** WASD move · Shift sprint · C crouch, hold C to go prone (makes low walls and cars real cover) · mouse aim ·
LMB fire · RMB aim down sights · E interact (loot, bags, stash, doors) · R reload · Q next gun · 1 / 2 / 3 main gun 1, main gun 2, sidearm ·
H medkit · Tab inventory · F tag · G throw grenade (Z switches sensor/stun) · V optical camo · T rally (squad leader) ·
B crew ping · P crew panel and leaderboards · M map · X build mode (1-5 piece, R rotate, click
place, E upgrade, Q dismantle). Controller layout below. Open your stash (E at the orange crate in your house) → **Open Gunsmith**.

## Phone controls and playing together

- Hold the right **FIRE** button to aim and shoot. Drag the same thumb to track a target while
  moving with your left thumb. Release to lower the sights, or tap **AIM** first to keep them up.
  Turn off **Aim with FIRE** in **Crew → Settings** to use separate controls.
- Tap the microphone beside **MORE** to toggle open mic. Green means on. Check **Crew → Settings**
  to choose crew or nearby voice.
- Open **Crew → Friends** to search by callsign, manage requests, invite friends or tap **Locate**
  to center the map on a player. **Crew → Nearby** lists players around you.
- Accepted friends appear in cyan on both maps when both players are deployed in the same world
  and sharing is on. Sharing starts on. Either player can turn it off under **Friends → Friend map**.
  Death or camouflage also pauses friend tracking. Green crew markers work separately.
- Open **Crew → Crew** to see ranks and online status. Leaders and officers can tap **Manage**
  for the actions available to their rank.

## Built for a controller (Backbone One or any gamepad)

The controller is the main way to play; keyboard and mouse, and touch, also work. Controllers come
through the browser's standard gamepad layout, which is how a Backbone One shows up on iPhone
(Safari) and Android (Chrome). **Everything can be done from the controller alone:**

- **Typing** (callsign, crew name, finding a friend): Ⓐ on a text box opens an on-screen keyboard.
  Ⓧ deletes, Ⓨ is space, ☰ is done, Ⓑ cancels.
- **Numbers and pick-lists** (stall prices, trade amounts): ◀ ▶ change them, hold LB or RB for tens.
- **The map:** left stick or D-pad picks from the list, right stick slides the map, LT/RT zoom.
- **Boats:** left stick is throttle and steering.
- **Sights with two magnifications:** R3 while aiming flips between them.
- **Invites and trade requests** (the bar at the top of the screen): hold ⧉ to say yes. It goes
  away by itself if you ignore it.
- **Look speed and inverted look:** in the crew panel (hold ☰), under Settings.
- **Menus keep your place.** Every screen opens with its first choice highlighted, and the highlight
  stays where you put it when a screen refreshes itself.
- Prompts and hints name the controller's buttons once you press one.

On phones the game also uses a lighter graphics setting and a smaller HUD for landscape.

| Control | Gameplay | Menus |
| --- | --- | --- |
| Left stick | Move (analog: tilt less to walk slower) | Move highlight |
| Right stick | Look (slows down slightly over enemies, and while aiming) | Scroll |
| L3 (click left stick) | Sprint (toggle) | |
| RT / LT | Fire / aim down sights | |
| A | Interact: loot, doors, stash, hack terminals | Select |
| B | Crouch (tap) · prone (hold) | Back |
| X / Y | Reload / next gun (main 1 → main 2 → sidearm) | Y: gunsmith exploded view |
| RB / LB | Tag target / throw grenade (hold LB to switch sensor/stun) | |
| R3 (click right stick) | Optical camo; while aiming, flip a two-range sight | |
| D-pad ▲ ▼ ◀ ▶ | Medkit · squad ping · Rally (leader) · build mode | Move highlight |
| View (⧉) / Menu (☰) | Inventory (a boat's hold when aboard); **hold ⧉** to accept an invite or trade request / map; **hold ☰** for the crew panel | Map: LT/RT zoom, right stick slides it; ☰ = done on the keyboard |

In build mode: LB/RB pick a piece, X rotates, RT places, A upgrades, Y dismantles, ▶ exits.

On-screen prompts switch to controller buttons as soon as you use the controller.

**Phones need HTTPS.** Browsers only let web pages read controllers on secure (HTTPS) pages, and
`localhost` counts as secure. A phone opening `http://192.168.x.x:8080` won't see the controller.
Choose one:

- **Host it** anywhere that gives you an HTTPS URL. A real online game needs this anyway.
- **Local Wi-Fi testing** with a self-signed certificate:
  ```bash
  openssl req -x509 -newkey rsa:2048 -nodes -keyout data/key.pem -out data/cert.pem -days 365 -subj "/CN=deadzone.local"
  TLS_CERT=data/cert.pem TLS_KEY=data/key.pem npm start
  ```
  On the phone, open `https://<your-computer's-LAN-IP>:8080` and accept the certificate warning.
  (Safari: Show Details → visit this website.)

Then press any button on the controller; browsers only expose a controller after a button press.
For full screen on iPhone, use Share → **Add to Home Screen** and launch it from there.

## Apps

- **Phones and computers** can install the game from the browser: it's a web app (manifest, icons,
  service worker). The lobby shows how.
- **Android TV (NVIDIA Shield) and Android phones:** `android/` is a small app that opens the live game
  full screen, shows on the TV home row, and lets sound play without a tap. GitHub builds it
  (`.github/workflows/android.yml`) whenever `android/` changes, and puts it on the game's site at
  `/apk/deadzone.apk`. It's signed with a test key kept in the repo, so each build installs over the
  last; a store release would need a private key.

## Tests

```bash
npm test
```

Includes unit tests for the level curve, unlock schedule and attachment stat math, plus end-to-end
tests that boot the server and check that the gunsmith enforces level and parts requirements and only
works at your own stash. Another end-to-end test boots the server, has one player shoot down another player's stash
house door, walk in, take an item, shoot the owner, then restarts the server and checks the stash,
door state and loot all persisted.

**Load test.** `node tools/load-test.mjs 40 100 150` starts a world and connects that many fake
players (half crowded into towns, half spread out) and reports how long each server tick takes. On
a 4-core test machine: 100 players run comfortably (8 ms of the 50 ms tick), 150 is busy (15 ms
average, spikes to 45 ms). The hub lets 100 into a world (`WORLD_CAP`).

**Controller check.** `tools/controller-check.mjs` plays the game in a real browser with a simulated
controller and nothing else: it types a callsign on the on-screen keyboard, searches for a friend,
deploys, founds a crew, shops, and accepts a trade request. It needs Playwright with Chromium, which
is not a dependency of the game; how to run it is at the top of the file.

## Architecture

```
client/   Browser client (Three.js): rendering, input, local movement prediction, HUD, inventory
server/   Authoritative Node.js game server (HTTP + WebSocket), simulation, bots, persistence
shared/   Code both sides run: map generation, collision, ray casts, arsenal, gunsmith parts,
          level curve and unlock schedule
```

"Live all the time" means the world has to exist when nobody who owns it is online, so this uses
**dedicated authoritative servers**, not pure peer-to-peer. A peer-to-peer host's world disappears
when the host leaves, and a peer can't be trusted with loot or stash contents (cheating). Every move,
shot, hit, pickup and stash transfer here is validated server-side: movement is speed-clamped and
swept through collision so players can't pass through stash walls, fire rate and ammo are checked, and
hits are traced on the server.

## Scaling this into a real game

This is a playable vertical slice meant to prove the design. The likely next steps are:

1. **Engine:** move the client to Unreal or Unity for animation, real cover-snapping and production art.
   The server-authoritative design carries over (e.g. Unreal dedicated server, or Unity + Netcode/Mirror).
2. **Netcode:** send inputs instead of positions, add server-side lag compensation for hit
   registration and snapshot delta compression.
3. **Persistence:** swap the JSON file for a database (Postgres/Redis) so a cluster of server shards
   can share characters and stashes.
4. **Raid design:** fair raids are in (raid windows, offline sealing, the raid share, ruins). Next is
   land rights and upkeep: a build budget tied to land you hold and pay tax on.
5. **Progression depth:** per-weapon XP and challenges for unlocking parts, prestige, and more
   platforms and attachments.
6. **Content:** missions/landmarks, a dark-zone-style extraction loop, and more.
