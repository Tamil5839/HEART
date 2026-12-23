# 2. Reinvention

The strongest idea, taken apart and built again.

## The turn in the thinking

The first idea was: *a navigation app that makes itself unnecessary. Teach a person a 30-minute route in 90 seconds.*

I tested it on a real trip, Sony Centre Signal in Indiranagar to National College metro in Basavanagudi. The fastest route has nine things to remember:

> Left. Left. Right. Flyover: stay below. Left. Keep right. Keep left. Right, right again. Left.

No trainer makes that pleasant. But this is not the only good route. Another one takes about one minute more:

> **Second ramp left. Flyover: up. Circle: right. Left.**

You can say it in one breath. You can say it on the telephone to a friend. So the best first step is not better training. It is a better question for the router:

*What is the fastest route for a person who does not hold a phone?*

By Heart computes it as `time + price × things to remember`. A "thing to remember" is a junction where the right way is not the obvious way. People go straight on by default, so they need to store only the exceptions. The slider sets the price.

## What fundamental human problem are we solving?

**You depend on a device for a thing that you do every day, and you learn nothing from it.** After a hundred guided trips the next one needs guidance too. The rider pays with attention on the road, with worry when the phone dies, and with a city that never becomes their own.

The usual explanation is "people have bad memory". I think that is wrong. People get routes that nobody could remember.

## What would make someone return voluntarily?

1. **Each trip makes the next one cheaper.** A turn that you know costs nothing, so the router prefers it. In a model with perfect memory, the first trip from a home needs 7 new things. After ten trips a new trip needs about 3 ([numbers](3-checks.md#does-knowledge-add-up)).
2. **An honest answer before you leave.** The check after a night has no help in it. It ends with "Go without the phone" or "Take the phone today". That is useful at the door, at the moment of the trip.
3. **A map that fills with your own ink.** "4 of 164 neighbourhoods are at most one new turn away." Learn four turns, and it is 13.
4. **A small game with a real score.** "Get lost on purpose" puts you at a random junction. The score is the minutes that you would lose.

Points 1 and 2 are the reasons to return. Points 3 and 4 are pleasant, but they do not carry a product.

## What could make this ten times more useful or enjoyable?

- **Practise the mistake, not only the route.** By Heart computes what each missed turn costs. At Domlur Flyover it is 8 minutes and 4 new turns. At The Pride Hotel it is half a minute. So you ride the expensive mistake once, and you learn its alarm: "You pass over Old Airport Road." Orienteers have done this for decades. I found no navigation product that does it.
- **The trap question.** At Domlur the first ramp on the left is the wrong one, and it comes 100 m earlier. The lesson stops there and asks. The right answer is to do nothing.
- **Key turns.** One turn at Domlur Flyover is on the way to 67 of the 164 neighbourhoods from Indiranagar. If you learn one thing about this city, learn that one.
- **A route that travels by voice.** A route of four things does not need a link. It fits in a message, on an invitation, or in a call. This is also the cheapest way for the product to spread.
- **Truth on the page.** Solid lines come from the map. Dots are a guess. Only 2.3% of the buildings have a mapped height, so the other walls fade out in dots. That is honest, and by [the best study I found](https://doi.org/10.1038/s41598-018-29029-x) (PubMed) a plain city with a few real landmarks is also remembered better than a realistic one.

## What have existing products misunderstood?

| They assume | What I think is true |
|---|---|
| The fastest route is the best route | A saved minute that needs five more instructions is not a saved minute without a phone |
| The route is given, and the person must adapt | The route is the easiest part to change |
| Every junction needs practice | Most need none. On the demo trip, 9.3 of 11 km need nothing at all |
| More realism, more learning | More realism, more *confidence*. That is not the same |
| Being right after practice means that you know it | Almost everybody is right one minute later. Only a test after a night counts |
| Practise the right way | Also practise the wrong way, once, where it is expensive |

## Could recent AI make something possible that was not practical before?

Yes, in three places. None is in the prototype, because each needs a paid service or data that I could not check.

1. **Landmarks that are still there.** This is the weakest point of the data. Two of the best-known junction names in Bengaluru come from shops that closed ([Sony Signal, Sony World](https://homegrown.co.in/homegrown-explore/how-were-these-iconic-bengaluru-streets-areas-named)). A vision model can read one frame of *your own* ride video at each decision, and say what a rider can see there today. The prototype already cuts your video to those moments, so this is the next step.
2. **"Come to the Sony signal, then the second left after the petrol bunk."** In India people give directions by voice and by landmark. A language model can turn such a message into places, and the map can check if the route exists. Nobody has to type an address.
3. **A solo builder can make this at all.** One person can now join map processing, routing, 3D and testing in days.

One place where I would *not* use it: a world model for the street view. It looks wonderful and it invents details. In a tool for learning a road, an invented petrol bunk is a wrong turn.

## Could this become a profitable business for one person?

**Perhaps a small one. Nothing is proven yet.**

- *Cost:* close to zero. No server, no key, no account. The map is a file of 1.8 MB.
- *Google will not copy the goal.* It earns when the map is open. But it can copy the slider in a month. So the slider is not a protection. The protection could be: corrected landmark names, proof that people remember, and each person's own map of known turns.
- *Who pays?* I would not start with commuters. They expect maps for free. I would test people who already pay to learn streets: driving-test candidates in the UK, Knowledge of London students, and organisers of rides and runs. Bengaluru is the free laboratory, not the first market.
- *Before you charge money:* read the patents that are listed in [discovery](1-discovery.md), and get legal advice on safety claims.

## What evidence would invalidate the idea?

Decide these before you see any data.

| If this happens | Then |
|---|---|
| By Heart people do not pass after 24 hours ([rule](4-experiment.md)) | Change the lesson, or stop |
| Plain-map people pass just as often | Drop the 3D lesson. Keep the slider and the one-line route |
| People who pass still keep the navigation on, "for the traffic" | The product solves a problem that riders do not have. Stop |
| People refuse one to three extra minutes | The slider has no value. Stop |
| "Things to remember" does not predict where people go wrong | The core number is wrong. Fix it before anything else |
| In 20 real trips, closed roads break more than two routes | A learned route is not safe in this city without a live check in the morning |

## Other unusual directions from the same engine

- **Where should the sign go?** The engine knows what every missed turn costs. For an event, a hospital or a city, that is a map of where one sign saves the most lost minutes.
- **A diversion that people can follow.** When a road closes, choose the detour with the fewest things to remember, not the shortest one.
- **A route for a person who cannot look at a screen.** Blind users learned routes on a phone before a trip in [one small study](https://par.nsf.gov/biblio/10171773). A route with four decisions helps them more than anyone.
- **A first phone-free ride for a child.** Parents choose the route with the smallest cost of a mistake, not the fastest one. The engine already has both numbers.
