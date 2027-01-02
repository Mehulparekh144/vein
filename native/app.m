// The application: shortcuts, the event queue to Blood, and the start, message pump and stop of Chromium.
#import "vein.h"
#include <crt_externs.h>
#include <dlfcn.h>
#include <objc/runtime.h>
#include <stdatomic.h>
#include <unistd.h>
#include "include/capi/cef_app_capi.h"
#include "include/capi/views/cef_browser_view_capi.h"
#include "include/capi/views/cef_window_capi.h"
#include "include/cef_api_hash.h"
#include "include/cef_application_mac.h"

typedef struct { uint32_t kind, flag; uint64_t tab; uint32_t len, pad; } VeinEvent;

static NSMutableArray<NSArray *> *g_events;
static NSSet<NSString *> *g_chords;
NSView *g_host;
@interface Pages : NSView
@end
@implementation Pages
/// The space between two pages belongs to the Blood UI.
- (NSView *)hitTest:(NSPoint)p { NSView *v = [super hitTest:p]; return v == self ? nil : v; }
- (void)resizeSubviewsWithOldSize:(NSSize)old { place_pages(); }
@end
CGFloat g_left;
NSString *g_root, *g_library;
bool g_ready;
static bool g_quit, g_hold, g_record, g_switching;
static int g_keys;
static int g_pipe[2] = {-1, -1};

static __typeof__(&cef_initialize) p_initialize;
static __typeof__(&cef_shutdown) p_shutdown;
static __typeof__(&cef_do_message_loop_work) p_work;
static __typeof__(&cef_request_context_get_global_context) p_global;
static __typeof__(&cef_value_create) p_value;
__typeof__(&cef_browser_host_create_browser_sync) p_create;
__typeof__(&cef_request_context_create_context) p_context;
__typeof__(&cef_string_userfree_utf16_free) p_free;
__typeof__(&cef_string_list_value) p_list_value;
__typeof__(&cef_string_list_alloc) p_list_new;
__typeof__(&cef_string_list_append) p_list_add;
__typeof__(&cef_string_list_free) p_list_free;
__typeof__(&cef_browser_view_create) p_view;
__typeof__(&cef_window_create_top_level) p_window;

/// The tests drive Vein through its input. Only a test copy can do that: another program must not drive the browser of the user.
bool testing(void) {
    static int on = -1;
    if (on < 0) on = getenv("VEIN_TEST") && NSBundle.mainBundle.infoDictionary[@"VeinTest"];
    return on;
}

void push(uint32_t kind, uint64_t tab, uint32_t flag, NSString *text) {
    // A page can make addresses without end. Blood must get the start: without it, the tab would keep the address of the page before.
    if (text.length > 1 << 16) text = [text substringToIndex:[text rangeOfComposedCharacterSequenceAtIndex:1 << 16].location];
    if (testing()) { printf("event %u %llu %u %s\n", kind, tab, flag, [text stringByReplacingOccurrencesOfString:@"\n" withString:@" "].UTF8String ?: ""); fflush(stdout); }
    [g_events addObject:@[@(kind), @(tab), @(flag), text ?: @""]];
    if (g_events.count == 1) (void)write(g_pipe[1], "x", 1);
    if (kind == EV_TITLE) stir();
    if (kind == EV_ACTION) g_hold = true; // It can go to another tab, and the next key belongs there.
}

// ---- Shortcuts. This sees each key before the page or the Blood UI does. The page with the keyboard gets most shortcuts first, as in Chrome.

static NSString *chord_of(NSEvent *e) {
    static NSDictionary *names;
    if (!names) names = @{@48: @"tab", @36: @"return", @53: @"escape", @49: @"space", @51: @"delete",
                          @123: @"left", @124: @"right", @125: @"down", @126: @"up"};
    NSEventModifierFlags m = e.modifierFlags;
    if (!(m & (NSEventModifierFlagCommand | NSEventModifierFlagControl | NSEventModifierFlagOption))) return nil;
    NSString *key = names[@(e.keyCode)] ?: [e charactersByApplyingModifiers:0].lowercaseString;
    // The binds file cannot hold these: "+" is between the parts, and F keys and the keypad Enter have no visible character.
    unichar c = key.length ? [key characterAtIndex:0] : 0;
    if (c <= ' ' || c == '+' || c == 0x7F || (c >= 0xF700 && c <= 0xF8FF)) return nil;
    return [NSString stringWithFormat:@"%@%@%@%@%@", m & NSEventModifierFlagCommand ? @"cmd+" : @"",
            m & NSEventModifierFlagControl ? @"ctrl+" : @"", m & NSEventModifierFlagOption ? @"alt+" : @"",
            m & NSEventModifierFlagShift ? @"shift+" : @"", key];
}

