// The tabs of Vein for the extensions. A page of the helper extension in `assets/helper` takes their questions, Blood answers, and this file stands between them.
#import "vein.h"

#define PAGE @"chrome-extension://" HELPER "/page.html"

static NSMutableDictionary<NSNumber *, NSValue *> *g_helpers;  // the page of each profile
static NSMutableDictionary<NSNumber *, NSString *> *g_targets; // what the DevTools call each page, by CEF identifier. "" = asked
static NSMutableDictionary<NSNumber *, NSValue *> *g_asked;
static NSMutableArray<bool (^)(void)> *g_waiting;              // answers that need the name of a page. True = done
__attribute__((constructor)) static void start(void) { g_helpers = [NSMutableDictionary new]; g_targets = [NSMutableDictionary new]; g_asked = [NSMutableDictionary new]; g_waiting = [NSMutableArray new]; }

static NSString *resource(NSString *name) { return [NSBundle.mainBundle.resourcePath stringByAppendingPathComponent:name]; }
NSString *helper_dir(void) { return resource(@"helper"); }

/// Gives an extension the file with the tab functions of this Vein.
void tabs_file(NSString *dir) {
    NSString *to = [dir stringByAppendingPathComponent:@"vein-tabs.js"];
    NSData *d = [NSData dataWithContentsOfFile:resource(@"vein-tabs.js")];
    if (d && ![d isEqual:[NSData dataWithContentsOfFile:to]]) [d writeToFile:to atomically:YES];
}

/// Opens the page that answers the extensions of a profile.
void vein_helper(uint64_t home) {
    POOL;
    cef_request_context_t *c;
    if (g_helpers[@(home)] || !g_ready || !context_of(home, &c)) return;
    NSView *box = [[NSView alloc] initWithFrame:NSMakeRect(0, 0, 1, 1)];
    box.hidden = YES;
    [g_host.superview addSubview:box];
    cef_browser_t *b = popup_page(box, PAGE, home);
    if (b) g_helpers[@(home)] = [NSValue valueWithPointer:b]; else [box removeFromSuperview];
}

static NSNumber *home_with(cef_browser_t *b) {
    for (NSNumber *k in g_helpers) { cef_browser_t *x = g_helpers[k].pointerValue; if (x->get_identifier(x) == b->get_identifier(b)) return k; }
    return nil;
}

static void send_ready(void) { for (bool (^f)(void) in g_waiting.copy) if (f()) [g_waiting removeObject:f]; }

static void tell(cef_browser_t *b, NSString *js) {
    cef_frame_t *f = b ? b->get_main_frame(b) : NULL;
    if (!f) return;
    NSData *d = utf16(js);
    cef_string_t code = cstr(d), none = {0};
    f->execute_java_script(f, &code, &none, 0);
    REL(f);
}

/// Something changed in the tabs. The helper finds what it was and tells the extensions.
void stir(void) {
    static bool soon;
    if (soon || !g_helpers.count) return;
    soon = true;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 100 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{ soon = false; for (NSValue *b in g_helpers.allValues) tell(b.pointerValue, @"stir()"); });
}

/// The user clicked the button of an extension, or pressed one of its shortcuts. `p` = "id", or "id\tcommand".
void vein_clicked(uint64_t home, const uint8_t *p, size_t n) {
    POOL;
    NSData *who = [NSJSONSerialization dataWithJSONObject:[utf8(p, n) componentsSeparatedByString:@"\t"] options:0 error:nil];
    tell(g_helpers[@(home)].pointerValue, [NSString stringWithFormat:@"clicked(...%@)", [[NSString alloc] initWithData:who encoding:NSUTF8StringEncoding]]);
}

static NSMutableDictionary<NSNumber *, NSString *> *g_lines; // the lines of the extensions in the right-click menu of each profile, as JSON

/// The lines of each extension by its id. `publish` in the helper says what they have.
NSDictionary<NSString *, NSArray<NSDictionary *> *> *ext_lines(uint64_t home) {
    NSString *all = g_lines[@(home)];
    return all ? [NSJSONSerialization JSONObjectWithData:[all dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil] : nil;
}

/// The user picked a line in the menu of this page. `what` = the extension, the line, the tab and what is below the mouse.
void ext_picked(uint64_t home, NSArray *what) {
    NSData *d = [NSJSONSerialization dataWithJSONObject:what options:0 error:nil];
    tell(g_helpers[@(home)].pointerValue, [NSString stringWithFormat:@"picked(...%@)", [[NSString alloc] initWithData:d encoding:NSUTF8StringEncoding]]);
}

/// The user removed this extension. The helper deletes what it keeps for it.
void ext_forget(uint64_t home, NSString *ident) { tell(g_helpers[@(home)].pointerValue, [NSString stringWithFormat:@"forget('%@')", ident]); }

/// The user pressed a part of a card. `p` = JSON, so it can stand in the code.
void vein_pressed(uint64_t home, const uint8_t *p, size_t n) { POOL; tell(g_helpers[@(home)].pointerValue, [NSString stringWithFormat:@"pressed(%@)", utf8(p, n)]); }

/// The page did not open or it crashed. At its start, Chromium opens pages before it has read its extensions. True = it was the helper.
bool serve_again(cef_browser_t *b) {
    static int tries;
    NSNumber *home = home_with(b);
    if (home && ++tries < 60) dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 250 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{ cef_browser_t *x = g_helpers[home].pointerValue; if (x) load_page(x, PAGE); });
    return home != nil;
}

