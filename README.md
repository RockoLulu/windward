# Windward

A sailing game for the browser, built with three.js. Sail a Laser, Moth, 49er, J/70, Dragon, Comfortina 39, Swan 60, AC75 or a three-masted tall ship in match races, fleet races, races against friends, or on a cruise. Or leave the sails ashore and drive the coach's RIB, an 80-foot motor yacht or a jetski: exploring, racing against the computer, or racing your friends. Or take off in a seaplane, a motor glider or the fastest seaplane ever built and see the same waters from the air. There are nine waters: the Swedish skärgård, Norwegian fjords, the Danish coast, the Caribbean, the Mediterranean, the Arctic, the Antarctic, a desert coast, and the Schlei, a real inlet of the Baltic at its true size.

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
| Throttle of a motor boat | right lever, up is ahead | W / S, N for neutral |
| Fly: bank, nose up or down | the pad is a stick: sideways, down / up | ← →, ↓ / ↑ |
| Seaplane: flaps, rudder pedals, water rudders | button; pedals and rudders with *Real rudder* | F, Q / E, J |
| Racing seaplane: rudder pedals, water rudders | pedals and rudders with *Real rudder* | Q / E, J |
| Motor glider: engine, wheel, airbrakes | buttons; the lever works the airbrakes while the engine is off | N, J, F |
| Board or keel | left slider | F down, R up |
| Crew weight | turn off Auto hike | Q in, E out |
| Gennaker or spinnaker, flatten, reef | buttons | G, X, V |
| Auto trim, hold course | buttons | T, H |
| Engine or paddle: ahead, astern (exploring) | buttons | N, J |
| Moor, cast off | button at the top | K |
| Right a capsized dinghy | large button, tap or hold | Space, tap or hold |
| Camera, chart, menu | buttons | C, M, Esc |
| Race guide on the water | button | L |
| Talk on the radio (rooms with friends) | hold the key on the handset | hold B |
| Places on board, leave the helm | *On board* button | P then a number, L |
| Walk, when not at the helm | stick, bottom left | arrow keys |
| Mission: throw a package or heave it overboard, lights on or off | buttons | O, I |
| Look around, zoom | drag, pinch | drag, wheel |

The scale at the top right shows the sheet as a black line and the best trim as a coloured band; the slider marks it too. Hints, automatic trim and automatic hiking can be switched in Settings.

Ribbons on the sails show the flow: all streaming aft is right, fluttering to windward means pull in or bear away, drooping to leeward means ease or head up. The vane at the masthead points into the apparent wind; close-hauled, its tail sits over one of the two tabs.

