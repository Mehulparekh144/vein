// The mouse of a game. A page can hold it (Pointer Lock), but CEF has no code for that and refuses each request. So `assets/pointer.js` asks Vein after a refusal, and Vein holds the mouse.
#import "vein.h"

static cef_browser_t *g_holder;
static cef_frame_t *g_frame;     // the part of the page that asked
static bool g_raw;               // without the speed-up of macOS
static NSTimeInterval g_escaped; // when the user took the mouse back

static void tell(cef_frame_t *f, NSString *js) {
    NSData *d = utf16(js);
    cef_string_t code = cstr(d), none = {0};
    f->execute_java_script(f, &code, &none, 0);
}

/// A new page is in this frame.
void pointer_page(cef_frame_t *f) {
    static NSString *js;
    if (!js) js = [NSString stringWithContentsOfFile:[NSBundle.mainBundle.resourcePath stringByAppendingPathComponent:@"pointer.js"] encoding:NSUTF8StringEncoding error:nil];
    tell(f, js);
}

/// A test must not hold the mouse of the user.
// shortcut: a press goes to the thing under the hidden pointer, so put the pointer in the page when users start games with a key and the pointer is outside.
static void hold(bool on) {
    if (testing()) return;
    CGAssociateMouseAndMouseCursorPosition(!on);
    if (on) [NSCursor hide]; else [NSCursor unhide];
}

/// The user has the mouse again. False = no page had it.
bool pointer_free(void) {
    if (!g_holder) return false;
    hold(false);
    tell(g_frame, @"veinPointer('off')");
    REL(g_frame); REL(g_holder);
    g_frame = NULL;
    g_holder = NULL;
    return true;
}
bool pointer_escape(void) { g_escaped = NSProcessInfo.processInfo.systemUptime; return pointer_free(); }
void pointer_forget(int page) { if (g_holder && g_holder->get_identifier(g_holder) == page) pointer_free(); }

/// The page is on the screen and has the keyboard.
static bool may_hold(cef_browser_t *b, cef_frame_t *f) {
    NSWindow *w = window_of(b);
    cef_browser_host_t *h = b->get_host(b);
    NSView *page = w ? (__bridge NSView *)h->get_window_handle(h) : nil, *typing = (NSView *)w.firstResponder;
    REL(h);
    return w.isKeyWindow && !is_hidden(b) && f->is_valid(f) && [typing isKindOfClass:NSView.class] && [typing isDescendantOf:page];
}
void pointer_check(void) { if (g_holder && !may_hold(g_holder, g_frame)) pointer_free(); }

__attribute__((constructor)) static void start(void) {
    [NSNotificationCenter.defaultCenter addObserverForName:NSWindowDidResignKeyNotification object:nil queue:nil usingBlock:^(NSNotification *n) { pointer_free(); }];
}

/// `pointer.js` asks: "vein-pointer on", "raw" or "off". True = it was that.
bool pointer_ask(cef_browser_t *b, NSString *text) {
    if (![text hasPrefix:@"vein-pointer "]) return false;
    if ([text hasSuffix:@"off"]) { pointer_forget(b->get_identifier(b)); return true; }
    cef_frame_t *f = b->get_focused_frame(b);
    if (!f) return true;
    // Each page can write this text, so the rule of Chromium is here again: a click or a key of the user, and a new one after Escape.
    CFTimeInterval ago = MIN(CGEventSourceSecondsSinceLastEventType(kCGEventSourceStateCombinedSessionState, kCGEventLeftMouseDown),
                             CGEventSourceSecondsSinceLastEventType(kCGEventSourceStateCombinedSessionState, kCGEventKeyDown));
    bool asked = testing() || ago < MIN(5, NSProcessInfo.processInfo.systemUptime - g_escaped);
    // A page that nobody sees must not take the mouse from the one that has it.
    if (!asked || !may_hold(b, f)) { tell(f, @"veinPointer('off')"); REL(f); return true; }
    pointer_free();
    ADD(g_holder = b);
    g_frame = f;
    g_raw = [text hasSuffix:@"raw"];
    hold(true);
    tell(g_frame, @"veinPointer('on')");
    tell_user(b, true);
    return true;
}

/// True = the movement went to the page that holds the mouse.
bool pointer_moves(NSEvent *e) {
    pointer_check();
    if (!g_holder || !(NSEventMaskFromType(e.type) & (NSEventMaskMouseMoved | NSEventMaskLeftMouseDragged | NSEventMaskRightMouseDragged | NSEventMaskOtherMouseDragged))) return false;
    double x = g_raw ? CGEventGetIntegerValueField(e.CGEvent, kCGEventUnacceleratedPointerMovementX) : e.deltaX;
    double y = g_raw ? CGEventGetIntegerValueField(e.CGEvent, kCGEventUnacceleratedPointerMovementY) : e.deltaY;
    if (x || y) tell(g_frame, [NSString stringWithFormat:@"veinPointer('move', %g, %g)", x, y]);
    return true;
}
