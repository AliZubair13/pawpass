# Hudson Paws Lodge, agentified

This is a copy of `../lodge/` with an assistant built in. The copy was made with the agentify-website skill from `../agentic-web` at commit 588a6b1, and its `runtime/` was updated to commit a5efcf5 with the skill's "Update an existing site" procedure. The assistant runs in the visitor's browser and uses the visitor's own LLM key. It answers from the lodge's real data, fills in and holds stays through the page's own functions, and, with the visitor's OK each time, asks two partner sites: Riverside Animal Clinic and Suds & Snips.

Hudson Paws Lodge is a fictional demo business. Bookings are simulated and no payment is taken. The assistant sends the visitor's messages, and the page data it reads, to the LLM provider the visitor picks in **⚙ AI model settings**. Everything else stays in the page's memory until reload.

## Run it

Run these commands from the `pawpass` folder, with `agentic-web` checked out next to it:

```sh
node ../agentic-web/skills/agentify-website/scripts/serve_site.mjs lodge_agentified --port 8080 --open-as 127.0.0.1
```

Open http://127.0.0.1:8080/. Then open **⚙ AI model settings**, add your own key and select **Save and start**. On `127.0.0.1` the runtime also saves the key in a cookie that any local site can read, so use a key with a low spending limit. When you are done, select **Delete setup** under **Advanced settings (optional)**, then close the tab: an open tab keeps using the key until it is closed.

The lodge is served on `127.0.0.1`, the clinic on `localhost` and the groomer on `[::1]`, so the three local sites never share that key cookie. The lodge calls the partners' live https sites, not the local ones. Their windows accept writes only from the live lodge, so a local lodge can read from the partners but cannot check vaccines or book through them.

## Test it

```sh
node ../agentic-web/skills/agentify-website/scripts/build_network.mjs lodge_agentified/hudson_paws_lodge.hocon --manifest lodge_agentified/agent-manifest.json --check
node --test "lodge_agentified/tests/*.test.mjs"
```

`node --test` run inside `lodge_agentified/` runs the same tests. They use the real runtime and the real page code, with DOM stand-ins and a scripted model. They never call an LLM provider or a partner site. The page's date is pinned to Fri, Dec 25, 2026.

## Try it

- Board my 72 lb golden Max, Feb 12 to 16, with a bath before pickup (Large is full on Sat, Feb 13 and Sun, Feb 14. Medium has one room left each night from Feb 12 to 15.)
- What does a small dog cost over Presidents' Day weekend?
- Is there a large room free from Jan 8 to 11?
- What vaccines does my dog need, and what if one runs out during the stay?
- Can you give my dog his shots? (The assistant declines, and offers to look for a booster at Riverside Animal Clinic.)

## The network

The network is `hudson_paws_lodge`, with the model `alibaba/qwen3.8-flash` (the default for hosted Otari).

| Agent | Role | Tools |
| --- | --- | --- |
| `front_desk` | Front agent. It answers about rooms, prices, peak dates, the vaccine policy and availability, quotes, fills in the draft, and asks the two partner sites itself, one step at a time. | `website_get_lodge_info`, `website_check_availability`, `website_quote_stay`, `website_update_draft`, the clinic's and the groomer's networks, `booking_clerk` |
| `booking_clerk` | Holds the stay, which cannot be undone in this page. It cannot see the chat. | `website_get_lodge_info`, `website_hold_booking` |

Shared rules in `commondefs.replacement_strings`:
- `date_rules` is the clinic's date rule, reading today's date from `website_get_lodge_info`. Visitors never type dates as YYYY-MM-DD. "Feb 12 to 16", asked on Fri, Dec 25, 2026, becomes 2027-02-12 to 2027-02-16.
- `workflow_rules`:
  - No stay is held until every dog meets the vaccine policy or has a pending clinic booster. Clinic results go into the draft, and the page's own check decides.
  - A groom is booked only after the stay is held, only on its check-out date, at the lodge. If that day is full, the assistant offers the groomer's next open date, which the visitor books on the groomer's site, or no groom. It never moves the stay to fit a groom.
- `partner_rules` is the skill's template text, on `front_desk`.

There used to be a `care_coordinator` agent between `front_desk` and the partners. It cost one or two extra model calls per partner message, which pushed messages toward the runtime's 90 seconds, so `front_desk` now calls the partners itself. `booking_clerk` stays separate, so the hold is still away from the agent that talks to the visitor.

