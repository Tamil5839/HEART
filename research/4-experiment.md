# 4. The 24-hour experiment

**Question:** do people remember a route better after 24 hours if they prepare with By Heart, and not with a plain map?

**State: ready, not done. There are no results.** The 18 street pictures are checked. The next step is person P0. The test is a screen of the app. Put `#test` at the end of the address, or press "Open the five-person test" on the page "What is real?". It tells you what to do, what to say, and it stops the clock. It keeps codes, not names.

## In short

- Five people. Each learns **two** real trips, one with By Heart and one with a plain map. So each person is compared with themselves.
- Two minutes for each trip, in both ways. The app stops by itself.
- 20 to 28 hours later: nine street pictures for each trip. "You ride this way. What do you do here?"
- One rule decides. It was fixed before the first person.

**Your time:** 12 minutes for each person on day one, and 10 minutes on day two. That is less than two hours for five people.

## Where to open it

Use the same place on both days. The answers stay there.

| Where | Where the answers stay | Use it for |
|---|---|---|
| The private page on claude.ai, with `#test` at the end | With the page. The iPhone and the Mac see the same answers. Only the owner of the page can read them, also if the page is shared | **The real test** |
| `dist/by-heart.html#test` on the Mac | In that browser | If the private page does not work |
| `npm run dev`, then `/#test` | In the browser, for that exact address. On Wi-Fi the address of the Mac can change overnight, and then day one seems to be lost | A quick look |

`npm run build` makes the file for the private page: `dist/private/index.html`.

## The two trips

They are matched by computer: five things to remember, 20.5 and 20.6 minutes, 6.7 and 6.4 km, no shared road.

| | Trip | In one line |
|---|---|---|
| A | MN Krishna Rao Park to Sullivan Police Grounds | Circle: right. Go straight on. Right. Right. Right. |
| B | Shivajinagar to Sony Centre Signal | Left. Second right. Left. Ramp right. Right. |

| Person | First | Second |
|---|---|---|
| P1 | A with By Heart | B with the map |
| P2 | B with the map | A with By Heart |
| P3 | B with By Heart | A with the map |
| P4 | A with the map | B with By Heart |
| P5 | A with By Heart | B with the map |

P6 to P10 are only needed if the result is not clear. Over ten people, By Heart is five times on each trip and five times first.

**Both ways use the same simple route.** This is on purpose, and it works against my own idea. The map group also gets the easy route. So the test measures only the lesson, and it can show that the 3D lesson is a waste of time.

**The plain map is a good map.** It shows the route, the numbered turns with distances, the road names and the landmarks. You can move it and zoom in. A win against a bad map would prove nothing.

## Before the first person

1. **Check the 18 pictures, alone.** Done on 23 December 2026: all 18 are marked good. Google Maps is blocked on my machine, so I have not seen them myself. The app does not start day two before each picture has a mark.
2. **Be person P0.** Do all of it on yourself, both days at once. That takes about 15 minutes. P0 does not count, because you have seen the answers, so you do not have to wait for a night. You do it to find the weak points of the plan. The page leads you from one step to the next, and it asks you what was unclear. Look at two things: is the ride smooth on your iPhone, and does the lesson come to its end before the time is up? If not, stop here and repair that first.
3. **Find five people.** They must not know the two trips. Best are people who do not ride in Basavanagudi, Richmond Town, Shivajinagar or Indiranagar every week. The app gives you the question. If somebody knows a trip well, take another person. A message that you can send:

   > Hey! I'm trying out two ways to learn a route before you ride it. Takes about 12 minutes on my phone, plus a 10 minute call the next day. Do you have time this week?

4. **On the iPhone:** switch on Do Not Disturb. Switch off Low Power Mode and set Auto-Lock to 5 minutes (Settings, Display & Brightness). The private page is not allowed to keep the screen on, and a dark screen spoils the two minutes.
5. **Leave the private page as it is** from the first person to the last. An update can load an open page again in the middle of the two minutes. And all people must see the same lesson.

## Day one, 12 minutes

| Minute | You do | You say |
|---|---|---|
| 0 | Open the person. There are two questions, one after the other | "I am testing two ways to prepare for a trip. I am not testing you. You can stop at any time." Then the two questions on the screen |
| 2 | Start the two minutes and hand over the phone. Do not help | The sentence on the screen |
| 4 | Take the phone back. Five minutes of break | Anything, but not about roads |
| 9 | The second trip, in the same way | The sentence on the screen |
| 11 | | "Thank you. Can I call you tomorrow for ten minutes? I have a few more questions." |

Do not say that you will ask about the trips. If they want to know, say: "I'll tell you tomorrow."