/// Takes the key when the user records a shortcut. It comes before the menu bar, the page and all other shortcuts.
static bool recorded(NSEvent *e, NSString *chord) {
    static NSInteger last = -1; // The user can hold the recorded key. Its repeats must do nothing.
    if (e.isARepeat && e.keyCode == last) return true;
    last = -1;
    bool special = e.modifierFlags & (NSEventModifierFlagCommand | NSEventModifierFlagControl | NSEventModifierFlagOption);
    if (!g_record || (!special && e.keyCode != 53)) return false;
    last = e.keyCode;
    if (chord || !special) { g_record = false; push(EV_CHORD, 0, 0, chord); }
    return true;
}

static NSEvent *g_asked; // the shortcut that the page has now. All other keys wait, because it can open a field for them.

enum { NOBODY, PAGE, PAGE_FIELD, VEIN }; // who gets a shortcut first. PAGE_FIELD = the page, and then Vein opens a field.
static int owner(NSString *chord) {
    int who = !chord ? NOBODY : [g_chords containsObject:chord] ? PAGE : [g_chords containsObject:[@"?" stringByAppendingString:chord]] ? PAGE_FIELD
         : [g_chords containsObject:[@"!" stringByAppendingString:chord]] ? VEIN : NOBODY;
    // Option can start a letter in a text field (Option+E, a dead key), and Chromium tells nothing then. The page gets only shortcuts with Command or Control.
    return who && [chord hasPrefix:@"alt+"] ? VEIN : who;
}
/// A modifier key comes here too, and AppKit throws when somebody asks it for its characters.
bool chord_asks(NSEvent *e) {
    if ((e.type != NSEventTypeKeyDown && e.type != NSEventTypeKeyUp) || e.window != g_host.window) return false;
    int who = owner(chord_of(e));
    return who == PAGE || who == PAGE_FIELD;
}

/// The page did not use this shortcut, so Vein runs it. A page that answers late can have lost the keyboard: then it is `old` and nothing runs.
void chord_unused(NSEvent *e, bool old) {
    if (e == g_asked) g_asked = nil;
    push(old ? 0 : EV_KEY, 0, e.isARepeat, chord_of(e));
    g_hold = true;
}

/// The page has the keyboard, and Vein will hear when it does not use a key. Chromium shows a page up to 1 s late after the window came to the front (each command of the menu bar does that), and tells nothing before.
static bool page_can_answer(void) {
    NSView *page = (NSView *)g_host.window.firstResponder;
    if (g_switching || vein_typing() != 1 || page.hiddenOrHasHiddenAncestor) return false;
    // An input method that has a word in work can take the key, and then Chromium tells nothing.
    return ![page respondsToSelector:@selector(hasMarkedText)] || ![(id<NSTextInputClient>)page hasMarkedText];
}

/// Chromium tells only about the keys that the page did not use, so the wait for an answer needs an end.
static void await_page(NSEvent *e, bool field) {
    // A held key must not get slower, and its first press made the text wait already.
    if (e.isARepeat) return;
    g_asked = e;
    // The text after a shortcut that opens a field belongs there, so a busy page gets more time.
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (field ? 300 : 50) * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
        if (g_asked != e) return;
        g_asked = nil;
        push(0, 0, 0, nil); // The next turn takes the keys that waited.
    });
}

/// macOS has editing commands for some chords, for example ctrl+K. In a text field Chromium would do them in place of the shortcut, and tell nothing.
static bool g_asking;
static void no_commands(void) {
    Class page = NSClassFromString(@"RenderWidgetHostViewCocoa");
    SEL name = @selector(doCommandBySelector:);
    void (*was)(id, SEL, SEL) = (void *)class_getMethodImplementation(page, name);
    class_replaceMethod(page, name, imp_implementationWithBlock(^(id v, SEL what) { if (!g_asking) was(v, name, what); }), "v@::");
}

