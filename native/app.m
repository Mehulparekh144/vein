// The application: shortcuts, the event queue to Blood, and the start, message pump and stop of Chromium.
#import "vein.h"
#include <crt_externs.h>
#include <dlfcn.h>
#include <stdatomic.h>
#include <unistd.h>
#include "include/capi/cef_app_capi.h"
#include "include/cef_api_hash.h"
#include "include/cef_application_mac.h"

typedef struct { uint32_t kind, flag; uint64_t tab; uint32_t len, pad; } VeinEvent;

static NSMutableArray<NSArray *> *g_events;
static NSSet<NSString *> *g_chords;
NSView *g_host;
CGFloat g_left;
bool g_ready;
static bool g_quit, g_hold, g_record;
static int g_keys;
static int g_pipe[2] = {-1, -1};

static __typeof__(&cef_initialize) p_initialize;
static __typeof__(&cef_shutdown) p_shutdown;
static __typeof__(&cef_do_message_loop_work) p_work;
__typeof__(&cef_browser_host_create_browser_sync) p_create;
__typeof__(&cef_request_context_create_context) p_context;
__typeof__(&cef_string_userfree_utf16_free) p_free;
__typeof__(&cef_string_list_value) p_list_value;

void push(uint32_t kind, uint64_t tab, uint32_t flag, NSString *text) {
    // A page can make addresses without end. Blood must get the start: without it, the tab would keep the address of the page before.
    if (text.length > 1 << 16) text = [text substringToIndex:[text rangeOfComposedCharacterSequenceAtIndex:1 << 16].location];
    static int test = -1;
    if (test < 0) test = getenv("VEIN_TEST") != NULL;
    if (test) { printf("event %u %llu %u %s\n", kind, tab, flag, [text stringByReplacingOccurrencesOfString:@"\n" withString:@" "].UTF8String ?: ""); fflush(stdout); }
    [g_events addObject:@[@(kind), @(tab), @(flag), text ?: @""]];
    if (g_events.count == 1) (void)write(g_pipe[1], "x", 1);
}

// ---- Shortcuts. This sees each key before the page or the Blood UI does.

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

@interface VeinApp : NSApplication <CefAppProtocol>
@property (getter=isHandlingSendEvent) BOOL handlingSendEvent;
@end
@implementation VeinApp
- (void)sendEvent:(NSEvent *)e {
    BOOL was = self.handlingSendEvent;
    self.handlingSendEvent = YES;
    [super sendEvent:e];
    self.handlingSendEvent = was;
}
- (NSEvent *)nextEventMatchingMask:(NSEventMask)mask untilDate:(NSDate *)until inMode:(NSRunLoopMode)mode dequeue:(BOOL)take {
    // Shortcuts reach Blood by the pipe and typed text by the window. Text must not pass a shortcut that opens a field.
    // The Blood UI takes 64 events a turn and loses text after that (a text expander does this), so pass a few keys a turn.
    if (g_hold || g_keys >= 12) mask &= ~(NSEventMaskKeyDown | NSEventMaskKeyUp);
    NSEvent *e = [super nextEventMatchingMask:mask untilDate:until inMode:mode dequeue:take];
    // The empty event starts the next turn. Without it, the rest of the text waits for the next key press.
    if (take && (e.type == NSEventTypeKeyDown || e.type == NSEventTypeKeyUp) && ++g_keys == 12) push(0, 0, 0, nil);
    if (!take || e.type != NSEventTypeKeyDown) return e;
    NSString *chord = chord_of(e);
    if (!recorded(e, chord)) {
        if (e.window != g_host.window || !chord || ![g_chords containsObject:chord]) return e;
        push(EV_KEY, 0, e.isARepeat, chord);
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
static void CEF_CALLBACK on_arguments(cef_app_t *s, const cef_string_t *process, cef_command_line_t *line) {
    // Else Chromium wants to ask for passwords in a window of its own, which Vein does not have. See sheet.m.
    NSData *d = utf16(@"disable-chrome-login-prompt");
    cef_string_t name = cstr(d);
    line->append_switch(line, &name);
    REL(line);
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
    p_free = dlsym(lib, "cef_string_userfree_utf16_free");
    p_list_value = dlsym(lib, "cef_string_list_value");
    if (!hash || !p_initialize || !p_shutdown || !p_work || !p_create || !p_context || !p_free || !p_list_value) return -1;
    if (strcmp(hash(CEF_API_VERSION, 0), CEF_API_HASH_PLATFORM) != 0) { fprintf(stderr, "vein: wrong CEF version\n"); return -1; }

    [VeinApp sharedApplication];
    if (getenv("VEIN_TEST")) vein_background();
    g_events = [NSMutableArray new];
    if (pipe(g_pipe) != 0) return -1;
    return g_pipe[0];
}

/// Ends a turn of the UI loop. Keys flow again once Blood has taken the shortcut.
void vein_turn(void) { g_keys = 0; if (g_events.count == 0) g_hold = false; }

/// Starts Chromium and puts its container in the window. 0 = failed.
int32_t vein_start(const uint8_t *dir, size_t n, float left) {
    POOL;
    double shown = NSDate.date.timeIntervalSince1970;
    NSWindow *win = nil;
    for (NSWindow *w in NSApp.windows) if (w.isVisible && w.canBecomeMainWindow) win = w;
    if (!win) return 0;

    icon_dir([[utf8(dir, n) stringByDeletingLastPathComponent] stringByAppendingPathComponent:@"Icons"]);
    NSData *data = utf16(utf8(dir, n)), *name = utf16(@"Vein Safe Storage"), *who = utf16(@"Vein");
    cef_settings_t s = {.size = sizeof s, .external_message_pump = 1, .persist_session_cookies = 1, .log_severity = LOGSEVERITY_ERROR};
    s.root_cache_path = s.cache_path = cstr(data);
    s.keychain_service_name = cstr(name);
    s.keychain_account_name = cstr(who);
    cef_main_args_t args = {*_NSGetArgc(), *_NSGetArgv()};
    if (!p_initialize(&args, &s, &g_app, NULL)) return 0;

    g_host = [[NSView alloc] initWithFrame:NSMakeRect(0, 0, 100, 100)];
    g_host.wantsLayer = YES;
    g_host.layer.masksToBounds = YES;
    g_host.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    g_host.hidden = YES;
    [win.contentView addSubview:g_host];
    g_left = left;
    layout();
    g_ready = true;
    menu_bar();
    window_rules(win, [[utf8(dir, n) stringByDeletingLastPathComponent] stringByAppendingPathComponent:@"window.json"]);
    on_schedule(NULL, 0);
    watch_updates();
    if (getenv("VEIN_TEST")) vein_drive(win, shown);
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
void vein_chords(const uint8_t *p, size_t n) { POOL; g_chords = [NSSet setWithArray:[utf8(p, n) componentsSeparatedByString:@"\n"]]; }
void vein_record(int32_t on) { g_record = on; }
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

/// Closes all pages, then Chromium. Cookies reach the disk only when this finishes.
void vein_stop(void) {
    POOL;
    if (!g_ready) return;
    drop_all();
    NSDate *limit = [NSDate dateWithTimeIntervalSinceNow:3];
    while (g_live > 0 && limit.timeIntervalSinceNow > 0) {
        @autoreleasepool { [NSRunLoop.mainRunLoop runMode:NSDefaultRunLoopMode beforeDate:[NSDate dateWithTimeIntervalSinceNow:0.005]]; pump(); }
    }
    g_quit = true;
    if (g_live > 0) { fprintf(stderr, "vein: %d pages did not close\n", g_live); return; }
    p_shutdown();
}
