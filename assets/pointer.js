// CEF refuses each request of a page to hold the mouse (Pointer Lock), and most 3D games need that. Vein puts this file in each frame.
// Chromium still checks the request first: the click of the user and the rights of the frame. Only after the refusal of CEF, Vein holds the mouse (native/pages/pointer.m) and calls `veinPointer`.
(() => {
  if (window.veinPointer) return;
  const real = Element.prototype.requestPointerLock, say = console.debug.bind(console);
  let held = null, want = null, last = {}, presses;
  const tell = (type) => document.dispatchEvent(new Event(type, { bubbles: true }));
  const own = (on, name, what) => Object.defineProperty(on, name, { configurable: true, enumerable: true, ...what });

  own(Element.prototype, "requestPointerLock", { writable: true, async value(options) {
    if (held) { held = this; return tell("pointerlockchange"); }
    try { return await real.call(this, options); } catch (e) {
      if (e.name !== "UnknownError") { tell("pointerlockerror"); throw e; }
    }
    return new Promise((ok, no) => { want = { on: this, ok, no }; say(`vein-pointer ${options?.unadjustedMovement ? "raw" : "on"}`); });
  } });
  own(Document.prototype, "exitPointerLock", { writable: true, value() { if (held) say("vein-pointer off"); } });
  // An element in a shadow tree shows its host to the document.
  for (const T of [Document, ShadowRoot]) own(T.prototype, "pointerLockElement", { get() {
    let e = held;
    while (e && e.getRootNode() !== this) e = e.getRootNode().host;
    return e ?? null;
  } });

  Object.defineProperty(window, "veinPointer", { value(what, x, y) {
    const asked = want;
    want = null;
    if (what === "on" && asked) { held = asked.on; listen(); tell("pointerlockchange"); asked.ok(); }
    else if (what === "off" && asked) { tell("pointerlockerror"); asked.no(new DOMException("The page cannot hold the mouse now.", "NotAllowedError")); }
    else if (what === "off") { if (held) { held = null; presses.abort(); tell("pointerlockchange"); } }
    // The element is gone, or another frame asked in the name of this one.
    else if (!held?.isConnected) say("vein-pointer off");
    else for (const [T, type] of [[PointerEvent, "pointermove"], [MouseEvent, "mousemove"]]) held.dispatchEvent(new T(type, { bubbles: true, cancelable: true, composed: true, view: window,
      clientX: last.clientX, clientY: last.clientY, screenX: last.screenX, screenY: last.screenY, buttons: last.buttons, movementX: x, movementY: y, pointerId: 1, pointerType: "mouse", isPrimary: true }));
  } });

  // The refusal of CEF is not the answer for the page.
  addEventListener("pointerlockerror", (e) => { if (e.isTrusted) e.stopImmediatePropagation(); }, true);
  for (const type of ["pointerdown", "pointerup"]) addEventListener(type, (e) => { if (e.isTrusted) last = e; }, { capture: true, passive: true });
  // While the page holds the mouse, its element gets all presses, not what lies under the hidden pointer. A `wheel` listener makes scrolling slow, so none stays after that.
  function listen() {
    presses = new AbortController();
    for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "auxclick", "dblclick", "contextmenu", "wheel"]) addEventListener(type, (e) => {
      if (!e.isTrusted) return;
      if (type === "contextmenu") e.preventDefault();
      if (e.composedPath()[0] === held) return;
      e.stopImmediatePropagation();
      // A stopped `pointerdown` would also stop the `mousedown` after it.
      if (!held.dispatchEvent(new e.constructor(type, e)) || !type.startsWith("pointer")) e.preventDefault();
    }, { capture: true, passive: false, signal: presses.signal });
  }
})();
