# Suds & Snips, agentified

This is a copy of `../groomer/` with an assistant built in. The copy was made with the agentify-website skill from `../agentic-web` at commit 588a6b1, and its `runtime/` was updated to commit a5efcf5 with the skill's "Update an existing site" procedure. The assistant runs in the visitor's browser and uses the visitor's own LLM key. It answers from the groomer's real prices and times and books through the page's own functions.

Suds & Snips is a fictional demo business. Bookings are simulated and no payment is taken. The assistant sends the visitor's messages, and the page data it reads, to the LLM provider the visitor picks in **⚙ AI model settings**. Everything else stays in the page's memory until reload.

## Run it

Run these commands from the `pawpass` folder, with `agentic-web` checked out next to it:

```sh
node ../agentic-web/skills/agentify-website/scripts/serve_site.mjs groomer_agentified --host ::1 --port 8083
```

Open http://[::1]:8083/. Then open **⚙ AI model settings**, add your own key and select **Save and start**. On a local address the runtime may also save the key in a cookie, so use a key with a low spending limit. When you are done, select **Delete setup** under **Advanced settings (optional)**, then close the tab: an open tab keeps using the key until it is closed.

The groomer is served on `[::1]`, the clinic on `localhost` and Hudson Paws Lodge on `127.0.0.1:8080`. Each is a different host, so the sites never share a key cookie. The window's writes accept only the live lodge, https://pawpass-lodge-clns.pages.dev, so a local lodge cannot make them.

## Test it

```sh
node ../agentic-web/skills/agentify-website/scripts/build_network.mjs groomer_agentified/suds_and_snips.hocon --manifest groomer_agentified/agent-manifest.json --check
node --test "groomer_agentified/tests/*.test.mjs"
```

`node --test` run inside `groomer_agentified/` runs the same tests. They use the real runtime and the real page code, with DOM stand-ins and a scripted model. They never call an LLM provider. The page's date is pinned to Thu, Dec 24, 2026.

## Try it

- How much is a full groom for a 70 lb dog with a double coat? ($115.00: $100 for a large dog plus the $15 double coat surcharge.)
- What times are free for a bath at the salon next Tuesday?
- Book a nail trim at the salon next Wednesday at 9:00 for Biscuit, 20 lb, short coat.
- Can your groomer visit my dog at Hudson Paws Lodge on checkout morning, and what does it cost?
- Can you groom my cat? (The assistant declines: the groomer grooms dogs only.)

## The network

The network is `suds_and_snips`, with the model `alibaba/qwen3.8-flash` (the default for hosted Otari).

| Agent | Role | Tools |
| --- | --- | --- |
| `suds_and_snips_desk` | Front agent. It prices, lists times, explains and answers callers from other sites. | `website_quote`, `website_open_slots`, `bookings` |
| `bookings` | Holds the booking, which cannot be undone. It cannot see the chat. | `website_open_slots`, `website_book_groom` |

Both agents share the clinic's `grounding_rules` and `date_rules` strings in `commondefs.replacement_strings`, with the groomer's own list of what it cannot do. The `date_rules` text is word for word the clinic's (a test checks it). Visitors never type dates as YYYY-MM-DD. The agent works the date out from today's date and weekday, which `open_slots` and `quote` return as `today`.

The assistant declines medicated or flea treatments (and says to ask a vet), cat grooming, pickup and drop-off other than the grooming visits at Hudson Paws Lodge, payments (grooms are paid at the groom), cancelling or changing a booking, and services other than the bath and brush, full groom and nail trim.

When the day asked for is closed or full, the agents say why and offer the first open day after it, from `nextAvailable` in `open_slots` (the shared `next_open_rules` string). For example, a lodge visit asked for Mon, Feb 15 gets Tue, Feb 16 with its free times. Any list of free start times has at most 6, the earliest (`SiteStore.SLOT_LIST_MAX`), with `more` when others were left out, so the assistant can offer them all as choices; `availableCount` still counts them all.

When the request comes from another site's assistant, the agents never ask for or repeat the dog's name: they say the groomer's window will ask the owner for it.

## Page actions (`site-actions.js`)

