# Lucky Dice — Midnight Edition 🎲🌹

A premium, **18+ couples dice game** that runs entirely in the browser. Predict a number, roll a realistic 3D die, and the winner chooses a challenge for their partner — from sweet and playful to dark and seductive.

- **Fully offline.** No backend, no accounts, no external APIs, no analytics.
- **Private by design.** Game progress, preferences and your custom cards live only in this browser's `localStorage`. Nothing is ever transmitted.
- **Vanilla stack.** HTML5, CSS3, JavaScript. No build step needed to play.

## Run it

| Option | How |
| --- | --- |
| **Single file (easiest)** | Open `lucky-dice-standalone.html` in any modern browser. CSS, JS and all challenge data are inlined. Works from `file://`, USB stick, airdrop, anywhere. |
| **Multi-file** | Open `index.html` directly, or serve the folder (`python3 -m http.server`). Over http(s) it loads `challenges.json` and registers a service worker so the game works offline and can be installed to the home screen. From `file://` it falls back to `challenges.js`, a generated mirror of the JSON. |

## Files

| File | Purpose |
| --- | --- |
| `index.html` | App shell: home, onboarding, setup and game screens. |
| `style.css` | Dark-romance design system: glassmorphism, animated glowing borders, 3D dice, responsive layout. |
| `script.js` | All game logic, split into clear sections: RNG, storage, deck engine, audio, haptics, particles, dice, timer, modals, state, rendering, actions. |
| `challenges.json` | The challenge database (source of truth). |
| `challenges.js` | Generated mirror of the JSON so the game also works from `file://`. |
| `lucky-dice-standalone.html` | Generated single-file build. |
| `sw.js`, `manifest.webmanifest`, `icon.svg` | Offline cache and installable-app metadata. |
| `tools/build.js` | Regenerates `challenges.js` and the standalone file. |
| `tools/test.js` | End-to-end test suite (Playwright). |

After editing `challenges.json`, `style.css` or `script.js`, run `node tools/build.js`.

## How to play

1. **Onboarding (first launch).** Both players confirm they are adults and agree to the ground rules. Skip/Stop are always available, and either player can switch whole topics off before the game starts.
2. **Setup.** Enter two different names, pick a mode, a maximum intensity and an optional challenge timer (10 / 30 / 60 s).
3. **Predict.** Each player secretly picks a *different* number from 1 to 6 and locks it in.
4. **Roll.** An unbiased die decides. If nobody called it, roll again with the same picks.
5. **Choose.** The winner picks the challenge for their partner: a category, a random card, their own words, or a card from their private Midnight Deck.
6. **Complete or skip.** Completed and skipped challenges are logged. Then the next round begins.

### Always in control

- **Skip** is on screen in every phase. It moves on with **no penalty**.
- **Stop** freezes the game instantly with no confirmation and no score changes. From there: continue, see the summary, save and leave, or end the game.
- **Pause** stops the timer and dims the table. **Restart** and **Clear data** always ask first so a round can never be reset by accident.
- Intensity can be changed at any moment from the chip in the top bar.

## Intensity levels

| Level | Name |
| --- | --- |
| 1 | Cute Love |
| 2 | Flirty |
| 3 | Hot Romance |
| 4 | Dark Romance |
| 5 | Midnight *(requires Midnight Mode, 18+)* |

Only cards at or below the chosen level are ever drawn.

## Game modes

| Mode | What happens |
| --- | --- |
| **Classic Dice** | Win the roll, choose category / random / own card / deck filter (Auto, Him, Her, Both). |
| **Truth or Dare** | The winner picks Truth or Dare for their partner. |
| **Romantic Roulette** | A wheel of categories spins and decides. |
| **Mystery Cards** | Three face-down cards, pick one. |
| **Midnight Challenge** | 18+ only. Adult decks, and the minimum level escalates every four rounds. |
| **Couple Quiz** | The winner guesses something about their partner, and the partner judges. |
| **Custom Challenge** | Only your own private cards, written on the spot or drawn from your deck. |
| **Endless Mode** | Cards are drawn automatically and picks carry over, so you can keep rolling. |

## Power cards

Winning a roll sometimes reveals a power card (about 1 in 4). The winner can use it or decline.

| Card | Effect |
| --- | --- |
| 🌈 Wild | Choose any category, then pick one of three cards. |
| 🔄 Reverse | Turns are exchanged: the winner performs the challenge they pick. |
| 🎯 Double Dice | Next round the holder predicts two numbers. |
| 🎭 Mystery | A surprise challenge is revealed. |
| 🤝 Partner's Choice | The other player chooses, and the winner performs it. |
| 💎 Jackpot | A special romantic challenge worth double points. |
| ❄️ Freeze | Pauses the game for a breather. |
| ⏭️ Skip | Skip the round without penalty. |
| ✍️ Custom | Write a private challenge on the spot. |

