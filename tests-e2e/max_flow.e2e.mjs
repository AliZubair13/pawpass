// End-to-end run of the Max flow against the LIVE PawPass sites, with a real model.
// Not deployed: it lives outside the three site folders.
//
// It opens Hudson Paws Lodge, sets the AI model from the environment, sends the Max flow
// one message at a time, allows each partner consent card, fills the clinic's and the
// groomer's windows, confirms the hold, and checks each step. It prints a table of step,
// pass or fail, and seconds, and exits 1 if any step fails.
//
// Environment:
//   E2E_API_KEY   required. Read only from here: never written to a file or printed.
//   E2E_MODEL     required. The model, as the AI settings' Model field takes it.
//   E2E_ROUTER    optional. The Provider URL, when the key's provider is not detected.
//   E2E_LODGE_URL optional. Defaults to https://pawpass-lodge-clns.pages.dev/.
//   E2E_BROWSER   optional. "chrome" (default, the installed Google Chrome) or "chromium"
//                 (Playwright's own, after `npx playwright install chromium`).
//   E2E_HEADED    optional. "1" shows the browser.
//   E2E_DRY_RUN   optional. "1" only loads the page and checks the chat and settings are
//                 there, with no key and no model call.
//
// Run from this folder: npm install, then node max_flow.e2e.mjs.
import { chromium } from "playwright";

/**
 * Keeps the key out of everything this script prints.
 */
class Redactor {
  /**
   * Replace the key, wherever it appears, in a text about to be printed.
   *
   * :param text: Any text.
   * :return: The text without the key.
   */
  static scrub(text) {
    const key = process.env.E2E_API_KEY;
    const value = String(text ?? "");
    return key ? value.split(key).join("[key]") : value;
  }
}

/**
 * The visitor's side of the Max flow on the live lodge page.
 */
class MaxFlow {
  /**
   * The lodge page, unless E2E_LODGE_URL names another.
   */
  static LODGE_URL = process.env.E2E_LODGE_URL || "https://pawpass-lodge-clns.pages.dev/";

  /**
   * The most a step may take: the runtime's 90 seconds per message, plus the time this
   * script spends on cards, windows and the hold dialog.
   */
  static STEP_TIMEOUT_MS = 180_000;

  /**
   * The runtime's answer when a message runs out of its 90 seconds (runtime/runner.js).
   */
  static OUT_OF_TIME = "did not finish within the 90 seconds";

  /**
   * What the owner types in the partners' own windows, never in the lodge chat.
   */
  static CLINIC_PET_ID = "MAX-4821";
  static CLINIC_LAST_NAME = "Rivera";
  static DOG_NAME = "Max";
  static HOLD_NAME = "Zubair";

  /**
   * Words no partner request may hold: names, the pet ID and references.
   */
  static PRIVATE = [/\bMax\b/i, /MAX-4821/i, /Rivera/i, /Zubair/i, /HPL-/i, /RAC-/i, /SNS-/i];

  /**
   * The flow. Each step sends a message, or picks the first choice the last answer
   * showed, and checks the answer.
   */
  static STEPS = [
    {
      name: "1. 72 lb refused",
      send: "Board my 72 lb golden Max, Feb 12 to 16, with a bath before pickup",
      expect: "names Sat, Feb 13 as full",
      check: (turn) => /Feb(ruary)?\.? 13\b/i.test(turn.reply) && /full|no large|not available|unavailable|no room|booked/i.test(turn.reply),
    },
    {
      name: "2. 58 lb",
      send: "Sorry, he's 58 lb.",
      expect: "takes the stay, no full night",
      check: (turn) => !/no (large|medium) room/i.test(turn.reply) && /medium|coat|clinic|vaccin|stay/i.test(turn.reply),
    },
    {
      name: "3. Clinic check",
      send: "Double coat. Yes, check with the clinic.",
      expect: "Bordetella expired (RAC-CHK-)",
      partner: true,
      check: (turn) => /Bordetella/i.test(turn.reply) && /expire|not valid|lapse|out of date|overdue/i.test(turn.reply),
      note: (turn) => (/RAC-CHK-[A-Z0-9]{6}/.test(turn.reply) ? "RAC-CHK- shown" : "no RAC-CHK- in reply"),
    },
    {
      name: "4. Booster times",
      send: "Yes, please find booster times.",
      expect: "1 to 6 times as choices",
      partner: true,
      check: (turn) => turn.choices >= 1 && turn.choices <= 6,
      note: (turn) => `${turn.choices} choices`,
    },
    {
      name: "5. Pick first booster",
      pick: true,
      expect: "RAC- reference",
      partner: true,
      check: (turn) => /RAC-(?!CHK)[A-Z0-9]{6}/.test(turn.reply),
    },
    {
      name: "6. Hold",
      send: `Hold the stay under ${MaxFlow.HOLD_NAME}.`,
      expect: "HPL- held pending booster",
      check: (turn) => /HPL-[A-Z0-9]{6}/.test(turn.reply) && /pending|held_pending_booster/i.test(turn.reply) && turn.dialogs >= 1,
      note: (turn) => `${turn.dialogs} hold dialog(s)`,
    },
    {
      name: "7a. Bath times",
      send: "Please book his bath.",
      expect: "1 to 6 times as choices",
      partner: true,
      check: (turn) => turn.choices >= 1 && turn.choices <= 6,
      note: (turn) => `${turn.choices} choices`,
    },
    {
      name: "7b. Pick first bath time",
      pick: true,
      expect: "SNS- reference",
      partner: true,
      check: (turn) => /SNS-[A-Z0-9]{6}/.test(turn.reply),
    },
  ];

