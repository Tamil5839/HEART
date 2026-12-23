# 3. Checks

What I measured, how, and what I could not check. Raw results are in [`results/`](results). No person has used the prototype yet, so there are **no numbers about people** on this page. Where a number comes from a model, it says so.

## Does the main idea hold?

### Do simple routes cost much time?

I took 240 random trips in the real street network of Bengaluru, and compared the fastest route with the simplest route inside a time limit. (`npm run study`)

| Allowed extra time | Things to remember | Real extra time (median, mean) | Trips with 5 things or fewer |
|---|---|---|---|
| none (fastest route) | 9 | 0 | 16% |
| up to 10% | 7 (23% fewer) | 0.6 min, 0.9 min | 28% |
| up to 20% | 6 (30% fewer) | 1.3 min, 1.9 min | 33% |

A second set of 240 trips gave 25% and 30% fewer things, for 1.0 and 1.9 minutes (median). With empty roads it was 21% and 26% fewer, for 0.3 and 0.5 minutes.

**Read this with care.** The demo trip goes from 9 things to 4 for 0.9 minutes. That is far better than normal: only 8% of trips lose half of their things or more within 10% extra time. The normal gain is two or three things for about one minute. One minute is also inside the normal noise of Bengaluru traffic.

### Is it worth it to practise the mistake?

I took 100 trips with 721 turns. For each turn the model rider misses it, goes on for 400 m, notices, and takes the best way back.

- A missed turn costs 3.4 minutes (median). 15% of turns cost less than one minute. 38% cost more than four.
- The worst turn alone holds 29% of the total risk of a trip. The worst two hold 49%.

So the lesson does not treat all turns as equal. It gives the extra practice to the expensive one.

### Does knowledge add up?

This is a model of a person who forgets nothing. It shows what the street network allows, not what people do. Twelve homes, 20 trips each to random neighbourhoods. (`node scripts/compound.mjs`)

| | Routes chosen for memory | Fastest routes |
|---|---|---|
| New things in the first trip | 7.3 | 10.1 |
| New things per trip, trips 11 to 20 | 2.8 | 3.6 |
| Things learned after 20 trips | 68 | 87 |
| Neighbourhoods with nothing new on the way (of 164) | 22 | 22 |
| Neighbourhoods with at most one new thing | 45 | 38 |
| Average trip | 23.5 min | 22.3 min |

So yes, it adds up. But the app does **not** make itself unnecessary for the whole city in 20 trips. It can do that for the places where you go.

## Is the geography true?

(`npm run audit`, then `pipeline/audit.py`)

| Check | Result |
|---|---|
| Five routes (4,711 points) against the raw map | Largest distance 0.07 m. No move against a one-way rule. All road names equal. |
| 50 named landmarks and alarms on those routes | All 50 are in the raw map, within 0.1 m |
| 1,500 random buildings | None missing. Median overlap 98.3% |
| 40 random routes, more than 1,000 moves | Every move is legal. No gaps, no banned turns |
| **Independent:** 427 stops of the bus operator BMTC (feed of 2015) | Median 6.4 m from our roads. On one-way roads, 91% of the stops are on the left of our direction of travel. India drives on the left, so the directions are right |
| **Independent:** satellite picture of 11 February 2026, 10 m per pixel | Our roads, parks and lakes fit best within about one pixel ([picture](results/satellite-check.jpg)) |

The last two matter most, because they do not come from the same map. Satellite picture: contains modified Copernicus Sentinel data 2026.

## Does it work in a browser?

- **38 unit tests and one check of the source code** pass. (`npm test`)
- **32 flows in Chromium and the same 32 in WebKit** pass. WebKit is the engine of Safari. The flows use the finished build like a person does: a full lesson with a mistake, keyboard only, phone size, quit in the middle, the check after a night, a corrected landmark, your own video, no network, storage blocked, no 3D, and both days of the five-person test. (`npm run test:browser`, `npm run test:webkit`)
- No console errors. No request to any other server.
- I also looked at every main screen myself, in both engines, at desktop and phone size.

**The two minutes of the test.** An automatic rider that needs 3 s for each answer finishes the lesson of trip A in 89 s, on a screen of 390 by 660. So 31 s are left for a second ride.

**The 90 seconds.** With an automatic rider, the demo lesson takes 64 s if each answer takes 1.5 s, and 75 s if each answer takes 3 s. With one mistake it takes 73 s. A real person will be slower at first.

**Speed.** This computer has no graphics chip, so I measured the script, not the picture.

