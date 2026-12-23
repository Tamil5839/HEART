# 1. Discovery

What is hidden in the discussion, what exists already, and which five products could come from it.

**How far to trust this page.** I read all 50 comments. I read the memory studies through PubMed, some in full and some as a summary. For products, news and computer-science papers I could read search results only, because this machine blocks most websites. So check a competitor yourself before you act on it. All scores are my judgement.

## What the 50 comments say

One comment can count in more than one row.

| Pattern | Comments | In their words | What it tells us |
|---|---|---|---|
| People ride to places they know, and test the city against their memory | about 10 | "every unique detail illegible to OSM is genercized" (jcalx). "it pushed you back into traffic just about where I remember it did" (tejtm). "I did my commute" (vivford) | Nobody asked them to do this. To test your own memory of a place is fun without any game. |
| "Do my city" | 6 | "Would love to have this in my city (Denver)" (milkytron). "this for London" (a2fz) | One city has no value to a person who lives in another. |
| See it before you go | 3 | "I am not great with surprises" (Revekius). "to experience routes/trails before riding them" (milkytron). "maybe OK for out-of-towners" (billfor) | The value is less worry on the first ride. |
| **Learn the streets** | 1 | "help me memorize the streets of my city" (citymemguy) | The only comment that describes a job to do, and the tools that failed. See below. |
| Safety is local knowledge | 7 | "Boston tough if you are not a native, you may get scared" (jmclnx) | A person who does not know the road pays with attention and fear. |
| Memories of the past | about 10 | "my A&P is gone, my Gristedes is gone" (jermaustin1) | Streets hold a life story. |
| It will not last | 2 | "a month from now it will be in the graveyard" (Surdaf-nuvdo7-w). "gets used once and then discarded" (nom) | A demo dies because nothing stays with the person. |
| How was it made; controls; crashes | the rest | "the controls are just ghastly" (Tiktaalik) | Not a product. |

The comment that matters most is by citymemguy. It lists the full problem:

> the best way to memorize the streets, i find, is to navigate from one random point to another without gps. but doing this is really expensive -- street view would be great for this but its too slow. using a regular map to simulate a trip doesn't really work either.

### Three problems that everybody accepts

1. **Nobody asks who chose the route.** People discuss buildings, slopes, cars and signs. Not one person asks if the route itself is a good one to learn. One comment comes near: "everyone has a magic path calculating brick in their pocket" (cucumber3732842), and it sends traffic into small streets. Navigation apps choose routes that only a navigation app can follow. We accept that, and then we blame our memory.
2. **Nobody can see what is real.** Two locals disagree about the same city. "Most of the buildings are randomly generated" (guardiangod). "The buildings and facades aren't randomly generated" (gnarcoregrizz). The page gives no way to find out. For sightseeing this is a small fault. For learning a road it is a serious one.
3. **Nothing stays.** You ride, you close the tab, and you know as much as before.

## What exists already

Both halves of the first idea (learn a route by heart, and ride a real city in the browser) are on the market today.

