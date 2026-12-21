# PawPass

PawPass is three fictional local businesses, each a separate static website on its own origin:

| Folder | Business | What it does |
| --- | --- | --- |
| `lodge/` | Hudson Paws Lodge | Dog boarding: prices, a 30-night availability strip, a booking form with a live quote, and a 24-hour hold with a deposit. |
| `clinic/` | Riverside Animal Clinic | Vet: booster prices and hours, a 14-day appointment calendar, a private vaccine check, and booster booking. |
| `groomer/` | Suds & Snips | Grooming: a size-by-coat price list, and slots at the salon or at Hudson Paws Lodge on checkout mornings. |

They fit together: the lodge needs each dog's vaccines to be valid through check-out, the clinic can confirm that, and the groomer visits the lodge so dogs go home clean. In a later step each site gets an assistant built with the Open Agentic Web reference runtime.

Everything is a demo. No payment is taken, nothing is sent over the network, and bookings live only in the page's memory until you reload.

The sites are plain HTML, CSS and JavaScript modules, with no build step and no dependencies. In each folder, `js/site-store.js` holds the business data and rules, and `js/page.js` renders the page and exposes one `App.page` object whose operations the page's own forms call.

## Run a site locally

Each site needs to be served over HTTP, because the pages load JavaScript modules. Any static server works. With the reference repo checked out next to this one:

```sh
node ../agentic-web/skills/agentify-website/scripts/serve_site.mjs lodge --port 8081
node ../agentic-web/skills/agentify-website/scripts/serve_site.mjs clinic --port 8082
node ../agentic-web/skills/agentify-website/scripts/serve_site.mjs groomer --port 8083
```

Then open http://127.0.0.1:8081/, http://127.0.0.1:8082/ and http://127.0.0.1:8083/. Without the reference repo, `npx serve lodge` or `python -m http.server --directory lodge 8081` work too.

## Run the tests

The tests use only `node:test` and `node:assert`, with no packages to install. Node 22 or later is recommended. From each site folder:

```sh
cd lodge && node --test
cd ../clinic && node --test
cd ../groomer && node --test
```

## Demo pet IDs

The clinic's vaccine check and booking find a pet only when the pet ID and the owner's last name both match. These fictional pets are on file:

| Pet ID | Owner last name | Vaccines |
| --- | --- | --- |
| `MAX-4821` | Rivera | Rabies and DHPP current; bordetella expired 2026-11-30 |
| `LUNA-1107` | Chen | All current through at least 2027-10-01 |
| `COOPER-3390` | Patel | Rabies and DHPP current; bordetella expires 2027-01-20 |

Booking a booster for a vaccine renews it for a year from the appointment date, so a later check passes.

## Deploy

Each folder deploys as its own Cloudflare Pages project, so each lands on its own `*.pages.dev` origin. The `_headers` file in each folder sets the response headers.

```sh
npx wrangler pages deploy lodge --project-name <lodge project name>
```

## License

MIT. See [LICENSE](LICENSE). All businesses, people and pets here are fictional.