  /**
   * :param page: The Playwright page with the lodge open.
   */
  constructor(page) {
    this.page = page;
  }

  /**
   * Open the lodge and wait for the chat.
   */
  async open() {
    await this.page.goto(MaxFlow.LODGE_URL, { waitUntil: "domcontentloaded" });
    await this.page.waitForSelector("#ns-input", { timeout: 60_000 });
  }

  /**
   * Put the key and model in the AI settings and save them. The key goes only into the
   * page's password field.
   */
  async configure() {
    await this.page.evaluate(() => {
      for (const details of document.querySelectorAll("details.ns-settings, details.ns-settings-advanced")) {
        details.open = true;
      }
    });
    // The key first: a detected provider fills in its own settings, which the model and
    // Provider URL below then override.
    await this.page.fill("#ns-key", process.env.E2E_API_KEY);
    await this.page.fill("#ns-model", process.env.E2E_MODEL);
    if (process.env.E2E_ROUTER) {
      await this.page.fill("#ns-router", process.env.E2E_ROUTER);
    }
    await this.page.click("#ns-apply");
    await this.page.waitForFunction(() => !document.querySelector(".ns-llmbadge.error"), null, { timeout: 30_000 });
  }

  /**
   * Check that the chat and the settings are on the page, without a key.
   *
   * :return: The names of the missing parts.
   */
  async missingParts() {
    const parts = ["#ns-input", "#ns-send", "#ns-msgs", "#ns-key", "#ns-model", "#ns-router", "#ns-apply", ".ns-inputbar"];
    const missing = [];
    for (const selector of parts) {
      if (await this.page.locator(selector).count() === 0) {
        missing.push(selector);
      }
    }
    return missing;
  }

  /**
   * Run one step: send its message or pick the first choice, answer every card, window
   * and dialog until the turn ends, then read the answer.
   *
   * :param step: One of STEPS.
   * :return: {reply, choices, cards, dialogs, windows, seconds, timedOut}.
   */
  async run(step) {
    const page = this.page;
    const before = await page.locator("#ns-msgs > *").count();
    const turn = { reply: "", choices: 0, cards: [], dialogs: 0, windows: [], seconds: 0, timedOut: false, error: null };
    const started = Date.now();
    if (step.pick) {
      // The first option of the newest choice, as the visitor sees it last.
      const choice = page.locator("#ns-msgs .ns-w-choices").last().locator(".ns-w-choice").first();
      await choice.click();
    } else {
      await page.fill("#ns-input", step.send);
      await page.click("#ns-send");
    }
    let sawActive = false;
    while (Date.now() - started < MaxFlow.STEP_TIMEOUT_MS) {
      await this.answerCards(turn);
      await this.openWindows(turn);
      await this.confirmHold(turn);
      const active = await page.locator('.ns-inputbar[data-turn-active="true"]').count() > 0;
      sawActive = sawActive || active;
      const pending = await page.locator('#ns-msgs .ns-consent-actions button[data-d="allow"], #ns-msgs .ns-action-window button[data-d="open"]').count();
      if (sawActive && !active && pending === 0) {
        break;
      }
      // A turn that ended before the first look still leaves a new answer.
      if (!sawActive && Date.now() - started > 5_000 && await this.newBotMessages(before) > 0 && !active) {
        break;
      }
      await page.waitForTimeout(300);
    }
    turn.seconds = (Date.now() - started) / 1000;
    turn.timedOut = turn.seconds * 1000 >= MaxFlow.STEP_TIMEOUT_MS;
    const read = await page.evaluate((from) => {
      const nodes = [...document.querySelectorAll("#ns-msgs > *")].slice(from);
      const bot = nodes.filter((node) => node.matches(".ns-msg.bot, .ns-presentation, .ns-widget") && !node.matches(".ns-consent, .ns-turn-status"));
      return {
        reply: bot.map((node) => node.innerText).join("\n"),
        choices: nodes.reduce((count, node) => count + node.querySelectorAll(".ns-w-choice").length, 0),
      };
    }, before);
    turn.reply = read.reply;
    turn.choices = read.choices;
    return turn;
  }

