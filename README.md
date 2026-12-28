# PawPass

PawPass is three fictional local businesses. Each is an independent static website on its own origin, with its own data and its own assistant:

| Business | What it does | Live site | Network URL |
| --- | --- | --- | --- |
| Hudson Paws Lodge | Dog boarding: prices, a 30-night availability strip, a booking form with a live quote, and a 24-hour hold with a deposit. | https://pawpass-lodge-clns.pages.dev | https://pawpass-lodge-clns.pages.dev/hudson_paws_lodge |
| Riverside Animal Clinic | Vet: booster prices and hours, an appointment calendar, a private vaccine check and booster booking. | https://pawpass-clinic-wlcs.pages.dev | https://pawpass-clinic-wlcs.pages.dev/riverside_clinic |
| Suds & Snips | Grooming: a size-by-coat price list, and times at the salon or at Hudson Paws Lodge on check-out mornings. | https://pawpass-groomer-fxgt.pages.dev | https://pawpass-groomer-fxgt.pages.dev/suds_and_snips |

They fit together. The lodge needs each dog's vaccines to be valid through check-out; the clinic can confirm that or book a booster; and the groomer visits the lodge so dogs go home clean. Each site's assistant is built with the [Open Agentic Web](https://github.com/cognizant-ai-labs/agentic-web) reference runtime (agentify-website skill, commit a5efcf5). It runs in the visitor's browser on the visitor's own AI key. The lodge's assistant calls the clinic's and the groomer's networks as partners, with the visitor's consent each time.

Everything is a demo: no payment is taken, and there is no server or database. Each site keeps its bookings in the page's memory until you reload. What does go over the network: the visitor's messages and the page data the assistant reads go to the AI provider the visitor chooses, and partner requests go from the lodge's page to the clinic's and groomer's sites.

## The demo flow

On https://pawpass-lodge-clns.pages.dev, open **⚙ AI model settings**, connect a provider, then in the chat:

1. **"Board my 72 lb golden Max, Feb 12 to 16, with a bath before pickup."** The lodge refuses: a large room is full on Feb 13.
2. **"Sorry, he's 58 lb."** A medium room is free, and the lodge quotes the stay.
3. **"Double coat. Yes, check with the clinic."** Allow the consent card, then open the clinic's window and type pet ID `MAX-4821` and last name `Rivera`. The clinic answers that Bordetella has expired.
4. **"Yes, please find booster times."** The clinic lists up to 6 times as choices.
5. **Pick the first time**, then confirm in the clinic's window. The booster is booked, with a `RAC-` reference.
6. **"Hold the stay under Zubair."** Confirm the lodge's hold dialog. The stay is held pending the booster, with an `HPL-` reference.
7. **"Please book his bath,"** then pick the first time and type the dog's name (`Max`) in the groomer's window. The bath is booked at the lodge on check-out morning, with an `SNS-` reference.

## Demo pet IDs

The clinic finds a pet only when the pet ID and the owner's last name both match. They are typed only in the clinic's own window:

| Pet ID | Owner last name | Vaccines |
| --- | --- | --- |
| `MAX-4821` | Rivera | Rabies and DHPP current; Bordetella expired 2026-11-30 |
| `LUNA-1107` | Chen | All current through at least 2027-10-01 |
| `COOPER-3390` | Patel | Rabies and DHPP current; Bordetella expires 2027-01-20 |

A booster renews that vaccine for a year from the appointment date, so a later check passes.

## AI providers

**Connect with Otari** is the default: pick your Otari account's region (US or EU), sign in and approve a key for the site, with nothing to copy. Anthropic, Google Gemini, OpenAI and OpenRouter also work: choose one in **⚙ AI model settings**, paste a key and select **Save and start**. The key is saved only in your browser, and is sent only to that provider.

Partner calls run on the same key, in the same browser. The partners never see it.

## How privacy is protected

- **Pet IDs are typed only in the partner's own window.** The clinic's vaccine check and booster booking, and the groomer's booking, open a window on that partner's own site. The owner types the pet ID, last name or dog's name there. No agent, and no AI provider, sees them.
- **No names or IDs in partner requests.** The lodge's page gives its agents ready-made partner requests that hold only dates, vaccines, weight and coat. A code guard in `lodge_agentified/site.js` also removes dog and owner names, pet IDs and references from every request before it leaves. The consent card shows the request before anything is sent.
- **Writes only from the lodge.** The clinic and groomer accept their bookings and vaccine checks only from https://pawpass-lodge-clns.pages.dev, never from any site (`"*"`).
- **Guards in code, not only in instructions:**
  - Past dates are refused.
  - A vaccine check must cover the stay's check-out date, or the lodge refuses to record it.
  - The assistant cannot claim that a check, booster, hold or bath is done without a reference (`RAC-CHK-`, `RAC-`, `HPL-`, `SNS-`) from a real result. A sentence that does is replaced with "not done yet".

## Folders

| Folder | What it is |
| --- | --- |
| `lodge/`, `clinic/`, `groomer/` | The plain sites, with no assistant. Plain HTML, CSS and JavaScript modules, no build step and no dependencies. `js/site-store.js` holds the data and rules; `js/page.js` renders the page and exposes one `App.page` object that the page's own forms call. |
| `lodge_agentified/`, `clinic_agentified/`, `groomer_agentified/` | Copies of the plain sites with the assistant added: the network (`*.hocon` and the built `*.network.json`), page actions (`site-actions.js`), what each site shares with others (`bridge/`), the runtime (`runtime/`, copied unchanged from the skill) and tests. These are what is deployed. Each has its own README. |
| `tests-e2e/` | A Playwright script that runs the demo flow against the live sites with a real model. Not deployed. |

## Run the unit tests

The tests use only `node:test` and `node:assert`, with nothing to install. Node 22 or later is recommended. From the `pawpass` folder:

```sh
for d in lodge clinic groomer lodge_agentified clinic_agentified groomer_agentified; do (cd $d && node --test); done
```

To check that each network's built files are up to date, with `agentic-web` checked out next to `pawpass`:

```sh
node ../agentic-web/skills/agentify-website/scripts/build_network.mjs lodge_agentified/hudson_paws_lodge.hocon --manifest lodge_agentified/agent-manifest.json --check
node ../agentic-web/skills/agentify-website/scripts/build_network.mjs clinic_agentified/riverside_clinic.hocon --manifest clinic_agentified/agent-manifest.json --check
node ../agentic-web/skills/agentify-website/scripts/build_network.mjs groomer_agentified/suds_and_snips.hocon --manifest groomer_agentified/agent-manifest.json --check
```

## Run the end-to-end test

`tests-e2e/max_flow.e2e.mjs` runs the demo flow on the live sites and prints a table of step, PASS or FAIL and seconds. It reads your key only from the environment and never writes or prints it. In PowerShell 7:

```powershell
cd tests-e2e
npm install
$env:E2E_API_KEY = Read-Host "API key" -MaskInput
$env:E2E_MODEL = "<the model you pick in the AI settings>"
node max_flow.e2e.mjs
Remove-Item Env:E2E_API_KEY, Env:E2E_MODEL
```

Each run makes real model calls on your key, and real (simulated) bookings on the demo sites. See [tests-e2e/README.md](tests-e2e/README.md) for Windows PowerShell 5.1 and the other options.

## Run a site locally

The pages load JavaScript modules, so serve each folder over HTTP. With the reference repo checked out next to this one:

```sh
node ../agentic-web/skills/agentify-website/scripts/serve_site.mjs lodge --port 8081
```

A local agentified lodge can read from the live partners, but their windows refuse its writes: only the live lodge may make them.

## Deploy

Each agentified folder deploys as its own Cloudflare Pages project, on its own `*.pages.dev` origin. `_headers` in each folder sets the response headers.

```sh
npx wrangler pages deploy lodge_agentified --project-name pawpass-lodge-clns
npx wrangler pages deploy clinic_agentified --project-name pawpass-clinic-wlcs
npx wrangler pages deploy groomer_agentified --project-name pawpass-groomer-fxgt
```

## Limits

- **Time in a partner's window counts against the 90 seconds.** The runtime gives each message 90 seconds and pauses that clock only for consent cards and the lodge's own confirmation dialog. The "Open Riverside Animal Clinic" card and the time spent typing in a partner's window are not paused. With a slow model, the message can time out after the window is done: the booking is made, but the answer carrying its reference is lost. By our estimate, a fast model leaves the visitor about a minute in the window.
- **One call per partner per message.** The runtime allows at most 4 partner calls per message and 1 per partner, so each partner request does one job: a check, then a booster search, then a booking, each in its own message.
- **Window bookings live only in that window's memory.** There is no server. A booking made in a partner's window exists only in that window's page memory: it is gone when the window closes, and the partner's own site in another tab does not see it. The visitor keeps the reference.
- **The guards are narrow.** The claim guard reads words, so an unusually worded claim can get through. The name guard removes only names the lodge's draft holds.
- **Model quality varies.** The demo is tested end to end on Claude Sonnet. Smaller models may ignore instructions more often; the code guards catch only the cases above.
- **Network files are public.** Each site's network file, instructions included, can be read by anyone.

## License

MIT. See [LICENSE](LICENSE). All businesses, people and pets here are fictional.
