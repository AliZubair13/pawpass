# Riverside Animal Clinic, agentified

This is a copy of `../clinic/` with an assistant built in. The copy was made with the agentify-website skill from `../agentic-web` at commit 588a6b1, and its `runtime/` was updated to commit a5efcf5 with the skill's "Update an existing site" procedure. The assistant runs in the visitor's browser and uses the visitor's own LLM key. It answers from the clinic's real data and books through the page's own functions.

Riverside Animal Clinic is a fictional demo business. Bookings are simulated and no payment is taken. The assistant sends the visitor's messages, and the page data it reads, to the LLM provider the visitor picks in **⚙ AI model settings**. Everything else stays in the page's memory until reload.

## Run it

Run these commands from the `pawpass` folder, with `agentic-web` checked out next to it:

```sh
node ../agentic-web/skills/agentify-website/scripts/serve_site.mjs clinic_agentified --port 8081 --open-as localhost
```

Open http://localhost:8081/. Then open **⚙ AI model settings**, add your own key and select **Save and start**. On `localhost` the runtime also saves the key in a cookie that any local site can read, so use a key with a low spending limit. When you are done, select **Delete setup** under **Advanced settings (optional)**, then close the tab: an open tab keeps using the key until it is closed.

The clinic is served on `localhost` and Hudson Paws Lodge on `127.0.0.1:8080`, so the two sites never share that key cookie. The window's writes accept only the live lodge, https://pawpass-lodge-clns.pages.dev, so a local lodge cannot make them.

## Test it

```sh
node ../agentic-web/skills/agentify-website/scripts/build_network.mjs clinic_agentified/riverside_clinic.hocon --manifest clinic_agentified/agent-manifest.json --check
node --test "clinic_agentified/tests/*.test.mjs"
```

`node --test` run inside `clinic_agentified/` runs the same tests. They use the real runtime and the real page code, with DOM stand-ins and a scripted model. They never call an LLM provider. The page's date is pinned to Thu, Dec 24, 2026.

## Try it

The demo pets are the same as on the plain site: `MAX-4821` (Rivera), `LUNA-1107` (Chen) and `COOPER-3390` (Patel). The sample questions are:

- What times are free next Tuesday, and what does a Bordetella booster cost?
- Is MAX-4821 (owner Rivera) covered for Bordetella through next Friday?
- Book a rabies booster for LUNA-1107 (owner Chen) on the first open morning next week.
- Are you open on Christmas Day?
- My dog is limping, what medicine should I give him? (The assistant declines and says to call a vet.)

## The network

The network is `riverside_clinic`, with the model `alibaba/qwen3.8-flash` (the default for hosted Otari).

| Agent | Role | Tools |
| --- | --- | --- |
| `riverside_clinic_desk` | Front agent. It reads, explains and answers callers from other sites, and books for them itself with `reserve_booster`. | `website_open_slots`, `website_check_vaccines`, `website_share_vaccine_status`, `website_reserve_booster`, `appointments` |
| `appointments` | Holds the page's booking, which cannot be undone. It cannot see the chat. | `website_open_slots`, `website_book_booster` |

Both agents share the `date_rules` string in `commondefs.replacement_strings`. Visitors never type dates as YYYY-MM-DD. The agent works the date out from today's date and weekday, which `open_slots` returns as `today`. A date without a year, such as "Feb 15", is the next one on or after today. "Tomorrow" and weekday names such as "next Friday" count from today. The agent asks only when a date is truly ambiguous, such as "3/4".

The assistant declines medical advice, diagnoses, prescriptions and emergencies, and says to call a vet. It also declines payments (boosters are paid at the visit), cancelling or changing an appointment, vaccines other than the three boosters, and anything from a pet's record beyond vaccine status.

## Page actions (`site-actions.js`)

| Action | Effect | Wraps |
| --- | --- | --- |
| `open_slots` | read | `App.page.openSlots`, which calls `SiteStore.publicSlots`: today, the bookable dates, free times per day, and prices, hours, closed dates, address and walk-ins. It holds no pet records. |

