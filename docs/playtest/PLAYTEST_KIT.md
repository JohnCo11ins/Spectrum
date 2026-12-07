# Gate 3 playtest kit

The external playtest for the vertical slice (Sprint 5). It decides **Gate 3**: outside testers rate
the game **8/10 or better**. This page covers running the session and scoring it the same way every
time, so later playtests can be compared with this one.

## Who and how many

- **Testers:** 12 to 24 people from outside the team, under NDA (OWNER_ACTIONS.md, Sprint 5). Aim for
  a mix:
  - about half who play fast shooters regularly;
  - about a quarter who played the jetpack-and-skiing shooters of the early 2000s;
  - about a quarter casual players.
  - At least two should play on a controller and at least three on laptops with integrated graphics.
- **Sessions:** two or three sessions of 8 to 12 people. Bots fill each match to 32 players.
- **Length:** 75 minutes per session, timed below.
- **Recording:** with consent, record one or two screens and the voice channel. Unprompted reactions
  are worth more than survey answers.

## Host setup (about 20 minutes, the day before)

1. **Server.** Use the cloud VM from Gate 2, ideally in the region of most testers:

   ```bash
   docker build -f packages/server/Dockerfile -t spectrum-server .
   docker run -d --name spectrum -p 7777:7777 \
     -e BOTS=32 -e RECORD_DIR=/data/recordings -v $PWD/recordings:/data/recordings \
     spectrum-server
   curl localhost:7777/healthz     # {"ok":true}
   ```

   - `BOTS=32` keeps every match full: bots leave as people join.
   - `RECORD_DIR` keeps a replay of every life. With it, any "that should have hit" report can be
     checked afterwards with `npm run replay`.

2. **Client.** Run `npm run build`, then host `packages/client/dist` on any static host (or
   `npm run preview -w @spectrum/client` on the VM). Send testers one link:
   `https://<client-host>/?server=wss://<server-host>:7777`, behind TLS if the page is HTTPS.
3. **Check it yourself.**
   - Join with the link. The main menu appears; press **Play**.
   - You should land in a match on Frostline with bots.
   - Press **F6**: the ping should be about your real round trip, with corrections near 0.
4. **Prepare the survey.** Copy the questions below into a form tool, one form per tester. Keep the
   question numbers: the transport decision (ADR-0001) refers to question 6.
5. **Voice.** Open a voice channel. Give testers the Discord invite (OWNER_ACTIONS.md).

## Session script (75 minutes)

| Time | What | Host notes |
| --- | --- | --- |
| 0:00 | Welcome, NDA reminder, the link | Don't explain the game. Say only: "It's a fast team shooter with jetpacks and skiing. Capture the other team's flag." First impressions are part of the test. |
| 0:05 | Free play: **Practice offline** from the main menu | Everyone finds the controls alone. Note who opens **Controls** and who doesn't, and where people get stuck. |
| 0:15 | Match 1 (20 minutes) | Bots fill the teams. Don't coach. Note the first capture, the first generator kill, and anyone who stops moving. |
| 0:35 | Two-minute break; one question out loud | "What's one thing that confused you?" Write the answers down word for word. |
| 0:37 | Short hints, once only | Skiing is held Space on slopes. B opens the loadout at a station. The compass shows flags. The generator powers your turrets. |
| 0:40 | Match 2 (20 minutes) | Ask two testers to try a controller if they have one. Ask one laptop tester to switch quality to Low in Settings if it's slow. |
| 1:00 | Survey (10 minutes) | Testers fill it in alone, before any group discussion. |
| 1:10 | Open discussion (5 minutes) | "What would make you come back tomorrow?" |

**If something breaks:** note the time and what the tester saw. Ask them to press **F6** and read
out the numbers. Carry on. A crash during a session doesn't void the session; record it in the
results.

## Survey

Use a 1 to 10 scale (10 is best) unless the question says otherwise.

1. **Overall, how fun was it?** (1 to 10) ← **Gate 3 score**
2. How good does moving feel: skiing, jetting, speed? (1 to 10)
3. How good does shooting feel: aiming, hitting, the weapons? (1 to 10)
4. How good does it look? (1 to 10)
5. How good does it sound? (1 to 10)
6. **Did you ever get pulled back or teleported, or did a hit that looked like a hit not count?**
   (Never / Once or twice / Often) Then: "Were you on Wi-Fi or a cable?" ← **transport trigger,
   ADR-0001**
7. Did you always know where to go and what your team needed? (1 to 10)
8. Was anything in the menus, HUD or loadout confusing? (free text)
9. Did the game ever stutter or run slowly? (Never / Sometimes / Often) Then: your computer, its
   graphics card if you know it, and the quality setting.
10. Would you play this again next week? (Definitely / Probably / Not sure / Probably not /
    Definitely not)
11. How many hours a week do you play shooters? (0 / 1–5 / 6–15 / 16+)
12. What was the best moment? What was the worst? (free text)

## Scoring Gate 3

- **Gate 3 score** = the mean of question 1 over all testers who finished at least one match.
  - Report the median and the count too.
  - **Pass at 8.0 or higher.**
  - With fewer than 12 testers the result is provisional: say so in S05.md.
- **Per group:** report question 1 separately for regular shooter players and casual players.
  - A pass carried by one group only goes in the gate notes; it is still a pass.
- **Diagnostic scores** (questions 2 to 5 and 7): any mean below 7 becomes a Sprint 6 ticket with
  the free-text quotes attached.
- **Question 6 (network):** the transport trigger fires if more than a quarter of testers answer
  "Often", or if the Wi-Fi testers answer "Often" much more than the cable testers.
  - Pull the recordings for the times they name and replay them before deciding.
- **Question 9 (performance):** any "Often" on hardware at or above the recommended spec (TDD 7)
  is a performance bug. On minimum-spec hardware at Low, it's a Sprint 10 optimisation ticket.
- **Question 10:** at least half "Definitely" or "Probably" is the healthy-retention signal that
  Gate 5 tracks later. Record it now as the baseline.

## Results template (paste into docs/sprints/S05.md)

```markdown
### Gate 3 playtest (<date>, <n> testers, <sessions> sessions)

| Question | Mean | Median | n |
| --- | --- | --- | --- |
| 1. Overall fun (Gate 3) | | | |
| 2. Movement | | | |
| 3. Shooting | | | |
| 4. Looks | | | |
| 5. Sound | | | |
| 7. Knowing where to go | | | |

- Q6 network: Never <n> / Once or twice <n> / Often <n> (Wi-Fi <n>, cable <n>)
- Q9 performance: Never <n> / Sometimes <n> / Often <n> (hardware of the "Often" answers)
- Q10 play again: <percent> definitely or probably
- Crashes or disconnects: <list with times>
- Top quotes, best and worst moments:
- Gate 3: **Pass / Fail** (<score>)
```
