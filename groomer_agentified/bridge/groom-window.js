// The window Suds & Snips' shared booking opens on this site, from the write-window.js
// template. booking-window.js describes the booking and uses this module to show it.
//
// The owner types the dog's name here, never in another site's chat. The calling
// assistant gets back only what the booking's result() returns.
import { SiteStore } from "../js/site-store.js";

/**
 * Shows one shared write in this site's window: what will happen, the dog's name field,
 * a confirm button that says what it does, and Cancel.
 *
 * A write passes a spec with: heading, sentence, summary (a list of [label, value]),
 * confirmLabel, submit(details) giving the store's result or refusal, done(result)
 * giving [label, value] lines for this window, and result(result) giving what the calling
 * assistant gets.
 */
export class GroomWindow {
  /**
   * The sites allowed to make the groomer's shared booking: Hudson Paws Lodge, hosted
   * and on this machine. Never "*".
   */
  static CALLERS = [
    "https://pawpass-lodge-clns.pages.dev",
    "http://127.0.0.1:8080",
  ];

  /**
   * The owner's details, which the agents never see, with the store's names.
   */
  static FIELDS = [
    {
      name: "dogName",
      label: "Your dog's name",
      hint: "So the groomer knows who to expect.",
      autocomplete: "off",
      maxLength: SiteStore.MAX_NAME_LENGTH,
    },
  ];

  /**
   * Today's date in this window, read from the clock on every call.
   *
   * :return: "YYYY-MM-DD".
   */
  static today() {
    return SiteStore.dateOf(new Date());
  }

  /**
   * Show the write and wait for the owner.
   *
   * :param spec: The write's words and functions, as the class comment lists.
   * :param context: The bridge's call details, with the calling site's origin.
   * :return: A promise of the write's result, or ok false when the owner cancels.
   */
  static open(spec, context) {
    const state = {
      spec: spec,
      caller: GroomWindow.hostOf(context?.callerOrigin),
      done: false,
    };
    return new Promise(GroomWindow.show.bind(null, state));
  }

  /**
   * Build the window's content and focus the first field.
   *
   * :param state: The spec, the caller and whether the form is done.
   * :param resolve: Resolves the action with its result.
   */
  static show(state, resolve) {
    state.resolve = resolve;
    document.title = `${state.spec.heading} · ${SiteStore.BUSINESS.name}`;
    GroomWindow.addStyles();
    const box = GroomWindow.element("main", "", "wrap section");
    box.append(
      GroomWindow.intro(state),
      GroomWindow.summary(state.spec.summary, "What you are confirming"),
      GroomWindow.form(state, box),
    );
    document.body.append(GroomWindow.header(), box);
    state.inputs[GroomWindow.FIELDS[0].name].focus();
  }

  /**
   * Add the site's stylesheet and icon to the window.
   */
  static addStyles() {
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = new URL("../styles.css", import.meta.url).href;
    const icon = document.createElement("link");
    icon.rel = "icon";
    icon.type = "image/svg+xml";
    icon.href = new URL("../favicon.svg", import.meta.url).href;
    document.head.append(sheet, icon);
  }

  /**
   * Make the site's header, so the owner sees whose window this is.
   *
   * :return: The header element.
   */
  static header() {
    const header = GroomWindow.element("header", "", "site-header");
    const inner = GroomWindow.element("div", "", "wrap header-inner");
    inner.append(GroomWindow.element("span", SiteStore.BUSINESS.name, "brand"));
    header.append(inner);
    return header;
  }

  /**
   * Say which site asked, and where the owner's details go.
   *
   * :param state: The spec and the caller's host.
   * :return: The intro section.
   */
  static intro(state) {
    const intro = GroomWindow.element("section", "");
    intro.append(
      GroomWindow.element("h1", state.spec.heading),
      GroomWindow.element("p", state.spec.sentence),
      GroomWindow.element("p", `The assistant on ${state.caller} asked us to do this for you. Type your dog's name here, not in the chat. When you confirm, its chat gets the reference, the date and time, the location and the price, never your dog's name.`),
      GroomWindow.element("p", SiteStore.BUSINESS.demoNotice, "demo-banner"),
    );
    return intro;
  }

  /**
   * Show [label, value] lines as a details list in a panel.
   *
   * :param lines: The lines.
   * :param label: The panel's accessible name.
   * :return: The panel.
   */
  static summary(lines, label) {
    const panel = GroomWindow.element("section", "", "group");
    panel.setAttribute("aria-label", label);
    const list = GroomWindow.element("dl", "", "details");
    for (const [term, value] of lines) {
      const row = GroomWindow.element("div", "", "detail");
      row.append(GroomWindow.element("dt", term), GroomWindow.element("dd", value));
      list.append(row);
    }
    panel.append(list);
    return panel;
  }

  /**
   * Make the details form, with the confirm button and Cancel.
   *
   * :param state: The window's state. The form and its error lines are stored on it.
   * :param box: The window's content, replaced once the owner confirms or cancels.
   * :return: The form.
   */
  static form(state, box) {
    const form = GroomWindow.element("form", "", "group stack");
    form.noValidate = true;
    state.form = form;
    state.inputs = {};
    state.messages = {};
    state.messages.request = GroomWindow.message("request");
    state.messages.request.setAttribute("role", "alert");
    const fieldset = GroomWindow.element("fieldset", "", "subgroup");
    fieldset.append(GroomWindow.element("legend", "Your dog"));
    for (const field of GroomWindow.FIELDS) {
      fieldset.append(GroomWindow.field(state, field));
    }
    const confirmButton = GroomWindow.element("button", state.spec.confirmLabel, "button-primary");
    confirmButton.type = "submit";
    const cancelButton = GroomWindow.element("button", "Cancel", "button-secondary");
    cancelButton.type = "button";
    const actions = GroomWindow.element("div", "", "form-actions");
    actions.append(confirmButton, cancelButton);
    form.append(state.messages.request, fieldset, actions);
    form.addEventListener("submit", GroomWindow.submit.bind(null, state, box));
    cancelButton.addEventListener("click", GroomWindow.cancel.bind(null, state, box));
    return form;
  }