@interface VeinApp : NSApplication <CefAppProtocol>
@property (getter=isHandlingSendEvent) BOOL handlingSendEvent;
@end
@implementation VeinApp
/// Gives a key to the page with the keyboard, as AppKit does. The Blood UI and the menu bar do not see it before the page.
- (BOOL)page:(NSEvent *)e {
    NSResponder *page = e.window.firstResponder;
    BOOL was = self.handlingSendEvent;
    self.handlingSendEvent = YES;
    g_asking = true;
    BOOL took = [page performKeyEquivalent:e];
    g_asking = false;
    self.handlingSendEvent = was;
    return took;
}
- (void)sendEvent:(NSEvent *)e {
    if (pointer_moves(e)) return;
    BOOL was = self.handlingSendEvent;
    self.handlingSendEvent = YES;
    [super sendEvent:e];
    self.handlingSendEvent = was;
}
- (NSEvent *)nextEventMatchingMask:(NSEventMask)mask untilDate:(NSDate *)until inMode:(NSRunLoopMode)mode dequeue:(BOOL)take {
    // Shortcuts reach Blood by the pipe and typed text by the window. Text must not pass a shortcut that opens a field.
    // The Blood UI takes 64 events a turn and loses text after that (a text expander does this), so pass a few keys a turn.
    // A dialog that runs its own loop (print) gets no turn of Blood, so it takes all keys.
    if ((g_hold || g_asked || g_keys >= 12) && ![mode isEqual:NSModalPanelRunLoopMode]) mask &= ~(NSEventMaskKeyDown | NSEventMaskKeyUp | NSEventMaskFlagsChanged);
    NSEvent *e = [super nextEventMatchingMask:mask untilDate:until inMode:mode dequeue:take];
    // The empty event starts the next turn. Without it, the rest of the text waits for the next key press.
    if (take && (e.type == NSEventTypeKeyDown || e.type == NSEventTypeKeyUp) && ++g_keys == 12) push(0, 0, 0, nil);
    NSEventModifierFlags held = NSEventModifierFlagCommand | NSEventModifierFlagControl | NSEventModifierFlagOption;
    if (take && g_switching && e.type == NSEventTypeFlagsChanged && !(e.modifierFlags & held)) { g_switching = false; push(EV_SWITCH, 0, 0, nil); }
    bool ended = take && popup_ends(e);
    // Blood keeps this event from the main window, so it goes on from here, also to the input method. Loops in other modes send it on themselves.
    // For another window (popup, web app, DevTools), Blood sends it on too.
    if (take && e.type == NSEventTypeFlagsChanged && [mode isEqual:NSDefaultRunLoopMode] && (e.window ?: self.keyWindow) == g_host.window && vein_typing())
        [self sendEvent:e];
    if (!take || e.type != NSEventTypeKeyDown) return e;
    NSString *chord = chord_of(e);
    if (g_switching && e.keyCode == 53) push(EV_SWITCH, 0, 1, nil);
    else if (!ended && !recorded(e, chord)) {
        if (e.window != g_host.window || !chord) return e;
        int who = owner(chord);
        NSString *command = who ? nil : ext_command(chord);
        if (command) { if (!e.isARepeat) push(EV_EXT, 0, 9, command); }
        else if (!who) return e;
        else if (who != VEIN && page_can_answer()) {
            await_page(e, who == PAGE_FIELD);
            if (![self page:e]) chord_unused(e, false);
        } else push(EV_KEY, 0, e.isARepeat, chord);
    }
    // Without an event, no turn comes that ends the hold.
    g_hold = g_events.count > 0;
    return [NSEvent otherEventWithType:NSEventTypeApplicationDefined location:NSZeroPoint modifierFlags:0
                             timestamp:0 windowNumber:0 context:nil subtype:0 data1:0 data2:0];
}
@end

// ---- Message pump. CEF asks for work; the Blood loop runs the main queue while it waits.