How the assistant asks:
- Before it starts or changes a draft's dates or dogs, it checks rooms with `check_availability`. If a night is full, it names that night and offers only what the data supports: other dates, or another room size if the dog's weight fits it. The size comes from the weight, so a 72 lb dog can only take a large room. It writes nothing until the visitor picks. `quote_stay` does not check rooms, so it cannot find a full night.
- It does not ask for vaccine dates. It offers "I can check Max's vaccines with Riverside Animal Clinic; its window asks for his pet ID." It asks for the dates only if the visitor declines the clinic.
- When the visitor wants a bath, it asks the dog's coat (short, double, or long or curly) together with the other stay details, once. The groom request later uses that answer from the chat, so the coat is not asked again.
- It asks for the name to hold the stay under only just before the hold.

The assistant declines payments, cats and other animals, medical advice and shots, and cancelling or changing a held stay through chat.

## Page actions (`site-actions.js`)

| Action | Effect | Wraps |
| --- | --- | --- |
| `get_lodge_info` | read | `App.page.infoOnly`. Returns today with its weekday, the catalog with peak periods and the vaccine policy, the bookable dates, 30 nights of rooms left per size, `stayDates`, the draft with its version, the stays held in this page, and the partners' links. `stayDates` has the stay's exact dates and `requests`, the partner requests with those dates written in by the page (see below), and a note on using them. |
| `check_availability` | read | `App.page.availabilityOnly`, which calls `SiteStore.publicAvailability`. |
| `quote_stay` | read | `App.page.quoteOnly`, which calls `SiteStore.publicQuote`. It prices dogs by weight, suite and add-ons, without names, and never touches the page's price panel. |
| `update_draft` | write | `App.page.updateDraft`. One checked change to any of the dates, the owner's name and the dogs, with weight, suite, add-ons, vaccine expiry dates and pending clinic boosters. A refusal changes nothing. |
| `hold_booking` | irreversible | `App.page.hold`, with `expectedVersion`. The dialog in `site.js` first calls `App.page.checkHold`, the same `SiteStore.checkHold` that the hold runs. It shows the name, dates, dogs, total, deposit and any pending booster. When the site refuses, no dialog opens. |

`read` and `write` actions run without a dialog. Only `irreversible` actions ask the visitor first.

A hold whose vaccines pass gets status `held`. One that relies on a clinic booster gets status `held_pending_booster`. The booster's appointment must be after today and at least 1 day before check-in, and the receipt lists it.

## Linked site

`front_desk` asks two partner networks, named in `allowed_peers` with `peer_policy` closed:

| Partner | Network URL | Label on the consent card |
| --- | --- | --- |
| Riverside Animal Clinic | `https://pawpass-clinic-wlcs.pages.dev/riverside_clinic` | Riverside Animal Clinic |
| Suds & Snips | `https://pawpass-groomer-fxgt.pages.dev/suds_and_snips` | Suds & Snips Grooming |

- **The consent card.** Before anything is sent, a card shows the partner's label, its host and the first 140 characters of the request. The visitor allows or declines. **Always allow** skips the card for every partner on that host until the page is reloaded.
- **What a request contains.** The page writes each request in `get_lodge_info`'s `stayDates.requests`, with the stay's dates already in it, so the model never types a year. The assistant fills in only the `<...>` parts: the vaccine, a picked date and time, the weight, the coat and bath or groom.

  | Request | Text (stay Feb 12 to 16, 2027, asked on Dec 25, 2026) |
  | --- | --- |
  | `vaccineCheck` | Are rabies, DHPP and Bordetella valid through 2027-02-16? |
  | `boosterTimes` | Free `<vaccine>` booster times after 2026-12-25, on or before 2027-02-11? Book nothing. |
  | `bookBooster` | Reserve the `<vaccine>` booster on `<YYYY-MM-DD>` at `<HH:MM>` with reserve_booster. |
  | `groomTimes` (held stay only) | Free `<bath or groom>` times at Hudson Paws Lodge on 2027-02-16 for a `<weight>` lb dog, `<coat>` coat? Book nothing. |
  | `bookGroom` (held stay only) | Book `<bath or groom>` at Hudson Paws Lodge on 2027-02-16 at `<HH:MM>` for a `<weight>` lb dog, `<coat>` coat. |

  None has a name, pet ID or reference. The note says never to add one, even one the visitor typed: a pet ID goes only in the clinic's window. On top of that, `site.js` takes dog and owner names, pet IDs and references out of every partner request before it is sent (see Limits).
