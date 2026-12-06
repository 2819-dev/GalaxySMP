// A small fake of @minecraft/server-ui. Forms record what they showed; the test decides what the player taps.
//
//   __ui.answer({ pick: "Build the hub" })   tap the button whose text contains this (colour codes are ignored)
//   __ui.answer({ selection: 2 })            tap button number 2
//   __ui.answer({ values: ["Steve"] })       fill in a modal form
//   __ui.answer({ busy: true })              the game says "the player is busy"
//   (no answer left)                         the player closes the form

export const FormCancelationReason = { UserBusy: "UserBusy", UserClosed: "UserClosed" };

const strip = (t) => String(t).replace(/§./g, "");

export const __ui = {
  responses: [],
  shown: [],
  reset() {
    __ui.responses = [];
    __ui.shown = [];
  },
  answer(...r) {
    __ui.responses.push(...r);
  },
  get last() {
    return __ui.shown[__ui.shown.length - 1];
  },
};

function respond(form) {
  const r = __ui.responses.shift();
  if (r === undefined) return { canceled: true, cancelationReason: FormCancelationReason.UserClosed };
  if (r.busy) return { canceled: true, cancelationReason: FormCancelationReason.UserBusy };
  if (r.canceled) return { canceled: true, cancelationReason: FormCancelationReason.UserClosed };
  if (r.values) return { canceled: false, formValues: r.values };
  if (r.pick !== undefined) {
    const at = form.buttons.findIndex((b) => strip(b).includes(strip(r.pick)));
    if (at < 0) throw new Error(`No button with "${r.pick}" in: ${JSON.stringify(form.buttons.map(strip))}`);
    return { canceled: false, selection: at };
  }
  return { canceled: false, selection: r.selection };
}

export class ActionFormData {
  constructor() {
    this._title = "";
    this._body = "";
    this.buttons = [];
  }
  title(t) {
    this._title = t;
    return this;
  }
  body(b) {
    this._body = b;
    return this;
  }
  button(text) {
    this.buttons.push(text);
    return this;
  }
  async show(player) {
    __ui.shown.push({ kind: "action", title: this._title, body: this._body, buttons: [...this.buttons], player });
    return respond(this);
  }
}

export class ModalFormData {
  constructor() {
    this._title = "";
    this.fields = [];
    this.buttons = [];
  }
  title(t) {
    this._title = t;
    return this;
  }
  textField(label, placeholder, ...rest) {
    if (rest.length > 1) throw new Error("textField takes (label, placeholder, options)");
    this.fields.push({ type: "text", label, placeholder });
    return this;
  }
  async show(player) {
    __ui.shown.push({ kind: "modal", title: this._title, fields: [...this.fields], buttons: [], player });
    return respond(this);
  }
}