| Product | What it does | What it leaves open |
|---|---|---|
| [Mapless: Route Memory Trainer](https://apps.apple.com/us/app/mapless-route-memory-trainer/id6771679126) (iPhone, new) | You type the steps of a route. It gives flashcards, a blind run and spaced repetition. | You must bring the route. It does not ask if the route is a good one to learn. |
| [Roadarium](https://www.roadarium.com/) (free, browser) | 3D driving on OpenStreetMap roads. "Rehearse the road before you drive it." Many cities. | You practise, but you are not tested later. The route is given. |
| [Drive Your City](https://driveyourcity.com/) and similar | 3D driving in real cities | A game. No learning. |
| Google Maps | Best data, live traffic. [Landmark directions in India](https://techcrunch.com/2025/11/06/google-maps-upgrades-navigation-in-india-with-gemini-safety-alerts/). Immersive Navigation is [US only for now](https://www.lowyat.net/2026/386438/google-ask-maps-immersive-navigation/). | It helps you during the trip. It has no reason to help you close the app. |
| [Waze: "Avoid difficult intersections"](https://support.google.com/waze/answer/7666303) | The nearest relative of our idea. It avoids some hard turns. | It is about safe turns. It does not count what you must remember, and it does not know what you know. |
| Knowledge of London and driving-test route apps | People pay to learn streets. One UK test-route app sells for [AU$24.99 to 66.90](https://apps.apple.com/gb/app/id1552362495). | One exam each. Fixed routes. |

I found **no product that chooses the route for your memory**. The idea is not new in science: [Duckham and Kulik](https://link.springer.com/doi/10.1007/978-3-540-39923-0_12) did it in 2003, and their simplest paths were 16% longer than the shortest ones on average. [Haque, Kulik and Klippel](https://www.doi.org/10.1007/978-3-540-75666-8_18) also counted the risk of a wrong turn, and [Patel and others](https://doi.org/10.1145/1166253.1166282) used roads that a person knows. Some patents touch this area (US 9506769, 7912637, 11526569). Read them before you sell anything.

## What the science says

According to PubMed (except the two that are marked):

- **A few minutes of practice can last a day, but not for many turns.** [Liu and Yang 2025](https://doi.org/10.3390/jintelligence13040049): three minutes of map study plus one minute of recall practice, tested 24 hours later. Practice gave 1.7 more right junctions out of 16. But on the way back it made people worse, unless the full route stayed visible in practice. My reading of their numbers: with 16 decisions, accuracy in the middle of a route was not far above chance. So fewer decisions can help more than better training.
- **A plain city with a few real landmarks is remembered better than a realistic one.** [Lokka and others 2018](https://doi.org/10.1038/s41598-018-29029-x): 68.5% recall with a plain city and realistic landmarks only, 56.0% with full realism, 49.8% with no realism. After one week the first group had also lost the least. People *liked* the realistic city more, and were too sure of themselves in it.
- **Virtual practice moves to real streets, and stays for 48 hours.** [Wallet and others 2010](https://pubmed.ncbi.nlm.nih.gov/20543287/), 90 students in Bordeaux. It worked best when they steered themselves.
- **The brain marks landmarks at decision points.** [Janzen and van Turennout 2004](https://doi.org/10.1038/nn1257).
- **For walkers, a look at the route can be as good as live guidance.** [Savino and others 2026](https://doi.org/10.1371/journal.pone.0340711): 44% of 222 people prefer the plain preview, and 76% in places they know. In a test with 195 people, errors were not significantly different. This supports "prepare, then go". It is also a warning: maybe a plain look is enough, and no trainer is needed.
- **More GPS use goes with weaker spatial memory.** [Dahmani and Bohbot 2020](https://doi.org/10.1038/s41598-020-62877-0). Only 50 drivers, and 13 in the follow-up. Do not build marketing on this.
- **Show the right way before you ask people to move.** [Kelly, Carpenter and Sjolund 2015](https://works.bepress.com/jonathan_kelly/41) (search result). A test helped only when people saw the right door before they walked.
- **Blind people learned real routes on a phone first.** [Guerreiro and others 2020](https://par.nsf.gov/biblio/10171773) (search result). 14 people.

## What is new in technology

- **World models of real streets.** Google connected [Project Genie to Street View](https://blog.google/innovation-and-ai/models-and-research/google-deepmind/project-genie-expands/) in May 2026. Research does the same for [Seoul](https://arxiv.org/html/2603.15583v1) and [Honolulu](https://arxiv.org/pdf/2604.19741). So a beautiful ride through a real city will soon cost nothing. That is a bad thing to build a company on.
- **Models that pick landmarks.** [LandmarkLens](https://makeabilitylab.cs.washington.edu/media/publications/Li_LandmarklensPredictingAndPresentingEffectiveLandmarksForMixedRealityUrbanExploration_UIST2026.pdf) (UIST 2026) asks a vision model which landmarks help at a junction. The follow-up test had eight people.
- **Open map data without a key.** [Overture Maps](https://overturemaps.org/) gives streets, turn bans, 206,000 places and 1.07 million building outlines for Bengaluru, for free.

## Five ideas

**A. By Heart: choose the route for the person, then practise only the hard points.** One slider: a little more time, fewer things to remember. You learn each decision, and you also practise the turn that costs most if you miss it. A test the next day tells you to go without the phone, or to take it.
*The case against:* the phone is free, and it knows today's traffic. If you go only once, why learn? It deserves to exist only for people who pay a real price for looking at a phone, and only if the memory lasts for a day.

**B. Wrong City: a copy of your street with planted mistakes.** People cannot stop themselves from correcting a city that they know. So make that the game: "Five things are wrong on your street. Find them." Each answer from a local gives correct landmark names, which no map company has.
*The case against:* it is fun for one visit. It earns nothing by itself. [StreetComplete](https://streetcomplete.app/) already turns map repair into a game.

**C. Recon: one link for everybody who starts in an event.** The organiser of a ride or a run pays once. Each rider sees the hard corners before the day. The [Five Boro Bike Tour](https://www.bike.nyc/?p=154) alone has about 32,000 riders.
*The case against:* you must sell to organisers, once a year each. [VeloViewer](https://blog.veloviewer.com/worldtour/) is strong with professional teams. Most amateur riders follow the rider in front.

**D. Remembered City: ride through the streets of your childhood.** About ten comments are about the past. People already use Street View to [visit homes and relatives who are gone](https://slate.com/technology/2020/01/google-street-view-deceased-loved-ones.html).
*The case against:* there is no open data for the old city. A model would have to invent it, and to invent the memories of a real person is wrong. Most people would do it once.

**E. Route Reel: 40 seconds from a one-hour ride video.** milkytron has the videos and the GPS files, and does not know how to join them. Cut each ride to its decision points only.
*The case against:* very few people film rides and record GPS. It is a feature, not a product.

## Ranking

5 is best. Equal weights.

| | Useful | Original | Feasible alone | Used again | Spreads | Earns | **Total** |
|---|---|---|---|---|---|---|---|
| **A. By Heart** | 4 | 4 | 5 | 3 | 3 | 3 | **22** |
| B. Wrong City | 2 | 5 | 4 | 2 | 5 | 1 | **19** |
| C. Recon | 3 | 2 | 4 | 2 | 4 | 4 | **19** |
| D. Remembered City | 3 | 4 | 1 | 2 | 4 | 2 | **16** |
| E. Route Reel | 3 | 3 | 4 | 2 | 2 | 1 | **15** |

B and C have the same total. Take B if you want attention first, and C if you want money first.

A wins, but not in its first form. "Learn a given route by heart" exists already, so it would lose the points for originality. One change brings them back: *change the route, not the person.*

A can also hold the best parts of two others. E is inside the prototype (your own ride video, cut to the decisions). The seed of B is there too (tap a landmark to correct its name).

## Does any of them deserve to exist?

As a business today: **not proven for any of the five.** As an experiment that costs nothing and can fail in a week: **yes for A**, for one reason. It has a clear test. If five people do not remember the route the next day, or remember it just as well from a plain map, you will know. See [the experiment](4-experiment.md).