| | This computer | Processor 4 times slower |
|---|---|---|
| Page is ready | 0.8 s | 5.8 s (with a 9 Mbit/s network) |
| Script time per frame in a lesson: middle, slowest 5% | 1.2 ms, 7 ms | 4.9 ms, 17 ms |
| Longest frame | 26 ms | 149 ms |

The page loads 2.7 MB. The lesson draws about 91,000 triangles.

## What the checks found

These were real faults, mostly mine. All are fixed.

| Fault | How it showed | What it would have done |
|---|---|---|
| Height limits were read as road closures | 264 pieces of main road had no traffic | Wrong routes. My first study results were wrong too. I threw them away |
| The map source does not mark roundabouts | About 100 circles could be crossed in both directions | "Turn right" against the traffic. Now they are found by their shape |
| Some turn bans were used too widely, and 188 long ones not at all | Legal checks on random routes | Detours that nobody needs, and turns that are not allowed |
| 12 of 791 learned turns were not recognised later | The knowledge model stopped growing | The app would teach you the same turn again |
| The next-day check could plan a new route | Reading the code for the test kit | You would be tested on a road that you never learned |
| The 24-hour test kit did not start in WebKit | First run in WebKit | You could not run the experiment on your Mac in Safari |
| The rule of the experiment was almost blind | 20,000 tests on invented people ([rule.mjs](../scripts/rule.mjs)) | With a clear true gain, it said "change it, or stop" in 88% of the tests. You would have dropped a thing that works. Changed before anybody took part |
| On the private page, the test kept 1 answer of 9 | A stand-in for the store of that page, which sends every write back late | A lost day two, and nobody would have seen it |
| A finger could move the end of the trip on the plain map | Reading the code | The map group would learn from a wrong map |
| In the test, the warning "not saved yet" pushed the page down | One flow passed in one WebKit run and failed in the next. Then I measured what a finger hits | A tap on an answer hits nothing, just when the network is bad |
| In the test, the start button came only after a second answer, and below the edge of the screen. Nothing said so | The first real try by the person who runs the test. The page had one answer and no start | The two minutes never start, and the person thinks that the test is done. My checks missed it, because they knew where to tap. Now each tap opens the next step, and a flow on a small phone fails if the next button is out of view |
| In the step "Write it", the page lay on top of its own instruction ("Tap the moves in order") | Looking at each step of the lesson again, after the first real try had stopped | A person sees numbers and words and must guess what to do. Now the check of every lesson fails if something covers an instruction |
| With nine moves on a low screen, the first three or four lines were above the screen, two answers were cut at the edge, and the dots at the top ran under the sound button | The same look | A long trip was hard to use on a small phone. Now the page scrolls and the dots shrink |
| If the phone took the 3D memory away and did not give it back, the street stayed white | I took it away on purpose, during and between lessons | A person looks at nothing for two minutes. Now the app makes a new canvas |
| If a browser could not open 3D at all, the start button seemed dead, but the test noted "learned" | I switched 3D off on purpose | An empty lesson in the results |
| Three of the 18 picture points were 11 to 19 m beside the road that you ride | Measuring each point against the route | Street View could open on another road |
| The yellow line had a cut on the flyover | Looking at a large picture. Then I counted: 43 of 750 points of the line were under another piece of road | The line stops just where you must see the ramp |
| Paper lines became thick and blurred in WebKit | Looking at the screens | An ugly page on your iPhone |
| No start if the browser blocks storage | A new flow | A blank page |

## What I could not check

1. **People.** Nobody has learned a route with this. The [experiment](4-experiment.md) is ready, and it is empty.
2. **The central number.** "Things to remember" follows the research on how people store routes. I have not shown that it predicts where real riders go wrong.
3. **Your iPhone.** WebKit on Linux has the same core as Safari, but not the same graphics, sound or touch. The frame rate on a phone is unknown. The five-person test notes it, so the first try on an iPhone will show it.
4. **The 18 street pictures of the experiment.** Google Maps is blocked here, so I have not seen one of them. The person who runs the test marked all 18 as good on 23 December 2026.
5. **Landmarks on the road today.** They are in the map. That does not prove that they still stand there, or that a rider can see them.
6. **Today's road.** No live traffic, no closures, no water after rain. Times use assumed speeds for each kind of road.
7. **The hills.** The ground is flat in the prototype.
8. **About 3% of the decisions** (10 of 302 that I viewed) are still bends that a rider would not call a decision.