Steering comes in two kinds, also in Settings. *Simple* turns the boat the way you push. *Real rudder* puts your hand on the helm: on the Laser, Moth, 49er, J/70 and Dragon you push a tiller, so the boat turns the other way; the larger boats and the motor boats have a wheel, the jetski a handlebar. In the seaplane and the motor glider *Simple* means that you choose bank and climb (with the glider's engine off: bank and speed) and she levels out when you let go; with *Real rudder* you have the bare stick and the pedals.

The Moth and the AC75 fly on foils. Sail across the wind until the hull lifts, then head up or bear away in wide, smooth turns.

The tall ship is a barque of 81 metres and 1,760 tonnes. She points no higher than about 60 degrees to the wind, needs a minute or two to tack, and in light air misses it: turn away from the wind instead. The sheet slider braces her yards, and *Reef* takes in the royals, then the topgallants, then the courses.

Three boats have engines instead of sails. Push the lever ahead and they lift their bow, climb over their own wave and plane; pull it down for astern.

- **Coach RIB**: 6.3 m, one outboard. Planes from about 13 knots and makes about 37 flat out, less in a chop. She only steers while the propeller pushes or she has way on, and in a hard turn at speed the propeller can lose its grip: ease the throttle.
- **Motor Yacht 80**: 24.4 m, 62 tonnes, two diesels of 1,900 hp. Planes from about 17 knots, makes about 34, and needs about 130 m to stop from there with the engines astern. At a crawl the wheel works both engines and the bow thruster, so she turns on the spot. Her wash rocks everybody near by. She draws 1.8 m and stands 7.5 m above the water, so the bridges of the Schlei have to open for her. Guest pontoons and some quays have room for her; elsewhere she takes a yellow buoy.
- **Jetski**: 3.4 m, 230 hp through a water jet. Planes within two seconds and makes about 53 knots on flat water. She steers with the jet alone, so without throttle she runs straight on; the lever astern drops a bucket over the jet, which brakes. She leans into turns, jumps off waves, and can throw you off: swim to the stern, roll her upright and climb back on with the large button. There is a seat for a friend.

All three race against the computer in match and fleet races, one class at a time, and against friends in any mix, or only come along to watch. Power gives way to sail; between motor boats, whoever has the other to starboard gives way, and so does whoever overtakes. There is no trainer for them.

The **Seaplane** is a bush plane on two floats: 14.6 m of wing, 2.3 tonnes, a radial engine of 450 hp and six seats. She is for exploring and for *Sail together*, not for races.

- **Taking off**: turn into the wind, one notch of flaps, full throttle. She lifts her nose, climbs onto the step and skims; at about 60 knots ease the stick back. That takes 25 to 30 seconds and 500 m in a calm, about half the distance in a breeze. Raise the flaps once she climbs.
- **Flying**: she cruises at about 110 knots and makes about 122 flat out. Below about 60 knots, or 50 with full flaps, the wing lets go: a horn warns you first. Stick forward and power bring her back. *Hold* keeps heading and height. The round instrument is an artificial horizon.
- **Landing**: into the wind, full flaps, little throttle, then hold her a metre above the water until she settles. Touching down across the wind or nose first can turn her over.

Trees, houses, masts and bridges are solid. After a crash the game says what happened and puts her back on open water near by; after a landing on a field a button does that. On the water she swings into the wind like a weathercock, and the water rudders under the floats steer her at a walk. She lies at guest pontoons and low quays, where the wing passes over the edge, or at a buoy. She flies up to 1,500 m, and turns round by herself at the edge of the map. By default pulling the pad down raises the nose, as on a real stick; *Settings* has it the other way round.

The **Racing Seaplane 1934** is the Italian record machine: 9.5 m of span, 2.9 tonnes, 3,100 hp from twenty-four cylinders and two propellers that turn against each other. She reaches 383 knots, 709 km/h, close above the sea. One seat; friends fly beside you.

- **Taking off**: she has no flaps and wants smooth water. Full throttle, keep her straight, and at about 105 knots ease the stick back. That takes 35 to 40 seconds and 1.1 km in a calm. In more than about 15 knots of wind the sea gets too rough for her.
- **Engine**: the skin of wings, floats and struts is the radiator and needs wind. Full throttle for long on the water boils it, and power drops.
- **Flying**: at full speed a turn at 75 degrees of bank takes a circle of almost two kilometres and presses with more than 4 g. Pull harder and your sight goes grey. She turns back from the edge of the map earlier than the others, by the room she needs. Beyond 455 knots, in a dive, she breaks.
- **Landing**: throttle back early, 130 knots on the way in, and let her touch at about 115. She runs on for up to a kilometre. She lies at a buoy only, because her wing is too low for what stands on a pontoon; five of the ten harbours on the Schlei have none.

The **3 km speed course** is there for every aircraft, in every region: *Menu* or the chart, then *3 km speed course*. Two pairs of pylons stand 3 km apart, and each way counts once: the mean of both is the result, so that the wind cancels. Fly no higher than the pylons, 75 m, over the course and for half a minute before it, and do not come down more than 30 m on the way in, or it was a dive. The game says why a pass did not count. The best five of each aircraft are kept in your profile, with a note when anything was upgraded, and for the racing seaplane with the record of 23 October 1934 among them. In a room you see everybody's best of the session. In Norway the mountains leave the racing seaplane no room to turn low.

The **Motor Glider** is a two-seater with 18 m of slender wing, 650 kg with both seats taken, and a 65 hp engine that folds away into the body. She starts from grass airfields, at least two in every region, marked green on the chart. All of them are made up, also those on the Schlei.

- **Taking off**: lever up, keep her straight; at about 45 knots she flies by herself, after 150 to 300 m. She climbs about 3 m/s. High enough, tap the engine button to stop it, once more to fold it in, and bring the wheel in.
- **Gliding**: best at 55 knots, 45 m ahead for each one down, and she sinks least, 0.6 m/s, at about 45. She stalls at about 38 and must never go faster than 145. The engine standing out costs almost half the glide, open airbrakes most of it. The green line on the chart is as far as she gets from here.
- **Staying up**: by day the air rises under the heaped clouds, best over land and under clouds with a clear edge, and sinks between them; the ones in rags carry nobody any more. It also rises where the wind blows against a slope. The variometer beeps when you go up and hums when you go down; you can switch the tone off in Settings. At night and in rain only the slopes are left.
- **Landing**: wheel out, into the wind at about 55 knots, and hold the slope with the airbrakes; right out they work the wheel brake too. Landing in a meadow or on the water ends the flight, and one tap takes you back to the airfield.

Waters are chosen on a globe: turn it, zoom, tap a landscape, or take the *List*. The chart zoomed out all the way becomes the same globe, with your position and the neighbouring coasts, their bearing and distance.

**From coast to coast**: on a cruise nothing ends at the edge of the chart. The sea goes on, the coast sinks behind the horizon, and 10 to 20 km further on the next one comes up out of the haze, with its own wind, light and time of day. Tap a coast on the globe to sail for it; the arrow then leads there. Clear of land and ships *Time-lapse* appears (key P): the boat sails on through real waves at her real speed while the sea she is on carries her over the ground up to 120 times as fast, and the clock keeps up. With a coast set and *Hold* on the crew steers and trims meanwhile, in long tacks when the wind is ahead; a tall ship goes on under engine then. Land, ships, ice and squalls end it. A crossing takes two to six minutes, in an aircraft about two at up to four times real time. You can go round the world, and over the poles. The first call at a coast by sea earns credits, the first time round the world a good deal more. In a room the host's crossing takes everybody along, and the time-lapse waits until all are together.

Mark a point on the chart and an arrow on the water shows the way, with distance and time. On a cruise, look out for birds, seals, dolphins and whales; which ones depends on the waters. Container ships, ferries and yachts keep to the waterways and do not give way; near the beaches people water-ski, windsurf and ride jet skis. *Feedback* in the menu opens a filled-in GitHub issue, which you check and send yourself.

In a race the next buoy stands in a magenta light, and the chart shows the way round the course: where to tack or gybe and which side to leave each mark on. *Guide* draws the same way on the water, with an arrow for where to steer. It plans on the average wind and leaves out the other boats.

The *Trainer* is a choice when you set up a race on your own, with or without opponents, and off at first. A yellow line on the water and on the chart shows the fastest way this boat can sail from where she is now, through the wind as it will really blow. It says where to tack or gybe and why, shows the best speed and wind angle next to yours, and counts the seconds lost against a perfect run, by leg at the finish. Other boats are left out of the reckoning. Races with the trainer pay no prize money.

Races, barrels, lighthouses and harbours earn credits for upgrades to sails, rig, laminate, bottom, foils and deck gear. All boats are available from the start.

The sea floor shelves towards the shores, and in Sweden, Denmark and the Caribbean real shallows lie around the waterways. The instruments show the depth, yellow when the water under the keel or board gets thin and red just before it touches; the chart has depth contours, soundings when zoomed in, and the buoys. Coming in from sea, leave red cans to port and green cones to starboard; in the Caribbean the colours are the other way round, as they are in the real world. The buoys flash red and green at night.

The Schlei runs 42 km from Schleswig to the Baltic at Schleimünde, metre for metre, with its own buoys and landmarks. Beside the channel it is two to four metres deep. The bridges at Kappeln and Lindaunis open when you come near: wait for two green lights. Give the cable ferries at Arnis and Missunde room; they stop for you. The water is brown with silt and clears off the mouth; besides yachts you meet a fishing cutter, an excursion boat and a work boat. Small boats race on the Grosse Breite; keelboats with deep keels, foilers and motor boats among themselves race off the mouth.

The Arctic and the Antarctic are made up too. In the north fjords cut into bare mountains, two glaciers end in walls of ice that calve into the sea, and a settlement of coloured wooden houses lives from what a ship brings. In the south lie an ice shelf with table icebergs, a drowned volcano one can sail into, colonies of penguins on black sand, and a research station with a runway of ice.

- **Ice**: floes, bergs and the low lumps called growlers drift with wind and current, and they are solid. A touch at walking pace is a knock; at speed it stops you, and it wrecks an aircraft on the water. Waterways, harbours, race areas and take-off runs stay open, and the chart hatches the waters where ice drifts. Everybody in a room has the same ice.
- **Wind**: cold air falls off the glaciers in gusts that die away within two kilometres. Snow showers belong to the changing weather there, and rarely a white-out.
- **Light**: *Season* sets midnight sun or the dark months. In the dark, and on clear nights, there are polar lights.
- **Rooms**: with somebody whose version does not know the new waters yet, the room sails in an old one.

The desert coast is made up. Dunes run down into the sea, an arm of water winds through a gorge of red rock with room for a mast or a wing, and behind it lie salt flats, a lagoon with reefs and mangroves, and an oasis with an airfield on hard sand. The sea breeze builds through the day. Thermals over the sand often have no cloud on top: dust devils show where they are, for everybody at the same places. Now and then the weather brings a sandstorm; watch for the brown wall in the north-east. Caravans, flamingos and the sails of the wooden cargo boats keep to the shared clock too.

Tap speed, wind, heading, depth or a distance to change its unit. Drag on the water to look around: the picture follows your finger, so pull down to see the top of the mast.

### Missions

*Menu → Missions* or the page of a harbour, while exploring. Nothing starts by itself, and without a mission there are no patrol boats.

- **In the air** (seaplane or motor glider): three packages come on board while you stand still at a harbour or airfield, and their weight counts. The arrow leads to the mark; *Throw* lets one go. It keeps the speed of the plane, opens a small parachute, drifts with the wind and then floats, with smoke by day and a lamp by night. The nearer to the mark, the more it brings. From 100 m it falls for about 16 seconds and lands 40 to 80 m further on in still air, plus what the wind adds. Settings on the mission page can show a cross where it would land.
- **On the water**: go alongside at less than 4 knots and wait a moment, then take the package to the quiet cove on the chart and stop there.
- **Alone** the computer plays the other half. **In a room** set to *Sail together* everybody has the same mission, and everybody is paid in full.
- **The coastguard** goes its rounds past harbours and fairways and notices what can be seen: parachutes, smoke, lamps, a boat that stops beside a package. The eye at the top fills as they grow suspicious. They are much faster than a sailing boat but need 1.6 m of water. Shallows, islands and the dark with your lights out help; so does a friend who draws them away, and a boat that keeps turning sharply is hard to board. Heave to with cargo on board and it is gone, with a small fine; thrown overboard in time it only sinks. The mission page sets how keen they are; in a room the host chooses:

| | Sleepy | Alert | Relentless |
|---|---|---|---|
| Patrol boats (with more than two players) | 1 (2) | 2 (3) | 3 (4) |
| Flat out | 23 kn | 27 kn | 37 kn |
| Sharp turns | shake them off | buy about two minutes | buy little |
| Work together | no | against fast boats | always: one follows, another cuts the way off |
| Fine, pay | half, 80 % | as usual | double, 150 % |

### Docking

Every harbour has free berths: corners on the water in magenta near by, and magenta bars on the chart. Quays, pontoons and moles are solid. Lower the sails, come in with the engine slow ahead (one press; a second gives full power, a third neutral) and stop her with *Astern*. Slow and roughly parallel beside a berth, *Moor* puts the lines ashore; above 2.4 kn the quay leaves a knock and a message. *Go alongside* does it all for you. *Harbour* opens the page for boats, upgrades and the time of day, and *Cast off* lets the lines go.

Big foilers cannot lie beside anything, so the AC75 makes fast to a yellow buoy. The tall ship drops anchor in the roads. Dinghies, which have no engine, paddle in at one speed. Others in a room see lines, fenders and lowered sails, and no two boats share a berth.

## Inviting friends

*Race friends → Create room* gives a link for up to six players. The link points at wherever the game is hosted: from the published page it works for anyone, from `npm run dev` only on the same network. Every push to `main` publishes the game to GitHub Pages; `dist/` from `npm run build` also runs on any other static host. No game server is needed.

In a race the host picks a class, sail or motor, or leaves it at *Any boat*. In a mixed fleet the slowest class sets the length of the course and the biggest boat the length of the line and the room at the start. Whoever has a motor boat chooses *Race* or *Only watch*.

Players connect directly to each other over WebRTC. Finding each other uses the free public [PeerJS](https://peerjs.com) broker, a third-party service with no uptime promise; as with any direct connection, players in a room can see each other's IP address. Two devices on different networks, above all mobile ones, often cannot reach each other directly and need a relay (TURN server); without one, both are told that their networks are in the way. Broker and relay are set at build time, the relay's name and password end up in the public page:

```bash
VITE_PEER_HOST=peer.example.com VITE_PEER_PORT=443 VITE_PEER_PATH=/ npm run build
VITE_TURN_URLS=turn:relay.example.com:80,turns:relay.example.com:443 VITE_TURN_USER=name VITE_TURN_PASS=password npm run build
```

The publishing workflow takes the relay from the repository variables `TURN_URLS`, `TURN_USER` and `TURN_PASS`.

### Other boats, computer and real

Exploring alone, a handful of computer sailors are out as well. They head for harbours and lighthouses, tack up when they must, heave to now and then and change their minds. On the chart they are plain grey outlines.

Before the first trip the game asks once whether you want to sail among other players. With *Yes*, up to eight people exploring the same region see each other: real players have a pennant with their name over the masthead and a coloured mark with their name on the chart. Tap a name to hide that player. The answer is kept per player and can be changed in Settings; without a *Yes* nothing is connected. Your name and IP address become visible to the others.

Everybody in open water has the same weather, time of day and ships, worked out from region and date, so these cannot be chosen and time cannot be sped up. There is no radio and no chat among strangers, and boats of strangers pass through each other.

### Sharing a boat

When a room is set to *Sail together*, everyone picks their own boat or a place on a friend's: one on a Laser or Moth, two on a 49er, three on a Dragon, four on a J/70, five on the RIB, two on the jetski, two on the motor glider, up to six on the seaplane and the bigger ones. The skipper gets the helm, the second player the sheets, the third the headsail and gennaker. *On board* lists the places; tap one, or walk there and stop. If somebody has it already they are asked, and with one tap you change places. On the Swan, the AC75, the tall ship and both aircraft two can steer. On the ship the second player braces the yards and the third takes in sail, and there are 80 metres of deck to walk. What nobody holds, the skipper works, or the crew.

Everybody's weight counts where they stand, a lot on a skiff and little on a maxi. If the skipper leaves, somebody on board takes over; if the host leaves, the room closes. Sailing alone on a keelboat you can also leave the helm and walk about while the autopilot holds the course.

### VHF radio

In a room, in the lobby as well as on the water, everyone has a handheld VHF. Hold its key and speak; let go to listen. As on a real channel, one person talks at a time and the first to press has it. Tap the display to switch between channels 6, 8, 72 and 77, to set the volume, or to send a short call such as *Starboard!* without speaking. The hiss grows with the distance between the boats. *Settings* turns the radio off altogether.

The browser asks for the microphone when you first press the key. Voice goes from player to player over WebRTC, only within the room and only while the key is down; nothing is recorded, and leaving the room switches the microphone off. Without a microphone you still hear the others. Browsers allow microphones only on `https` pages and on `localhost`.

Each boat is simulated on one device, her skipper's, which reports her position, so this is for friends, not for ranked play.

## How the physics works

`src/sim` has no rendering code and runs the same in Node.

- **Hull**: six-degree-of-freedom rigid body at 120 Hz. The hull is cut into volume cells that are tested against the wave surface, which gives buoyancy, righting moment, pitching and bow burying. Friction and wave-making resistance depend on speed and waterline length; light boats can plane.
- **Sails**: each sail is a set of strips with lift and drag from its own angle of attack in the local apparent wind, including wind gradient, twist, luffing, stall, blanketing and boom inertia. A square rig is grouped by mast and braced no closer than 34° to the centreline; taken aback it stops the ship and drives her astern.
- **Keel and rudder**: foils with finite aspect ratio, induced drag and stall. Raising the daggerboard cuts drag and increases leeway. The J/70 keel carries ballast, so lifting it also costs stiffness. At low speed the foils stall, which is how you end up in irons. One deliberate liberty: with way on, a helm past half lock turns the boat about twice as fast as life, so big boats tack in five to seven seconds.
- **Foils**: the Moth steers its height with a wand and flaps, the AC75 with its foil arms. Lift depends on speed, angle and depth, and is lost when a foil comes too near the surface.
- **Motor boats and planing hulls**: they ride on strips of a deep V that push water down as they meet it, which gives the hump, the planing angle, the bank in a turn and the slam. Engines follow their torque curve against the propeller, which slips and races when it sucks air. The yacht has two shafts with rudders in their wash, the jetski a pump that needs water in its intake.
- **Seaplane**: wing, tail and fin are cut into sections with lift, drag and stall from the air each of them meets, so a dropped wing, adverse yaw, slipping and the cushion over the water come by themselves. The propeller loses thrust with speed, blows over the tail and turns the plane against itself. The floats are planing hulls with a step. The wind grows with height, and there is rough air in the lee of hills.
- **Racing seaplane**: size, weight, power and top speed are the published ones. Nothing was published about her stall, take-off and landing: 100, 119 and 115 knots are reckoned from wing and weight, and the heat of the engine is reckoned as well.
- **Motor glider**: the same wing sections with a glider's figures, one main wheel, a tail wheel and wing tips that can touch the ground. The rising air is worked out from the place, the time and the seed of the weather alone, so that everybody in a room finds the same lift under the same clouds.
- **Packages**: a throw is one record of place, speed, wind and time, and everything after it follows from that and the clock, so that every device in a room sees the same fall and the same drift. One device, the host, decides who lifts what and steers the patrol boats (`src/sim/run.ts`, `coastguard.ts`, `src/net/runlink.ts`).
- **Crew**: movable weight, trapezes on the 49er. After a capsize they swim round to the board (the foil on the Moth), lean out until the sail lifts and drains, and climb in over the side; left alone a dinghy slowly turns upside down.
- **Wind and sea**: gusts drift downwind and are drawn on the water where the sails feel them. Shifts oscillate. Islands and other boats cast wind shadows. Waves build with the wind and shrink in shelter and shallow water.

Wind and waves are a pure function of a seed and a clock, so networked players share the same sea without sending it.

Dimensions follow published figures where available and are estimated elsewhere. `npm run polar` prints the resulting speeds.

## Graphics

- **Sky**: single scattering through air, haze and ozone, with ray-marched clouds, drawn into a panorama a few columns per frame. Water, haze and boats all take their light from it.
- **Water**: the waves the hull feels, plus short crossing waves and ripples whose steepness follows the local gust. The steepest crests break; two maps around the boat (`src/render/seamap.ts`) keep the foam on the water where it was made, so it stays behind and fades while the wave runs on. Waves too small to see become roughness, so glitter and reflections stay right at any distance.
- **Land**: each region is grown from its own recipe of rivers, moraines, volcanoes or limestone, then covered with photo ground, woods and villages. The chart is drawn from the same heights the keel touches.
- **Boats**: working rigs, with sheets and halyards led through blocks, clutches and winches.
- **Wildlife**: flocks, pods and whales that keep to the depths they like and give way to boats.
- **Open water**: there is no server that knows who is out. `src/net/openwater.ts` agrees on six names per region and day at the PeerJS broker. Whoever finds one free hosts there, the next ones join; when the host leaves, the one longest on board takes over the name. Only hosts stay connected to the broker. Everything that arrives is checked for size, form and range, and names go through `names.ts`.
- **Traffic**: `src/sim/ships.ts` lists per region which ships run on which lanes and how often; `traffic.ts` turns that into a two-hour timetable in which no two ships meet too closely. A ship's place follows from seed and clock alone, so a room needs no messages for it. Ship waves are one formula in `wash.ts`, read by the hulls and by the water shader. `watersports.ts` holds the skiers, windsurfers and jet skis.
- **People**: skinned bodies posed by inverse kinematics to each boat: hiking, on the wire, at the wheel, on the rail, swimming.
- **Quality**: phones use smaller textures, fewer cloud steps and no bloom. Resolution adapts to the frame rate. *Settings → Graphics* overrides the choice.

Wind, sails, whales and the open sea are synthesised while you play. Gulls, the ripple along the hull and waves on a shore are cut from recordings (see Sounds), loaded after the first tap and only for the waters you sail; where they fail to load the synthesised versions play instead.

The trainer knows the wind to come from the same seed and clock. It searches the water for the fastest way in the manner of weather routing, in a worker, with the speed of each boat for every wind angle and strength, the cost of every tack and gybe, and the shallows. Those speeds come from the simulated boats: `node tools/bake/polars.ts [boat]` sails them in a tank and writes `src/sim/polars.ts`. Run it again after changes to a boat or to the physics. A boat without a table is measured roughly when the race begins.

The globe (`src/render/planet.ts`) is one ball drawn pixel by pixel into the game's own canvas, and only when something on it has moved. Its landscapes are small pictures of the real height grids; after a change to the land run `node tools/bake/globe.ts`. From an aircraft the horizon bends (`src/render/bend.ts`): on the way to the screen everything sinks with the square of its distance, while the world underneath stays flat. The ways over the sea (`src/ui/seaway.ts`) are searched round the coasts on a coarse map of land and water, baked with those pictures.

`tools/bake` turns the source assets into the files in `public/crew` and `public/nature`; the sources are not in the repository.

## Development

```
src/sim      physics, weather, racing rules, AI
src/render   sky, ocean, boats, crew, islands, effects
src/game     session loop, profile, sound
src/net      peer-to-peer rooms, voice, open water
src/ui       instruments, touch controls, menus, chart
tools        polars, AI race runs, screenshots, browser test
```

```bash
npm test           # physics, land, waterways, the Schlei, race route, trainer, radio and unit tests
npm run test:e2e   # drives Chrome: races in all waters, capsize, a flight, a mission, two-player room
npm run test:globe # choosing waters on the globe with a finger, the keyboard and the list; the chart that leads over to it
npm run test:voyage # a dinghy sails and a seaplane flies from one region to the next
npm run test:radio # voice between three players, with a fake microphone
npm run test:crew  # three players on one boat, over a slow and lossy connection
npm run test:meet  # strangers in open water, over a local broker
npm run test:rooms # getting into a room when lines break, motor boat races, two people flying, a mission for two, a room crossing to the next region
npm run build
```

Berths and everything solid in a harbour come from `src/sim/ports.ts`, lines and fenders from `src/sim/mooring.ts`; `src/game/dock.ts` ties them to a session.

Waterways are plain data in `src/sim/seafloor.ts`: centreline points with half width and depth, from sea to harbour. Dredging, buoys, their lights and the chart follow from that.

Sailors are made from [MakeHuman](http://www.makehumancommunity.org) assets, ground, foliage, roofs, walls and teak from [Poly Haven](https://polyhaven.com) textures. Both are CC0.

The Schlei's outline, channel, buoys, bridges, piers, woods, streets and building positions come from map data [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright). `src/sim/schlei-data.ts`, made from it by `tools/bake/schlei.ts`, is a derived database available under the [Open Database License](https://opendatacommons.org/licenses/odbl/). Hills and depths there are modelled on published figures. The game is not for navigation.

## Sounds

Recordings in `public/sound`, trimmed, filtered and looped, all public domain or CC0:

- Herring gull calls: avphillips, PDSounds, via [Wikimedia Commons](https://commons.wikimedia.org/) (public domain).
- Laughing gull calls: U.S. Fish and Wildlife Service (public domain).
- Water rippling at a pontoon and small waves on a beach: Joseph Sardin, [BigSoundBank](https://bigsoundbank.com) (CC0).
- Small waves: Denis Chardonnet, [BigSoundBank](https://bigsoundbank.com) (CC0).

Windward is not affiliated with or endorsed by the makers of the boats it depicts.
