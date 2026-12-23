# Start AHM3NIX OSINT

## Every time

**1. Start the app.** Open a terminal and paste:

```bash
cd ahm3nix-osint
./start.sh
```

The first start after a change builds the app (about a minute). Then the
browser opens AHM3NIX OSINT. Leave the terminal open. (Intro screen? Press **Esc**.)

**2. Ask AI.** Open the **Claude desktop app**, start a **new chat**, and ask:

- _"Show me Pakistan in AHM3NIX OSINT with earthquakes on."_
- _"Which planes are flying over Karachi right now?"_
- _"Any fires or cyclones near Pakistan today?"_

The live globe appears inside the chat.

AI can answer about earthquakes, flights, ships, fires, satellites, weather,
Country media (news and influencers) and more. TV plays only in the app.

**3. Stop.** In the terminal press **Ctrl + C**.

## In the app

- **TV, news and influencers of a country:** Data layers → turn on
  **Country media** → move the map over a country → on the right click
  **Country media**.
- **World maps** (earthquakes, rain, floods, night lights, heat, people):
  Data layers → **Browse data library**.

## Add provider keys

The normal start is the light one and has no **Power up** button. To add keys,
start once with `./start.sh --dev`, save them, stop, and start normally.

## If something does not work

- **Claude does not know AHM3NIX OSINT:** fully quit the Claude desktop app and
  open it again. The app must be running (step 1) first.
- **Globe does not show in the chat:** in the terminal, in the project
  folder, run `.runtime/node/bin/npm run build:panel` once.

## Good to know

- Follower counts can be years old; X counts stop in 2023.
- A TV channel says "offline" when it is not live right now.
- Everything runs on your computer only.