  /**
   * Make one labelled input with its hint and error line.
   *
   * :param state: The window's state. The input and its error line are stored on it.
   * :param field: The field from FIELDS.
   * :return: The field's wrapper.
   */
  static field(state, field) {
    const id = `window-${field.name}`;
    const wrap = GroomWindow.element("div", "", "field");
    const label = GroomWindow.element("label", field.label);
    label.htmlFor = id;
    const input = document.createElement("input");
    input.id = id;
    input.name = field.name;
    input.type = "text";
    input.autocomplete = field.autocomplete;
    input.maxLength = field.maxLength;
    input.required = true;
    state.inputs[field.name] = input;
    state.messages[field.name] = GroomWindow.message(field.name);
    const described = [state.messages[field.name].id];
    wrap.append(label, input);
    if (field.hint) {
      const hint = GroomWindow.element("p", field.hint, "hint");
      hint.id = `${id}-hint`;
      described.unshift(hint.id);
      wrap.append(hint);
    }
    input.setAttribute("aria-describedby", described.join(" "));
    wrap.append(state.messages[field.name]);
    return wrap;
  }

  /**
   * Run the write with the owner's details, through the store's own rules. A refusal
   * shows under its field and the form stays open.
   *
   * :param state: The window's state, with the form, the spec and the resolver.
   * :param box: The window's content, replaced once the write is done.
   * :param event: The submit event.
   */
  static submit(state, box, event) {
    event.preventDefault();
    if (state.done) {
      return;
    }
    const details = {};
    for (const field of GroomWindow.FIELDS) {
      details[field.name] = state.inputs[field.name].value;
    }
    const result = state.spec.submit(details);
    if (!result.ok) {
      const name = Object.hasOwn(state.messages, result.field) ? result.field : "request";
      GroomWindow.showErrors(state, {[name]: result.reason});
      return;
    }
    GroomWindow.showErrors(state, {});
    state.done = true;
    box.replaceChildren(GroomWindow.confirmation(state, result));
    state.resolve(state.spec.result(result));
  }

  /**
   * Show each error under its field, mark the field invalid, and focus the first one.
   *
   * :param state: The window's state, with the inputs and their error lines.
   * :param errors: Messages by field name, or under "request"; empty when all is fine.
   */
  static showErrors(state, errors) {
    let first = null;
    for (const name of Object.keys(state.messages)) {
      const text = errors[name] || "";
      state.messages[name].textContent = text;
      state.messages[name].hidden = !text;
      const input = state.inputs[name];
      if (input) {
        input.setAttribute("aria-invalid", text ? "true" : "false");
        if (text && !first) {
          first = input;
        }
      }
    }
    first?.focus();
  }

  /**
   * Show what was done in this window, with what the owner may want to keep.
   *
   * :param state: The spec and the caller's host.
   * :param result: The store's result.
   * :return: The confirmation section.
   */
  static confirmation(state, result) {
    const box = GroomWindow.element("section", "", "receipt");
    box.append(
      GroomWindow.element("h2", "Done"),
      GroomWindow.summary(state.spec.done(result), "What was done"),
      GroomWindow.element("p", `This window closes now. The chat on ${state.caller} gets the reference, the date and time, the location and the price.`),
    );
    return box;
  }

  /**
   * End the action without a change, after the owner presses Cancel.
   *
   * :param state: The resolver, the caller's host and whether the form is done.
   * :param box: The window's content.
   */
  static cancel(state, box) {
    if (state.done) {
      return;
    }
    state.done = true;
    const notice = GroomWindow.element("section", "", "group");
    notice.append(
      GroomWindow.element("h2", "Cancelled"),
      GroomWindow.element("p", `Nothing was done. This window closes now, and the chat on ${state.caller} carries on.`),
    );
    box.replaceChildren(notice);
    state.resolve({
      ok: false,
      reason: "The owner cancelled in the groomer's window. Nothing was booked.",
    });
  }

  /**
   * Give the host of the calling site, for the window's text.
   *
   * :param origin: The caller's origin from the bridge, if any.
   * :return: The host, or "another site" when the origin is missing or not a URL.
   */
  static hostOf(origin) {
    try {
      return new URL(origin).host;
    } catch {
      return "another site";
    }
  }

  /**
   * Make an element with text and an optional class.
   *
   * :param tag: The tag name.
   * :param text: The text.
   * :param className: The class, or "" for none.
   * :return: The element.
   */
  static element(tag, text, className = "") {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) {
      element.className = className;
    }
    return element;
  }

  /**
   * Make a hidden error line for one field.
   *
   * :param name: The field's name, for the line's id.
   * :return: The element.
   */
  static message(name) {
    const line = GroomWindow.element("p", "", "field-error");
    line.id = `window-${name}-error`;
    line.hidden = true;
    return line;
  }
}