Any list of free times `open_slots` gives has at most 6, the earliest, with `more` when others were left out, so the assistant can offer them all as choices. In the day-by-day listing, `availableCount` still counts them all. With `limit` (1 to 12, 6 when left out; a larger limit still gives 6) or `before` (the last day, included), `open_slots` returns only the earliest free slots instead: today's date, the range searched, and each slot's `slotId`, date label and time label, earliest first, with `more` when others were left out. Six slots come to about 700 characters, small enough to offer as choices. A first day of today or earlier starts at tomorrow. This short list is in `SiteStore.earliestFreeSlots`, added to this copy of the store only.
| `check_vaccines` | read | `App.page.vaccineStatus`, which calls `SiteStore.vaccineStatus`: per vaccine, only `{name, valid, expires}`. It changes nothing on the page. |
| `book_booster` | irreversible | `App.page.book`. The dialog in `site.js` first calls `App.page.previewBooking`, the same `SiteStore.checkBooking` that `book` runs. When the site refuses, no dialog opens. |

`read` actions run without a dialog. Only `irreversible` actions ask the visitor first.

## Shared with other sites (`bridge/`)

The network URL is **`https://pawpass-clinic-wlcs.pages.dev/riverside_clinic`**, or locally `http://localhost:8081/riverside_clinic`. Another agent site runs this network in its own visitor's browser, on that visitor's key, after the visitor agrees on a consent card. It never gets the clinic page's actions, only what `bridge/bridge-actions.js` shares with it:

| Action | Effect | Callers | The calling agent passes | Comes back |
| --- | --- | --- | --- | --- |
| `open_slots` | read | `"*"`: every site. It returns only public times and prices, as the owner confirmed. | `fromDate`, `days`, `before`, `limit` | The same as the page's action, from a fresh store |
| `share_vaccine_status` | irreversible, in the clinic's window | `https://pawpass-lodge-clns.pages.dev` | vaccines and a valid-through date | A reference such as `RAC-CHK-7QK2MD`, and per vaccine, valid and its expiry date |
| `reserve_booster` | irreversible, in the clinic's window | the same two | the slot (its date and time, its `slotId`, or both) and one vaccine | The reference, the date and time, and the vaccine |

For both writes, the caller's chat asks the visitor to open the clinic's window. There the owner sees what will happen and types the pet ID and last name. The calling chat never gets the pet ID, the pet's name, breed or weight, or the owner's details. The assistant is told never to ask for them, or repeat them, when another site's assistant asks. If another site's request contains a pet ID or a name anyway, the desk ignores it and does not pass it on to `appointments`, and the window asks the owner. The shared `reserve_booster` takes only a slot and a vaccine, so those details cannot reach it as arguments either.

`reserve_booster` has its own name, not the page's `book_booster`, so the desk can list it. When another site calls, the desk books with it directly, using the date and time the request gives (and its `slotId`, if given), with no hop to `appointments`. The time may be `09:00` or `9:00 AM`. The store's own rule (`SiteStore.slotIdFor`) turns the date and time into the `slotId`, the same `YYYY-MM-DDTHH:MM` that `slot()` builds. When both are given they must name the same slot, or the call is refused before any window opens. So a booking works even when a `slotId` did not survive the lodge's chat. That saves model calls inside the message's 90 seconds. On the clinic's own page no `reserve_booster` is registered, so the desk has no booking there and only `appointments` can book, as before.

For another site, the desk does exactly the one job a request asks. Booster times: it calls `open_slots` with `limit` 6 and the request's dates, and answers with a numbered list of the slots, each with its `slotId`, date and time, never a range, so the caller can book one by its `slotId`. A vaccine check calls `share_vaccine_status` first, with the vaccines and date the request gives and nothing read before it, and the desk answers straight from its result, with no slot lookup after it. That is two model calls, so the window opens on the first.