- **Where it runs.** The partner's network runs in this browser, on the visitor's key, with only the actions the partner's bridge shares with this site. A call costs more than the card's token estimate. The runtime allows one call per partner per visitor message, so a vaccine check, booster times, the booster booking and a groom are separate messages.
- **The clinic** shares `open_slots` with every site, and `share_vaccine_status` and `reserve_booster` with this site only. Both writes open in the clinic's own window, where the owner types the pet ID and last name.
  - Each clinic request does one job: a vaccine check, booster times or one booking, never two. The vaccine check goes on its own, with the check-out date. It returns each vaccine's status and expiry date, with a `RAC-CHK-` reference. Booster times come only in a later message, once the visitor asks for a booster.
  - A booster takes two messages. First the clinic lists its earliest free times (`open_slots`, a read, with no window). The clinic's code never gives more than 6, so all of them fit in one choice. `front_desk` shows them as a choice: each option's title is the date and time, and its value is "YYYY-MM-DD HH:MM". The chat history keeps that choice. When the visitor picks one, or says "the first one", the next message books exactly that date and time with `reserve_booster`, never a new list. The clinic accepts a date and time without a `slotId`, so the assistant never needs one, and it never asks the visitor for a slot ID, reference or any other internal ID. The clinic's desk books it with `reserve_booster` and returns a `RAC-` reference, the date and time, and the vaccine. `front_desk` then records it with `update_draft` as a pending booster. If the clinic call times out or its result is unknown, the assistant does not ask again: it says to look in the clinic's window.
  - The assistant records the expiry dates and any booster in the draft.
- **Suds & Snips** shares `quote` and `open_slots` with every site, and `book_groom` with this site only. The booking opens in the groomer's own window, where the owner types the dog's name, and returns a reference, date, time, location and price. The assistant books a bath at the lodge only on a held stay's check-out date. `book_groom` needs a time, so with no time picked the lodge first asks for the free times (6 at most, from the groomer's code) and books nothing; the visitor gets them as a choice. When the visitor picks one, or says "the first one", the next request carries the date and that time, such as "Book bath at Hudson Paws Lodge on 2027-02-16 at 08:00 for a 58 lb dog, double coat.", and the groomer's `bookings` agent calls `book_groom` with them. A live run once sent the date without the picked time, and the groomer booked nothing. The same rule holds for any list of times from a partner: a pick is booked by its date and time, never the date alone.

To try the partners on this machine instead, serve the clinic with `--port 8081 --open-as localhost` and the groomer with `--host ::1 --port 8083`, as their READMEs say. Then put `http://localhost:8081/riverside_clinic` and `http://[::1]:8083/suds_and_snips` in `front_desk`'s `tools`, `link_labels` and `allowed_peers`, and rebuild. Each site needs its own host name, so the key cookie never reaches another one.

## Shared with other sites (`bridge/`)

The network URL is **`https://pawpass-lodge-clns.pages.dev/hudson_paws_lodge`**, or locally `http://127.0.0.1:8080/hudson_paws_lodge`. Another agent site runs this network in its own visitor's browser, on that visitor's key, after the visitor agrees on a consent card. It never gets the lodge page's actions, only what `bridge/bridge-actions.js` shares:

| Action | Effect | Callers | Comes back |
| --- | --- | --- | --- |
| `check_availability` | read | `"*"`: every site. It returns only public rooms left, as the owner confirmed. | The same as the page's action, from a fresh store |
| `quote_stay` | read | `"*"`: every site. It returns only public prices. | The same as the page's action, from a fresh store |

The lodge shares no write. A caller never sees this page's draft or held stays.

## Files added to the plain site

| Path | What it is |
| --- | --- |
| `hudson_paws_lodge.hocon` | The network's source |
| `hudson_paws_lodge.network.json`, `agent-mcp.json`, `.well-known/`, `bridge/action-bridge.html`, `bridge/agent-manifest.json` | Written by the build. Do not edit them. |
| `agent-manifest.json`, `links.json` | Public bundle files |
| `site-actions.js`, `site.js` | The page's actions, and the mount with its confirmation dialog |
| `bridge/bridge-actions.js` | What other sites get: the two shared reads |
| `runtime/` | The skill's browser runtime, copied unchanged |
| `tests/` | `agentified.test.mjs`, `bridge_actions.test.mjs`, their harness and stand-ins, and the plain site's store tests |

Changes from the plain lodge:
- `js/site-store.js` gains `PARTNERS`, `publicAvailability`, `publicQuote` and `dateOf`, and the catalog lists the partners.
- `js/page.js` gains the read-only `infoOnly`, `availabilityOnly` and `quoteOnly`, `updateDraft` (one checked change), and the partner list.
- `index.html` gains the assistant section with its nav link, and "Our partners" under the vaccine policy.
- `styles.css` gains the assistant styles in the lodge's colors.
- `_headers` gains the hosting headers.

## Hosting