static void pump(void) {
    static bool busy, again;
    if (busy) { again = true; return; }
    busy = true;
    do { again = false; p_work(); } while (again);
    busy = false;
}
static _Atomic uint64_t g_turn;
static void CEF_CALLBACK on_schedule(cef_browser_process_handler_t *s, int64_t ms) {
    uint64_t turn = ++g_turn;
    // CEF can need work that it does not announce, so no wait is longer than 1/30 s.
    int64_t wait = ms < 0 ? 0 : MIN(ms, 33);
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, wait * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
        if (g_quit) return;
        if (turn == g_turn || wait == 0) pump();
        if (turn == g_turn) on_schedule(NULL, 33);
    });
}
/// A second copy of Vein with the same profile stops at its start. Without this, Chromium opens a window of its own here.
static int CEF_CALLBACK on_second(cef_browser_process_handler_t *s, cef_command_line_t *line, const cef_string_t *dir) {
    REL(line);
    [NSApp activate];
    [g_host.window makeKeyAndOrderFront:nil];
    return 1;
}
static cef_browser_process_handler_t g_proc = {.base = BASE(cef_browser_process_handler_t), .on_schedule_message_pump_work = on_schedule, .on_already_running_app_relaunch = on_second};
/// Parts of Chromium that Vein turns off. The first ones send the names of form fields, the time or an account check to Google.
static NSString *const QUIET = @"AutofillServerCommunication,AimServerEligibilityEnabled,AimServerRequestOnStartupEnabled,NetworkTimeServiceQuerying"
    // The sign-in prompt of Chromium (FedCM) and `navigator.install()` need a window of Chrome. Vein has none, and Chromium crashes there.
    ",FedCm,WebAppInstallation,InstallElement"
    // The question before a site without HTTPS: as a dialog it never comes, for the same reason. Without the dialog it is a full page.
    ",HttpsFirstDialogUi";

static void CEF_CALLBACK on_arguments(cef_app_t *s, const cef_string_t *process, cef_command_line_t *line) {
    // Else Chromium wants to ask for passwords in a window of its own, which Vein does not have. See sheet.m.
    NSData *d = utf16(@"disable-chrome-login-prompt");
    cef_string_t name = cstr(d);
    line->append_switch(line, &name);
    d = utf16(@"disable-features");
    name = cstr(d);
    // CEF turns off some features too.
    NSString *more = take(line->get_switch_value(line, &name));
    NSData *all = utf16(more.length ? [NSString stringWithFormat:@"%@,%@", more, QUIET] : QUIET);
    cef_string_t value = cstr(all);
    line->append_switch_with_value(line, &name, &value);
    // Chromium takes up to 1,280 MB for the cache of each profile.
    d = utf16(@"disk-cache-size");
    name = cstr(d);
    all = utf16(@"262144000");
    value = cstr(all);
    line->append_switch_with_value(line, &name, &value);
    // The helper and the Media Player are parts of Vein, so each start takes them from the app.
    d = utf16(@"load-extension");
    name = cstr(d);
    all = utf16([helper_dir() stringByAppendingFormat:@",%@/player", NSBundle.mainBundle.resourcePath]);
    value = cstr(all);
    line->append_switch_with_value(line, &name, &value);
    REL(line);
}

/// Chromium keeps what the user types in forms, and asks Google about passwords. Vein has no window for either.
void quiet_forms(cef_request_context_t *c) {
    for (NSString *what in @[@"autofill.profile_enabled", @"autofill.credit_card_enabled", @"credentials_enable_service", @"profile.password_manager_leak_detection"]) {
        cef_value_t *no = p_value();
        no->set_bool(no, 0);
        NSData *d = utf16(what);
        cef_string_t name = cstr(d), why = {0};
        if (!c->base.set_preference(&c->base, &name, no, &why)) fprintf(stderr, "vein: %s: %s\n", what.UTF8String, str(&why).UTF8String);
        if (why.dtor) why.dtor(why.str);
    }
}
static cef_browser_process_handler_t *CEF_CALLBACK get_proc(cef_app_t *s) { return &g_proc; }
static cef_app_t g_app = {.base = BASE(cef_app_t), .get_browser_process_handler = get_proc, .on_before_command_line_processing = on_arguments};

// ---- Called from Blood