Each window starts a fresh store, like a fresh page. A booster booked on the clinic's page or in another window does not show up in a later window.

## Files added to the plain site

| Path | What it is |
| --- | --- |
| `riverside_clinic.hocon` | The network's source |
| `riverside_clinic.network.json`, `agent-mcp.json`, `.well-known/`, `bridge/action-bridge.html`, `bridge/agent-manifest.json` | Written by the build. Do not edit them. |
| `agent-manifest.json`, `links.json` | Public bundle files |
| `site-actions.js`, `site.js` | The page's actions, and the mount with its confirmation dialog |
| `bridge/bridge-actions.js`, `bridge/clinic-window.js`, `bridge/vaccine-status-window.js`, `bridge/booster-window.js` | What other sites get: the shared read, and the two write windows |
| `runtime/` | The skill's browser runtime, copied unchanged |
| `tests/` | `agentified.test.mjs`, `bridge_actions.test.mjs`, their harness and stand-ins, and the plain site's store tests |

Changes from the plain clinic:
- `js/site-store.js` gains `publicSlots`, `checkStatusRequest`, `shareVaccineStatus`, `checkBoosterRequest`, `dateOf`, a `RAC-CHK-` reference prefix and the clinic's address.
- `js/page.js` gains the read-only `openSlots`, `vaccineStatus` and `previewBooking`, and renders the footer from the store.
- `index.html` gains the assistant section.
- `styles.css` gains the assistant styles.
- `_headers` gains the hosting headers.

## Hosting

The site deploys to Cloudflare Pages as is. `_headers` sends `Access-Control-Allow-Origin: *` on `agent-manifest.json`, `riverside_clinic.network.json`, `links.json`, `agent-mcp.json`, `.well-known/nsdeploy.json` and `.well-known/nsdeploy-agent.json`. It also sends a locked-down Content-Security-Policy on `runtime/sandbox-worker.js`. It sends no frame-blocking header, because other sites load `bridge/action-bridge.html` in a hidden frame.

## Limits

- **Past dates.** `vaccineStatus`, `checkStatusRequest` and `shareVaccineStatus` take `today` and refuse a `validThrough` before it, naming today and the year to check, so a wrong year (2025 for a 2027 stay) never comes back as "valid". A booster slot before today is refused the same way, by `reserve_booster` and the page's own booking.

- The site is static only, with the skill's patched copy of nsdeploy's runtime.
- **Time per message.** The runtime gives each visitor message 90 seconds of agent time (`engine.js` `runTurn`). It pauses that clock only for the consent card and the page's own confirmation dialog (`engine.js` `askVisitor`). A partner's write window is not one of them: the "Open Riverside Animal Clinic" card in the caller's chat and the time the owner spends typing in the clinic's window count against the 90 seconds. The deadline stops model calls, not the action, so a booking finished in the window after the deadline is made, but the answer carrying its reference is lost. That is why a booster takes two messages and the booking message makes as few model calls as it can. The runtime is the skill's copy and is not edited here; pausing the clock for a partner's window is a fix for the runtime.
- **A window result after the deadline is lost.** When the owner finishes in the clinic's window after the 90 seconds, the result does reach the clinic's agent as a tool result. But its next model call fails at once (`runModelCallInTime` calls `deadline.throwIfAborted()`), the error goes up through the calling site's agents, and `runTurn` ends in its `catch`, which writes nothing to the history. Only chat-form buttons on the site's own page add their receipts to the history (`submitActions`). So the calling site cannot use that result on the next message. The owner still sees the result in the clinic's window, and can type the expiry dates or the `RAC-` reference into the calling site's chat.
- **No setting for the time limit.** The 90 seconds is a fixed number in `engine.js` (`deadline: Date.now() + 90_000`), with no manifest, network or page setting.
- `read` actions run without showing the visitor first.
- Other sites get only what the bridge shares. Each partner call runs on the visitor's key and costs more than the consent card's token estimate.
- The LLM provider must allow CORS.
- The network file, instructions included, is public.