/// A page is gone.
void serve_forget(cef_browser_t *b) {
    NSNumber *home = home_with(b), *ident = @(b->get_identifier(b));
    if (home) [g_helpers removeObjectForKey:home];
    [g_targets removeObjectForKey:ident];
    dispatch_async(dispatch_get_main_queue(), ^{ send_ready(); });
}

/// An extension can try to move the helper to its own site, and then speak as the helper.
bool serve_moves(cef_browser_t *b, NSString *url) { return home_with(b) && ![url isEqualToString:PAGE]; }

/// The helper asks: "vein 7 {JSON}". With the number 0 it only tells about a card, and with -1 the lines for the right-click menu. No other page can do that. True = it was the helper.
bool serve(cef_browser_t *b, NSString *text) {
    NSNumber *home = home_with(b);
    if (!home) return false;
    cef_frame_t *f = b->get_main_frame(b);
    bool moved = !f || serve_moves(b, take(f->get_url(f)));
    REL(f);
    if (moved) return true;
    NSScanner *in = [NSScanner scannerWithString:text];
    int n;
    if (![in scanString:@"vein" intoString:NULL] || ![in scanInt:&n]) return true;
    if (n < 0) { g_lines = g_lines ?: [NSMutableDictionary new]; g_lines[home] = [text substringFromIndex:in.scanLocation + 1]; }
    else {
        NSString *wish = [text substringFromIndex:in.scanLocation + 1];
        NSDictionary *w = n ? [NSJSONSerialization JSONObjectWithData:[wish dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil] : nil;
        // The popup stays when it shows the tab that is on the screen already.
        if (!is_shown([w[@"tab"] unsignedLongLongValue])) popup_asks(w[@"popup"]);
        push(EV_SERVE, home.unsignedLongLongValue, n, wish);
    }
    return true;
}

static void CEF_CALLBACK on_target(cef_dev_tools_message_observer_t *s, cef_browser_t *b, int ident, int ok, const void *p, size_t n) {
    POOL;
    NSNumber *page = @(b->get_identifier(b));
    REL(b);
    if (ident != 8 || !g_asked[page]) return;
    NSString *name = [NSJSONSerialization JSONObjectWithData:[NSData dataWithBytes:p length:n] options:0 error:nil][@"targetInfo"][@"targetId"];
    if (name) g_targets[page] = name;
    cef_registration_t *r = g_asked[page].pointerValue;
    [g_asked removeObjectForKey:page];
    dispatch_async(dispatch_get_main_queue(), ^{ REL(r); send_ready(); });
}
static cef_dev_tools_message_observer_t g_observer = {.base = BASE(cef_dev_tools_message_observer_t), .on_dev_tools_method_result = on_target};

/// The name of the page of a tab. nil = the tab has no page, "" = the answer comes later.
static NSString *target_of(uint64_t tab) {
    cef_browser_host_t *h = host_of(tab);
    if (!h) return nil;
    cef_browser_t *b = h->get_browser(h);
    NSNumber *ident = @(b->get_identifier(b));
    REL(b);
    if (!g_targets[ident]) {
        g_targets[ident] = @"";
        g_asked[ident] = [NSValue valueWithPointer:h->add_dev_tools_message_observer(h, &g_observer)];
        static const char ask[] = "{\"id\":8,\"method\":\"Target.getTargetInfo\"}";
        h->send_dev_tools_message(h, ask, sizeof ask - 1);
    }
    REL(h);
    return g_targets[ident];
}

/// The answer of Blood to question `n`: {"now", "made", "tabs": [{"tab", ...}]}. Tabs without a page stay out, because Chromium has no number for them.
void vein_served(uint64_t home, uint32_t n, const uint8_t *p, size_t len) {
    POOL;
    NSMutableDictionary *all = [NSJSONSerialization JSONObjectWithData:[NSData dataWithBytes:p length:len] options:NSJSONReadingMutableContainers error:nil];
    bool (^answer)(void) = ^bool {
        NSMutableArray *tabs = [NSMutableArray new];
        for (NSMutableDictionary *t in all[@"tabs"]) {
            NSString *name = target_of([t[@"tab"] unsignedLongLongValue]);
            if (name && !name.length) return false;
            if (name) { t[@"target"] = name; [tabs addObject:t]; }
        }
        NSData *json = [NSJSONSerialization dataWithJSONObject:@{@"now": all[@"now"], @"made": all[@"made"], @"tabs": tabs} options:0 error:nil];
        tell(g_helpers[@(home)].pointerValue, [NSString stringWithFormat:@"heard(%u, %@)", n, [[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding]]);
        return true;
    };
    if (!answer()) [g_waiting addObject:answer];
}