If something goes wrong in the two minutes, press *Clear* and take another person for that code. If the 3D street cannot open, the app says so and does not start the clock. Then nothing is lost.

## Day two, 10 minutes, 20 to 28 hours later

1. Sit side by side, or make a call. In a call, press *Copy the link* and send it. They open the picture on their own screen. If Google shows a small map with the picture, hide it first: with a map, a person can find the way without any memory.
2. The trip that came first on day one also comes first now. The page goes on with the second trip by itself.
3. The app asks for their confidence, and then for nine places in riding order. Five are decisions of the trip. Four are places where the right answer is "straight". Without those four, a person who always says "turn" would look good.
4. Read the questions word for word. Do not say if an answer is right. A wrong tap can be undone with *Back*.
5. At the end, tell them that this was a test of two ways to prepare, and thank them.

The app hides all results until five people are done, so that you do not change something on the way. Then it shows the decision, and you can save all answers as a file.

## The rule

**Is the lesson better than a map?** Count the right answers. Compare each person only with themselves.

| After five people | |
|---|---|
| At least 4 of 5 people have more right answers with By Heart, **and** By Heart is at least 5 answers ahead in all | Better |
| By Heart is 1 answer ahead, or fewer | Not better |
| Between these two | Not clear. Test five more people. With ten, the bar is 7 people and 10 answers. There is no third round |

**Is it good enough to leave the phone in the bag?** At least 4 of 5 people have every answer right. One wrong turn is enough to get lost.

| Better? | Good enough? | Decision |
|---|---|---|
| Yes | Yes | Keep the lesson. Try it on the road |
| Yes | No | Improve the turns that people missed. Test again with new people |
| No | Yes, and also with the map | The simple route does the work. Keep the slider and the one line. Drop the 3D lesson |
| No | No | The lesson did not help enough. Change it, or stop |

**I changed this rule on 23 December 2026, before anybody took part.** The first version counted only the people with nine right answers out of nine. I tried it on invented people in a computer model. It was almost blind: with a clear true gain, it said "change it, or stop" in 88% of the tests. The new rule uses every answer. It must not change again after the first person.

## What else I will look at

Only the rule decides. But the test collects more than the rule uses. I fixed before the first answer what I will do with it, so that nobody can look for a nice story later:

1. **Where people went wrong.** The places that people missed with By Heart come first when the lesson is improved.
2. **Turns, and places without a turn.** Does somebody turn where the right answer is "straight"?
3. **Sure, but wrong.** This is the dangerous case. A person who says 7 to 10 and has a wrong answer would leave the phone in the bag and get lost.
4. **Mistakes in the lesson.** Were these turns right the next day?
5. **How well the test was done.** The hours between, who knew a trip, who started twice, who did not reach the end of the lesson, and if the 3D street was smooth.
6. **What people saw in their head.**

With five people, these are hints and not proof. They cannot change the decision. One command makes the report from the file that the test saves. Like the app, it hides all results until five people are done:

```bash
node scripts/results.mjs by-heart-24h.csv
```

## What this test can see, and what it cannot

I invented a truth, ran the test 20,000 times on invented people, and counted what the rule said (`node scripts/rule.mjs`). **This shows how good the rule is. It says nothing about By Heart.**

| If this is the truth: right turns after 24 hours, By Heart against the map | The rule says "better" | Five more people needed |
|---|---|---|
| No difference (60, 75 or 90%) | in 1 to 5% of the tests | in 23 to 29% |
| 80 against 70% | in 20% | in 50% |
| 85 against 65% | in 63% | in 48% |
| 92 against 60% | in 92% | in 23% |
| 97 against 50% | in 100% | in 5% |

If people differ more, if some pictures are harder, or if trip B is harder than trip A, a false "better" stays at 7% or less ([all numbers](results/rule.json)).

- **It finds a big effect and misses a small one.** For a new habit, only a big effect is interesting.
- **"Good enough" is a high bar.** Even with 92% of the turns right, only 33% of the tests say "keep". The most likely good news is: "better, but not good enough yet".
- **It is a test with pictures, not with a scooter.** Right answers mean that the memory is there. They do not prove a safe ride.
- **You built it and you run it.** People want to be kind to you. That is why the test counts right turns and not opinions.
- Two trips and one city are not proof for others.

## If it passes

1. **The full comparison.** By Heart against what people do today: the fastest route in their own map app, prepared in their own way.
2. **The real road.** Ten trips by people who want to go there anyway, with the phone in the bag as a backup. The app asks after each trip: "Did you ride it?" and "Which turn did you miss?" Then compare the missed turns with the ones that the engine calls expensive.
3. **The only question that matters for a business:** do they plan a second trip without being asked?
