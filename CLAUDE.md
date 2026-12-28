# PawPass: project rules

Three fictional, independent local businesses, each a separate static website on its own origin, each with an assistant built with the Open Agentic Web reference runtime. The assistants run in the visitor's browser on the visitor's own AI key; the lodge's assistant calls the clinic's and groomer's networks as partners, and their writes happen in each partner's own window. Plain versions are in lodge/, clinic/, groomer/; the deployed, agentified versions in *_agentified/; a live end-to-end Playwright test in tests-e2e/ (not deployed).
- lodge/   Hudson Paws Lodge: dog boarding (the main site)
- clinic/  Riverside Animal Clinic: vet with vaccine records and appointments
- groomer/ Suds & Snips: grooming, including visits at the lodge on checkout mornings

Reference repo (read-only, never edit): ../agentic-web, pinned at commit a5efcf5 (the sites were agentified at 588a6b1; their runtime/ copies were updated to a5efcf5 with the skill's "Update an existing site" procedure).
Before designing code structure, read:
- ../agentic-web/skills/agentify-website/references/site_actions.md, section "Prepare the site code first"
- ../agentic-web/examples/marrow_point_pizza/ (a plain site)
- ../agentic-web/examples/marrow_point_pizza_agentified/script.js (the App.page pattern)

## Current scope
Step 3: agentify each site with ../agentic-web/skills/agentify-website/SKILL.md (pinned commit a5efcf5). Follow that skill exactly, including its checkpoint. Output folders: lodge_agentified/, clinic_agentified/, groomer_agentified/. Never edit lodge/, clinic/ or groomer/ (the plain versions), except where a prompt explicitly asks. Never edit runtime/ or generated files by hand. Live origins: lodge https://pawpass-lodge-clns.pages.dev, clinic https://pawpass-clinic-wlcs.pages.dev, groomer https://pawpass-groomer-fxgt.pages.dev. Network names: hudson_paws_lodge, riverside_clinic, suds_and_snips.

## Layout of each site folder
- index.html, styles.css, favicon.svg (simple inline-drawn SVG)
- js/site-store.js: `export class SiteStore`. All business data (as static fields) and all business rules. A pure ES module: no DOM, no fetch, no Date.now() inside rules. Every function that depends on the date takes `today` ("YYYY-MM-DD") as an argument. It must import cleanly in Node and in a browser.
- js/page.js: `export class App` with exactly one instance, `App.page`, created at startup. It has a `state()` reader that returns plain JSON copies, plus one method per operation. It renders the DOM. The page's own buttons and forms call these same methods. Loaded with <script type="module">.
- tests/*.test.mjs: node:test and node:assert only, no npm dependencies. `node --test` run from the site folder must pass.
- _headers (Cloudflare Pages format).

## Rules every operation follows
- Check the whole input first. Refuse by returning {ok:false, reason, field} and change nothing. Throw only on unexpected bugs.
- Money is integer cents inside the code. Results include both the cents and a display string such as "$145.00".
- Each date is given both as "YYYY-MM-DD" and as a label such as "Thu, Dec 24, 2026". Work out today and bookable ranges from the `today` argument on every call; the page passes the real date each time.
- Each irreversible operation has a separate read-only check function that it calls first, and that the page can call before showing a confirmation.
- State that an irreversible operation depends on, such as a draft booking, has a `version` counter. The operation takes `expectedVersion` and refuses a mismatch.
- Everything is simulated: no payment, no server, state kept in page memory. The business code (site-store.js, page.js) makes no network calls; only the assistant does, to the visitor's AI provider and to the partner sites. Every page shows the banner "Demo business. Bookings are simulated and no payment is taken."

## Style
- Plain HTML, CSS and JS. No frameworks, build step, CDNs, external fonts or photos.
- A warm, clean, consistent look on each site, each with its own accent color.
- Accessible: a label on every input, visible focus, works at 360px wide.
- Fictional names only. No real brands or logos.
- Commit after each finished task with a clear message.