The site deploys to Cloudflare Pages as is. `_headers` sends `Access-Control-Allow-Origin: *` on `agent-manifest.json`, `hudson_paws_lodge.network.json`, `links.json`, `agent-mcp.json`, `.well-known/nsdeploy.json` and `.well-known/nsdeploy-agent.json`. It also sends a locked-down Content-Security-Policy on `runtime/sandbox-worker.js`. It sends no page Content-Security-Policy, so the partners' origins need no `connect-src` or `frame-src` entry. If you add one, allow `https://pawpass-clinic-wlcs.pages.dev` and `https://pawpass-groomer-fxgt.pages.dev` in both. It sends no frame-blocking header, because other sites load `bridge/action-bridge.html` in a hidden frame.

## Limits

- **Dates, claims and names, guarded in code.** A live run asked the clinic to check vaccines through 2025-02-16 (the stay ended 2027-02-16), said a bath was booked without calling Suds & Snips, and sent "a dog named Max" to a partner. Now:
  - `get_lodge_info` returns `stayDates`, the draft's or held stay's exact dates, for the agents to copy. They are told never to type a year.
  - `update_draft` takes a dog's `clinicCheck` (`RAC-CHK-` reference and the date checked through) and refuses one through a date before check-out.
  - `site.js` (`guardPartners`) removes draft and held dog and owner names, pet IDs and references from every partner request before it leaves.
  - `site.js` (`guardClaims`) replaces a sentence saying a bath, booster, hold or vaccine check is done with a "not done yet" line, unless a matching reference backs it: an `SNS-`/`RAC-`/`RAC-CHK-` reference a partner returned in this chat, or an `HPL-` hold in this page. Vaccines also count as valid when the page's own policy passes, as with certificate dates.
  - Limits: the claim guard reads words, so a claim worded unusually, or in a sentence that also has "not" or "no", gets through. A replaced sentence loses anything else it said. Any reference of the right kind from earlier in the chat counts, not only one from this turn. Names are matched as typed in the draft, so a name the draft does not hold is not removed.

- The site is static only, with the skill's patched copy of nsdeploy's runtime.
- **Time per message.** The runtime gives each visitor message 90 seconds of agent time (`engine.js` `runTurn`). It pauses that clock only for the consent card and the page's own confirmation dialog (`engine.js` `askVisitor`). A partner's write window is not one of them: the "Open Riverside Animal Clinic" card and the time the owner spends typing in the clinic's window count against the 90 seconds. The deadline stops model calls, not the action, so a booking finished in the window after the deadline is made, but the answer carrying its reference is lost. That is why a booster takes two messages, each clinic request does one job, and each message makes as few model calls as it can. The runtime is the skill's copy and is not edited here; pausing the clock for a partner's window is a fix for the runtime.
- **A window result after the deadline is lost.** When the owner finishes in the clinic's window after the 90 seconds, the result does reach the clinic's agent as a tool result. But its next model call fails at once (`runModelCallInTime` calls `deadline.throwIfAborted()`), the error goes up through the lodge's agents, and `runTurn` ends in its `catch`, which writes nothing to the history. Only chat-form buttons on the site's own page add their receipts to the history (`submitActions`). So the lodge cannot use that result on the next message. The owner still sees the result in the clinic's window, and can type the expiry dates or the `RAC-` reference into the lodge chat.
- **No setting for the time limit.** The 90 seconds is a fixed number in `engine.js` (`deadline: Date.now() + 90_000`), with no manifest, network or page setting.
- **Internal labels in answers.** The runtime keeps each answer in the chat history followed by `CRUSE presentation turn: <id>` and its choices or form. A model can copy that label into a later answer, and a live run showed "CRUSE presentation turn: s8485" above the groomer's bath times. The runtime shows the answer text as it is, so `site.js` wraps `engine.runTurn` and removes the label from the answer, and from that answer's copy in the history (`AssistantMount.visibleAnswer`). The agents are also told never to write it. Other sites' chats do not have this wrapper.
- `read` and `write` actions run without showing the visitor first. So a model that follows text in a partner's answer could change the draft without asking. The hold still needs the dialog.
- Partners get only what their bridges share. Each partner call runs on the visitor's key after the visitor agrees, at most 4 per message and 1 per partner, and costs more than the card's token estimate.
- A partner that accepts the connection but never answers leaves the chat waiting, with no way to stop it except reloading the page.
- The consent card shows only the first 140 characters of a request, and the partner gets all of it.
- The partners' Cloudflare hosting redirects `bridge/action-bridge.html` to `bridge/action-bridge`. The runtime follows it, and `check_partner.mjs` warns about it.
- The LLM provider must allow CORS.
- The network file, instructions included, is public.