| Action | Effect | Wraps |
| --- | --- | --- |
| `quote` | read | `App.page.quoteOnly`, which calls `SiteStore.publicQuote`: the size, each price line and the total, with today. It does not touch the page's price panel. |
| `open_slots` | read | `App.page.slotsOnly`, which calls `SiteStore.publicSlots`: today, the bookable dates and the catalog, and with a service and location, the free start times on one day or up to seven days from it. A left-out date means the location's next open day. When the days listed have no free time, `nextAvailable` gives the first later day that has some. |
| `book_groom` | irreversible | `App.page.bookAt`, which runs the page's `book` with the date and time as one slot. The dialog in `site.js` first calls `App.page.previewBooking`, the same `SiteStore.checkBooking` that `book` runs. When the site refuses, no dialog opens. |

`read` actions run without a dialog. Only `irreversible` actions ask the visitor first.

## Shared with other sites (`bridge/`)

The network URL is **`https://pawpass-groomer-fxgt.pages.dev/suds_and_snips`**, or locally `http://[::1]:8083/suds_and_snips`. Another agent site runs this network in its own visitor's browser, on that visitor's key, after the visitor agrees on a consent card. It never gets the groomer page's actions, only what `bridge/bridge-actions.js` shares with it:

| Action | Effect | Callers | The calling agent passes | Comes back |
| --- | --- | --- | --- | --- |
| `quote` | read | `"*"`: every site. It returns only public prices, as the owner confirmed. | weight, coat, service, location | The same as the page's action |
| `open_slots` | read | `"*"`: every site. It returns only public times, as the owner confirmed. | service, location, date, days | The same as the page's action, from a fresh store |
| `book_groom` | irreversible, in the groomer's window | `https://pawpass-lodge-clns.pages.dev` | service, location, date and time, weight and coat | The reference such as `SNS-7QK2MD`, the date, the time, the location and the price |

For `book_groom`, the caller's chat asks the visitor to open the groomer's window. There the owner sees the service, time, place, dog's size and coat, price lines and terms, and types the dog's name. The calling chat never gets the dog's name.

The window starts a fresh store, like a fresh page. It knows the groomer's fixed taken times, but not a groom booked on the groomer's page or in another window, so two windows could book the same time in this demo.

## Files added to the plain site

| Path | What it is |
| --- | --- |
| `suds_and_snips.hocon` | The network's source |
| `suds_and_snips.network.json`, `agent-mcp.json`, `.well-known/`, `bridge/action-bridge.html`, `bridge/agent-manifest.json` | Written by the build. Do not edit them. |
| `agent-manifest.json`, `links.json` | Public bundle files |
| `site-actions.js`, `site.js` | The page's actions, and the mount with its confirmation dialog |
| `bridge/bridge-actions.js`, `bridge/groom-window.js`, `bridge/booking-window.js` | What other sites get: the two shared reads, and the booking window |
| `runtime/` | The skill's browser runtime, copied unchanged |
| `tests/` | `agentified.test.mjs`, `bridge_actions.test.mjs`, their harness and stand-ins, and the plain site's store tests |

Changes from the plain groomer:
- `js/site-store.js` gains `publicQuote`, `publicSlots`, `checkGroomRequest` (the checks of `checkBooking` without the dog's name, which `checkBooking` now calls) and `dateOf`.
- `js/page.js` gains the read-only `quoteOnly`, `slotsOnly` and `previewBooking`, and `bookAt`, which takes a date and a time.
- `index.html` gains the assistant section and its nav link.
- `styles.css` gains the assistant styles in the groomer's colors.
- `_headers` gains the hosting headers.

## Hosting

The site deploys to Cloudflare Pages as is. `_headers` sends `Access-Control-Allow-Origin: *` on `agent-manifest.json`, `suds_and_snips.network.json`, `links.json`, `agent-mcp.json`, `.well-known/nsdeploy.json` and `.well-known/nsdeploy-agent.json`. It also sends a locked-down Content-Security-Policy on `runtime/sandbox-worker.js`. It sends no frame-blocking header, because other sites load `bridge/action-bridge.html` in a hidden frame.

## Limits

- **Past dates.** A groom date before today is refused by `open_slots`, `book_groom` and the page's own booking, naming today and the year to check. The desk and bookings are told to say a groom is booked only with its `SNS-` reference, and the desk never repeats a dog's name a partner request contains.

- The site is static only, with the skill's patched copy of nsdeploy's runtime.
- `read` actions run without showing the visitor first.
- Other sites get only what the bridge shares. Each partner call runs on the visitor's key and costs more than the consent card's token estimate.
- The LLM provider must allow CORS.
- The network file, instructions included, is public.