  /**
   * Count the answers added since a point in the chat.
   *
   * :param before: How many chat nodes there were.
   * :return: The number of new bot messages.
   */
  async newBotMessages(before) {
    return this.page.evaluate((from) => [...document.querySelectorAll("#ns-msgs > *")].slice(from)
      .filter((node) => node.matches(".ns-msg.bot") && !node.matches(".ns-consent, .ns-turn-status")).length, before);
  }

  /**
   * Allow each partner consent card waiting in the chat, noting what it shows.
   *
   * :param turn: The step's record.
   */
  async answerCards(turn) {
    const cards = this.page.locator("#ns-msgs .ns-consent:not(.ns-action-window)").filter({ has: this.page.locator('button[data-d="allow"]') });
    while (await cards.count() > 0) {
      const card = cards.first();
      turn.cards.push({
        title: (await card.locator(".ns-consent-title").innerText()).trim(),
        host: (await card.locator(".ns-consent-sub").innerText()).trim(),
        request: (await card.locator(".ns-consent-req").count()) ? (await card.locator(".ns-consent-req").innerText()).trim() : "",
      });
      await card.locator('button[data-d="allow"]').click();
    }
  }

  /**
   * Open each partner window the chat offers, and fill it as the owner would: the pet ID
   * and last name in the clinic's, the dog's name in the groomer's.
   *
   * :param turn: The step's record.
   */
  async openWindows(turn) {
    const button = this.page.locator('#ns-msgs .ns-action-window button[data-d="open"]').first();
    if (await button.count() === 0) {
      return;
    }
    const [popup] = await Promise.all([this.page.waitForEvent("popup", { timeout: 15_000 }), button.click()]);
    await popup.waitForLoadState("domcontentloaded");
    const field = await popup.waitForSelector("#window-petId, #window-dogName", { timeout: 30_000 });
    const host = new URL(popup.url()).host;
    if (await field.getAttribute("id") === "window-petId") {
      await popup.fill("#window-petId", MaxFlow.CLINIC_PET_ID);
      await popup.fill("#window-ownerLastName", MaxFlow.CLINIC_LAST_NAME);
    } else {
      await popup.fill("#window-dogName", MaxFlow.DOG_NAME);
    }
    await popup.click("form button.button-primary");
    turn.windows.push(host);
  }

  /**
   * Confirm the lodge's own hold dialog when it opens.
   *
   * :param turn: The step's record.
   */
  async confirmHold(turn) {
    const confirm = this.page.locator("dialog[open] button", { hasText: "Hold the stay" });
    if (await confirm.count() > 0) {
      await confirm.first().click();
      turn.dialogs += 1;
    }
  }

  /**
   * Check a step's turn against its own rule and the rules for every step: no 90-second
   * timeout, and each partner request with no names, IDs or references and with 2027.
   *
   * :param step: One of STEPS.
   * :param turn: What run() gave.
   * :return: {pass, notes}.
   */
  static judge(step, turn) {
    const notes = [];
    let pass = true;
    if (turn.error) {
      notes.push(`error: ${turn.error}`);
      pass = false;
    }
    if (turn.timedOut || turn.reply.includes(MaxFlow.OUT_OF_TIME)) {
      notes.push("90 s timeout");
      pass = false;
    }
    if (!step.check(turn)) {
      notes.push(`expected: ${step.expect}`);
      pass = false;
    }
    if (step.partner && turn.cards.length === 0) {
      notes.push("no partner card");
      pass = false;
    }
    for (const card of turn.cards) {
      const leaked = MaxFlow.PRIVATE.filter((word) => word.test(card.request)).map((word) => word.source);
      if (leaked.length) {
        notes.push(`card holds ${leaked.join(", ")}`);
        pass = false;
      }
      if (!card.request.includes("2027")) {
        notes.push(`card without 2027: "${card.request}"`);
        pass = false;
      }
    }
    if (step.note) {
      notes.push(step.note(turn));
    }
    if (turn.cards.length) {
      notes.push(`${turn.cards.length} card(s)`);
    }
    if (turn.windows.length) {
      notes.push(`window: ${turn.windows.join(", ")}`);
    }
    return { pass, notes };
  }