/// Loads Chromium and creates the application object. Call this before the UI opens a window.
/// Returns the wake-up descriptor, or -1.
int32_t vein_init(void) {
    POOL;
    // Chromium replaces the memory allocator while it loads. A thread that frees memory at that moment crashes,
    // so load it first: the window animation already runs on a second thread.
    NSString *fw = [NSBundle.mainBundle.privateFrameworksPath stringByAppendingPathComponent:@"Chromium Embedded Framework.framework"];
    void *lib = dlopen([fw stringByAppendingPathComponent:@"Chromium Embedded Framework"].fileSystemRepresentation, RTLD_LAZY | RTLD_LOCAL | RTLD_FIRST);
    if (!lib) { fprintf(stderr, "vein: %s\n", dlerror()); return -1; }
    __typeof__(&cef_api_hash) hash = dlsym(lib, "cef_api_hash");
    p_initialize = dlsym(lib, "cef_initialize");
    p_shutdown = dlsym(lib, "cef_shutdown");
    p_work = dlsym(lib, "cef_do_message_loop_work");
    p_create = dlsym(lib, "cef_browser_host_create_browser_sync");
    p_context = dlsym(lib, "cef_request_context_create_context");
    p_global = dlsym(lib, "cef_request_context_get_global_context");
    p_value = dlsym(lib, "cef_value_create");
    p_free = dlsym(lib, "cef_string_userfree_utf16_free");
    p_list_value = dlsym(lib, "cef_string_list_value");
    p_list_new = dlsym(lib, "cef_string_list_alloc");
    p_list_add = dlsym(lib, "cef_string_list_append");
    p_list_free = dlsym(lib, "cef_string_list_free");
    p_view = dlsym(lib, "cef_browser_view_create");
    p_window = dlsym(lib, "cef_window_create_top_level");
    if (!hash || !p_initialize || !p_shutdown || !p_work || !p_create || !p_context || !p_global || !p_value || !p_free || !p_list_value || !p_list_new || !p_list_add || !p_list_free || !p_view || !p_window) return -1;
    if (strcmp(hash(CEF_API_VERSION, 0), CEF_API_HASH_PLATFORM) != 0) { fprintf(stderr, "vein: wrong CEF version\n"); return -1; }

    [VeinApp sharedApplication];
    if (testing()) vein_background();
    g_events = [NSMutableArray new];
    if (pipe(g_pipe) != 0) return -1;
    return g_pipe[0];
}

/// Ends a turn of the UI loop. Keys flow again once Blood has taken the shortcut.
void vein_turn(void) { g_keys = 0; if (g_events.count == 0) g_hold = false; }

static NSString *without_links(NSString *path) {
    char *real = realpath(path.fileSystemRepresentation, NULL);
    NSString *p = real ? @(real) : path;
    free(real);
    return p;
}

/// Starts Chromium and puts its container in the window. 0 = failed.
int32_t vein_start(const uint8_t *dir, size_t n, float left) {
    POOL;
    double shown = NSDate.date.timeIntervalSince1970;
    NSWindow *win = nil;
    for (NSWindow *w in NSApp.windows) if (w.isVisible && w.canBecomeMainWindow) win = w;
    if (!win) return 0;

    // Chromium makes a profile only in this folder, and it compares paths without links.
    [NSFileManager.defaultManager createDirectoryAtPath:utf8(dir, n) withIntermediateDirectories:YES attributes:nil error:nil];
    g_root = without_links(utf8(dir, n));
    g_library = without_links(utf8(dir, n).stringByDeletingLastPathComponent);
    icon_dir([g_library stringByAppendingPathComponent:@"Icons"]);
    NSData *data = utf16(g_root), *name = utf16(@"Vein Safe Storage"), *who = utf16(@"Vein");
    cef_settings_t s = {.size = sizeof s, .external_message_pump = 1, .persist_session_cookies = 1, .log_severity = LOGSEVERITY_ERROR};
    // An argument can open the pages of the user to other programs, for example `--remote-debugging-port`.
    s.command_line_args_disabled = !testing();
    s.root_cache_path = s.cache_path = cstr(data);
    s.keychain_service_name = cstr(name);
    s.keychain_account_name = cstr(who);
    ext_start();
    cef_main_args_t args = {*_NSGetArgc(), *_NSGetArgv()};
    if (!p_initialize(&args, &s, &g_app, NULL)) return 0;
    cef_request_context_t *first = p_global();
    quiet_forms(first);
    no_commands();
    REL(&first->base);

    g_host = [[Pages alloc] initWithFrame:NSMakeRect(0, 0, 100, 100)];
    g_host.wantsLayer = YES;
    g_host.layer.masksToBounds = YES;
    g_host.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    g_host.hidden = YES;
    [win.contentView addSubview:g_host];
    g_left = left;
    layout();
    g_ready = true;
    menu_bar();
    window_rules(win, [g_library stringByAppendingPathComponent:@"window.json"]);
    on_schedule(NULL, 0);
    watch_updates();
    report_crash();
    static dispatch_source_t low;
    low = dispatch_source_create(DISPATCH_SOURCE_TYPE_MEMORYPRESSURE, 0, DISPATCH_MEMORYPRESSURE_WARN | DISPATCH_MEMORYPRESSURE_CRITICAL, dispatch_get_main_queue());
    dispatch_source_set_event_handler(low, ^{ push(EV_MEMORY, 0, 1800, nil); });
    dispatch_resume(low);
    if (testing()) vein_drive(win, shown);
    return 1;
}