## Challenge database

`challenges.json` holds **221 unique cards** across 19 categories, plus 12 Jackpot cards and 30 quiz questions.

**Core decks (120 cards):** Fun & Madness 15 · Cute Love 15 · Hot Romance 15 · Dark Romance 15 · Kissing & Affection 15 · Playful Teasing 15 · Clothing Layers 10 · Romantic Truths 10 · Intimacy & Wellness 10.

**Advanced Midnight, 18+ (101 cards):** Playful Undressing · Bold Commands · Passionate Kissing · Seductive Atmosphere · Intimate Communication · Protection & Preparedness (condoms, expiry dates, contraception) · Romantic Aftercare, plus three bold decks:

- 💦 **Turn Them On** (18 cards): direct, heated prompts. *For him:* make her feel sexy and wanted, pull her against you, make her ask for more. *For her:* make him crave you, make him hard, drive him wild.
- 🗣️ **Dirty Talk** (12 cards): say it out loud, from whispered compliments to full fantasies.
- 🔥 **Heat Sequences** (15 cards): multi-step cards that **escalate mid-game**. Each step is revealed one at a time with a *Next step ➜* button, for example *Make Her Melt* (pull her toward you → kiss her neck → tell her what you want → "more?") or *Make Him Hard*. In Midnight Challenge mode roughly 45% of draws are sequences.

Every card is assigned to **him**, **her** or **both**, giving three separate decks. Cards are bold and suggestive but never graphic, and carry no repeated consent boilerplate: boundaries are set once during onboarding, and Skip/Stop are always on screen.

Card shape:

```json
{ "id": "kiss-04", "cat": "kiss", "lvl": 2, "for": "both", "type": "dare", "text": "…", "timer": 20 }
```

`type` is `dare` or `truth` (used by Truth or Dare). `timer` is optional (seconds). Sequence cards add a `title` and a `steps` array of strings. To add cards, append to `cards` and run `node tools/build.js`.

**No duplicates:** every drawn card is remembered for the session. A pool only reshuffles once every card in it has been played.

## Custom Midnight Deck

Open it from the home screen or the in-game menu. Write, edit, delete, activate/deactivate and shuffle unlimited private cards. Each card has:

- **Title** and detailed **instructions**
- **Assigned player** (him, her or both)
- **Intensity level** (1–5)
- Optional **countdown timer**
- **Random selection probability** (×1 to ×10 relative to a built-in card)
- **Step-by-step** option: tick it and every line of your instructions becomes its own step, just like the built-in Heat Sequences

Active custom cards join the same dice-winning draw as built-in cards, and can also be drawn from directly. In **Settings → Privacy** you can switch off persistence (cards then exist only in memory until you close the app), hide private card text in the history, and **Clear all private data** to erase everything.

## Scoring

1 point per roll win, 1 per completed challenge (both players for shared cards), +1 Jackpot bonus. Skipping and stopping never cost points. The session summary shows rounds, wins, completed and skipped challenges, rolls, power cards, favourite deck and boldest completed level.

## Quality notes

- **Dice fairness:** `crypto.getRandomValues` with rejection sampling, so there is no modulo bias. The test suite rolls 120,000 times and checks χ².
- **Guards:** invalid predictions (missing, duplicated or taken numbers) are blocked, only one roll can run at once, each round scores exactly once, and challenge completion is idempotent.
- **State:** the game autosaves after every action and resumes via *Continue Game*.
- **Mobile-first:** `100dvh` layouts, safe-area insets, fixed bottom control dock, and gameplay screens that fit without scrolling on ~360×640 phones. Respects `prefers-reduced-motion`.
- **Audio** is synthesised with WebAudio (no files). Music and effects are optional, with a volume slider. Vibration uses the Vibration API where supported. Fullscreen is offered where the browser supports it.

## Tests

```bash
npm i -D playwright        # once, with a Chromium available
node tools/test.js         # SHOTS=/some/dir to also save screenshots
```

The suite covers data integrity, dice fairness, onboarding validation, a full classic round, no-match rerolls, double-roll protection, timer pause/resume, skip, stop, save/resume, duplicate prevention, intensity and topic filters, the custom deck (create/edit/delete/shuffle/weights), all 8 modes, all 9 power cards, step-by-step sequences and the privacy wipe.
