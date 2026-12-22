# Windward

A sailing game for the browser, built with three.js. Sail a Laser, 49er, J/70, Comfortina 39 or Swan 60 in match races, fleet races, races against friends, or around an archipelago.

**[Play it](https://rockolulu.github.io/windward/)** on a phone or a computer.

```bash
npm install
npm run dev
```

Open the printed `Network` address on a phone on the same Wi-Fi. In Safari, *Share → Add to Home Screen* gives a full-screen app when the game is served over HTTPS.

## Playing

| | Touch | Keyboard |
|---|---|---|
| Steer | round pad, bottom left | A / D or ← → |
| Sheet in / ease | right slider, down / up | S / W or ↓ ↑ |
| Board or keel | left slider | F down, R up |
| Crew weight | turn off Auto hike | Q in, E out |
| Gennaker, flatten, reef | buttons | G, X, V |
| Auto trim, hold course | buttons | T, H |
| Engine or paddle (exploring) | button | N |
| Right a capsized dinghy | hold the button | hold Space |
| Camera, chart, menu | buttons | C, M, Esc |
| Look around, zoom | drag, pinch | drag, wheel |

The scale at the top right shows the sheet as a black line and the best trim as a coloured band; the slider marks it too. Hints, automatic trim and automatic hiking can be switched in Settings.

Steering comes in two kinds, also in Settings. *Simple* turns the boat the way you push. *Real rudder* puts your hand on the helm: on the Laser, 49er and J/70 you push a tiller, so the boat turns the other way; the Comfortina and Swan have a wheel.

Races, barrels, lighthouses and harbours earn credits for upgrades to sails, rig, laminate, bottom, foils and deck gear. All boats are available from the start.

## Inviting friends

*Race friends → Create room* gives a link for up to six players. The link points at wherever the game is hosted: from the published page it works for anyone, from `npm run dev` only on the same network. Every push to `main` publishes the game to GitHub Pages; `dist/` from `npm run build` also runs on any other static host. No game server is needed.

Players connect directly to each other over WebRTC. Finding each other uses the free public [PeerJS](https://peerjs.com) broker, a third-party service with no uptime promise; as with any direct connection, players in a room can see each other's IP address. Some mobile and company networks block direct connections. To use your own broker, set at build time:

```bash
VITE_PEER_HOST=peer.example.com VITE_PEER_PORT=443 VITE_PEER_PATH=/ npm run build
```

Each device simulates its own boat and reports its position, so this is for friends, not for ranked play.

## How the physics works

`src/sim` has no rendering code and runs the same in Node.

- **Hull**: six-degree-of-freedom rigid body at 120 Hz. The hull is cut into volume cells that are tested against the wave surface, which gives buoyancy, righting moment, pitching and bow burying. Friction and wave-making resistance depend on speed and waterline length; light boats can plane.
- **Sails**: each sail is a set of strips with lift and drag from its own angle of attack in the local apparent wind, including wind gradient, twist, luffing, stall, blanketing and boom inertia.
- **Keel and rudder**: foils with finite aspect ratio, induced drag and stall. Raising the daggerboard cuts drag and increases leeway. The J/70 keel carries ballast, so lifting it also costs stiffness. At low speed the foils stall, which is how you end up in irons.
- **Crew**: movable weight, trapezes on the 49er, and a real capsize and recovery sequence.
- **Wind and sea**: gusts drift downwind and are drawn on the water where the sails feel them. Shifts oscillate. Islands and other boats cast wind shadows. Waves build with the wind and shrink in shelter and shallow water.

Wind and waves are a pure function of a seed and a clock, so networked players share the same sea without sending it.

Dimensions follow published figures where available and are estimated elsewhere. `npm run polar` prints the resulting speeds.

## Graphics

- **Sky**: single scattering through air, haze and ozone, with ray-marched clouds, drawn into a panorama a few columns per frame. Water, haze and boats all take their light from it.
- **Water**: the waves the hull feels, plus animated ripples whose steepness follows the local gust. Waves too small to see become roughness, so glitter and reflections stay right at any distance.
- **People**: skinned bodies posed by inverse kinematics to each boat: hiking, on the wire, at the wheel, on the rail, swimming.
- **Quality**: phones use smaller textures, fewer cloud steps and no bloom. Resolution adapts to the frame rate. *Settings → Graphics* overrides the choice.

`tools/bake` turns the source assets into the files in `public/crew` and `public/nature`; the sources are not in the repository.

## Development

```
src/sim      physics, weather, racing rules, AI
src/render   sky, ocean, boats, crew, islands, effects
src/game     session loop, profile, sound
src/net      peer-to-peer rooms
src/ui       instruments, touch controls, menus, chart
tools        polars, AI race runs, screenshots, browser test
```

```bash
npm test           # physics and chart tests
npm run test:e2e   # drives Chrome: solo race, capsize, two-player room
npm run build
```

Sailors are made from [MakeHuman](http://www.makehumancommunity.org) assets, ground, foliage, roofs, walls and teak from [Poly Haven](https://polyhaven.com) textures. Both are CC0.

Windward is not affiliated with or endorsed by the makers of the boats it depicts.