/// 0 = no event, 1 = the next event, 2 = its text needs a buffer of `len`.
int32_t vein_poll(VeinEvent *ev, uint8_t *buf, size_t cap) {
    POOL;
    if (g_events.count == 0) return 0;
    NSArray *e = g_events[0];
    NSData *text = [e[3] dataUsingEncoding:NSUTF8StringEncoding];
    if (text.length > cap) { ev->len = (uint32_t)text.length; return 2; }
    if (g_events.count == 1) { char c; (void)read(g_pipe[0], &c, 1); }
    [g_events removeObjectAtIndex:0];
    *ev = (VeinEvent){[e[0] unsignedIntValue], [e[2] unsignedIntValue], [e[1] unsignedLongLongValue], (uint32_t)text.length, 0};
    memcpy(buf, text.bytes, ev->len);
    return 1;
}

void vein_layout(float left, float seconds) { POOL; g_left = left; if (g_ready) slide(seconds); }
/// One shortcut in each line. `!` in front = the page never gets it, `?` = it opens a field.
void vein_chords(const uint8_t *p, size_t n) { POOL; g_chords = [NSSet setWithArray:[utf8(p, n) componentsSeparatedByString:@"\n"]]; }
void vein_record(int32_t on) { g_record = on; }
void vein_switching(int32_t on) { g_switching = on; }
void copy_text(NSString *text) {
    [NSPasteboard.generalPasteboard clearContents];
    [NSPasteboard.generalPasteboard setString:text forType:NSPasteboardTypeString];
}
void vein_copy(const uint8_t *p, size_t n) { POOL; copy_text(utf8(p, n)); }
void vein_edit(const uint8_t *p, size_t n) {
    POOL;
    // The binds file has no extension, so macOS has no default application for it.
    NSURL *app = [NSWorkspace.sharedWorkspace URLForApplicationWithBundleIdentifier:@"com.apple.TextEdit"];
    if (app) [NSWorkspace.sharedWorkspace openURLs:@[[NSURL fileURLWithPath:utf8(p, n)]] withApplicationAtURL:app
                                     configuration:[NSWorkspaceOpenConfiguration configuration] completionHandler:nil];
}

void vein_sure(uint64_t ident, const uint8_t *p, size_t n) { POOL; sure(utf8(p, n), ^{ push(EV_SURE, ident, 0, nil); }); }

/// The text is "question, text, button" with tab characters between them.
void sure(NSString *text, void (^yes)(void)) {
    NSArray<NSString *> *f = [text componentsSeparatedByString:@"\t"];
    NSAlert *a = [NSAlert new];
    a.messageText = f[0];
    a.informativeText = f[1];
    [a addButtonWithTitle:f[2]].hasDestructiveAction = YES;
    a.buttons[0].keyEquivalent = @""; // Return must not start this.
    [a addButtonWithTitle:@"Cancel"].keyEquivalent = @"\e";
    [a beginSheetModalForWindow:g_host.window completionHandler:^(NSModalResponse r) { if (r == NSAlertFirstButtonReturn) yes(); }];
}

/// Quits: the files of the pages can go only when Chromium does not use them. `vein_stop` tells that they must go.
static bool g_clear;
void vein_clear(void) { g_clear = true; dispatch_async(dispatch_get_main_queue(), ^{ [NSApp terminate:nil]; }); }

/// Closes all pages, then Chromium. Cookies reach the disk only when this finishes. 1 = the user wants to clear the data.
int32_t vein_stop(void) {
    POOL;
    if (!g_ready) return 0;
    // A page ends only when nobody holds its view, so the pool of this function must not get it.
    @autoreleasepool { drop_all(); }
    NSDate *limit = [NSDate dateWithTimeIntervalSinceNow:3];
    while (g_live > 0 && limit.timeIntervalSinceNow > 0) {
        @autoreleasepool { [NSRunLoop.mainRunLoop runMode:NSDefaultRunLoopMode beforeDate:[NSDate dateWithTimeIntervalSinceNow:0.005]]; pump(); }
    }
    g_quit = true;
    if (g_live > 0) { fprintf(stderr, "vein: %d pages did not close\n", g_live); return g_clear; }
    drop_homes();
    p_shutdown();
    return g_clear;
}
