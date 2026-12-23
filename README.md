# By Heart

**Learn a real route before you leave, so that the phone can stay in the bag.** A browser prototype for riders in Bengaluru. It uses open map data. It needs no account, no key and no server.

![Five phone screens: plan the trip, watch the turn, miss it on purpose, decide yourself, go without the phone](docs/phone.webp)

## The idea

Navigation apps choose routes that only a navigation app can follow. A memory game on top of such a route trains the person to do the job of the machine.

By Heart changes the route first. It looks for the way with the **fewest things to remember**, inside a small time limit. Then it teaches you only those things.

| Sony Centre Signal to National College metro | Fastest route | By Heart |
|---|---|---|
| Things to remember | 9 | **4** |
| Time, without live traffic | 30.0 min | 30.9 min |
| The route in one line | Left. Left. Right. Flyover: stay below. Left. Keep right. Keep left. Right, right again. Left. | **Second ramp left. Flyover: up. Circle: right. Left.** |

This trip is better than a normal one. On 240 random trips, the normal gain was 2 or 3 fewer things for about one more minute. All numbers, also the weak ones, are in [the checks](research/3-checks.md).

**Nobody has tested it yet.** I do not know if people remember more with it. The [24-hour experiment](research/4-experiment.md) with five people is ready to run. It is a screen of the app: put `#test` at the end of the address.

## Start it

You need [Node.js](https://nodejs.org) 22.

```bash
npm install
```

```bash
npm run dev
```

Open the `Local` address on the Mac. Open the `Network` address on the iPhone, on the same Wi-Fi.

To make one file that also works without a network:

```bash
npm run build
```

Then open `dist/by-heart.html` on the Mac. The same command also makes `dist/private/index.html`, a copy for a private page on claude.ai. There, the answers of the experiment stay with the page, so that a phone and a laptop can share them.

## What you can do

1. **Choose a trip.** Search for a place, or move the pins on the map.
2. **Move the ruler.** It trades minutes for things to remember.
3. **Learn it in about 90 seconds.** You watch each turn from the saddle. The app flies over the boring part. Then you *miss* the most expensive turn on purpose, so that you know the place that tells you "too far". Then you ride again and decide alone.
4. **Do the cold check the next day.** No help. All right: go without the phone. One mistake: take the phone.
5. **See your city grow.** Turns that you know cost nothing on the next trip. The app shows how many neighbourhoods are now one new turn away, and which turn opens the most.
6. **Get lost on purpose.** It drops you at a random junction. You say which way your goal is.
7. **Add your own ride video.** Give it a video and its GPX track. It cuts the clips at your turns. The video stays on your device.

## What is real in the picture

One rule: **solid lines are in the map, dots are a guess.** Streets, one-way rules, building outlines, parks and landmark names are real. The height of 98% of the buildings is not in any open map, so their walls fade into dots. The page "What is real?" in the app lists the rest.

## Where things are

| Folder | What is in it |
|---|---|
| `research/` | [1 Discovery](research/1-discovery.md), [2 Reinvention](research/2-reinvention.md), [3 Checks](research/3-checks.md), [4 Experiment](research/4-experiment.md), and the raw results |
| `src/engine/` | The street graph, the router that counts things to remember, the cost of a missed turn, the memory. No browser code |
| `src/world/` | The 3D street, drawn like a notebook (Three.js) |
| `src/ui/` | Plan, lesson, city, and the page "What is real?" |
| `src/ui/kit.js`, `src/engine/trial.js` | The 24-hour experiment: the screens, the plan and the rule |
| `pipeline/` | Python. Downloads the open map data and builds `public/area.bin.gz` |
| `scripts/` | The studies on random trips, the check of the rule and the report of the experiment, and the two one-file builds |
| `tests/` | Unit tests, and flows in a real browser |

The practice area is 9.5 by 6 km, from Basavanagudi to Indiranagar. To move it, install `numpy`, `pyarrow` and `shapely`, and run `pipeline/fetch.py` and then `pipeline/build_area.py west south east north`. For another city, also change `BBOX` in `fetch.py` and the names of the first trip in `src/main.js`. I tested only this area.

## Tests

| Command | What it does |
|---|---|
| `npm test` | Engine and tools, a few seconds |
| `npm run test:browser` | 30 flows in Chromium on the finished build. Run `npm run build` first. Needs Playwright |
| `npm run test:webkit` | The same flows in WebKit, on Linux |
| `npm run test:safari` | The same flows in Safari on a Mac. Run `safaridriver --enable` one time before. **I could not test this command here** |
| `npm run study` | The study on 240 random trips. Needs the pipeline data |
| `npm run audit` | Compares five routes with the raw map. Needs the pipeline data |

## Sources and licences

- Streets, areas and most buildings: © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright), through [Overture Maps](https://overturemaps.org), release 2026-12-16.
- Other buildings: Google Open Buildings and Microsoft, through Overture, ODbL. Some places: Meta and Microsoft, through Overture, CDLA-Permissive-2.0.
- Satellite picture in the checks: contains modified Copernicus Sentinel data 2026.
- Fonts: Kalam and Hanken Grotesk, SIL Open Font License. 3D: Three.js, MIT.
- The map file `public/area.bin.gz` is made from OpenStreetMap data, so it is also under the ODbL. If you publish the app, keep the credits.

The map can be wrong and roads change. What you see on the road is always right.