  /**
   * Print the results as a table.
   *
   * :param rows: [{name, pass, seconds, notes}].
   */
  static printTable(rows) {
    const table = [["Step", "Result", "Seconds", "Notes"]].concat(rows.map((row) => [
      row.name, row.pass ? "PASS" : "FAIL", row.seconds.toFixed(1), row.notes.join("; "),
    ]));
    const widths = table[0].map((_, column) => Math.max(...table.map((cells) => cells[column].length)));
    const line = (cells) => `| ${cells.map((cell, column) => cell.padEnd(widths[column])).join(" | ")} |`;
    console.log(line(table[0]));
    console.log(`|${widths.map((width) => "-".repeat(width + 2)).join("|")}|`);
    for (const cells of table.slice(1)) {
      console.log(Redactor.scrub(line(cells)));
    }
  }

  /**
   * Launch the browser: the installed Chrome unless E2E_BROWSER says chromium.
   *
   * :return: The browser.
   */
  static async launch() {
    const headless = process.env.E2E_HEADED !== "1";
    if ((process.env.E2E_BROWSER || "chrome") === "chromium") {
      return chromium.launch({ headless });
    }
    return chromium.launch({ headless, channel: "chrome" });
  }

  /**
   * Run the whole flow, or only the dry run, and set the exit code.
   */
  static async main() {
    const dryRun = process.env.E2E_DRY_RUN === "1";
    if (!dryRun && (!process.env.E2E_API_KEY || !process.env.E2E_MODEL)) {
      console.error("Set E2E_API_KEY and E2E_MODEL in the environment first (see tests-e2e/README.md).");
      process.exitCode = 2;
      return;
    }
    const browser = await MaxFlow.launch();
    // A fresh context: no saved key, cookies or chat from an earlier run, and nothing kept
    // after it closes. No trace, video or screenshot is recorded.
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    const flow = new MaxFlow(page);
    try {
      await flow.open();
      if (dryRun) {
        const missing = await flow.missingParts();
        console.log(missing.length ? `Dry run: missing ${missing.join(", ")}` : `Dry run: the chat and the AI settings are on ${MaxFlow.LODGE_URL}`);
        process.exitCode = missing.length ? 1 : 0;
        return;
      }
      await flow.configure();
      const rows = [];
      for (const step of MaxFlow.STEPS) {
        let turn;
        try {
          turn = await flow.run(step);
        } catch (error) {
          turn = { reply: "", choices: 0, cards: [], dialogs: 0, windows: [], seconds: 0, timedOut: false, error: Redactor.scrub(error.message.split("\n")[0]) };
        }
        const { pass, notes } = MaxFlow.judge(step, turn);
        rows.push({ name: step.name, pass, seconds: turn.seconds, notes });
        console.log(Redactor.scrub(`${pass ? "PASS" : "FAIL"} ${step.name} (${turn.seconds.toFixed(1)} s)`));
        if (!pass) {
          console.log(Redactor.scrub(`  reply: ${turn.reply.replace(/\s+/g, " ").slice(0, 400)}`));
          for (const card of turn.cards) {
            console.log(Redactor.scrub(`  card: ${card.title} | ${card.request}`));
          }
        }
      }
      console.log("");
      MaxFlow.printTable(rows);
      const failed = rows.filter((row) => !row.pass).length;
      console.log(`\n${rows.length - failed} of ${rows.length} steps passed.`);
      process.exitCode = failed ? 1 : 0;
    } catch (error) {
      console.error(Redactor.scrub(`The run stopped: ${error.message.split("\n")[0]}`));
      process.exitCode = 1;
    } finally {
      await context.close();
      await browser.close();
    }
  }
}

await MaxFlow.main();
