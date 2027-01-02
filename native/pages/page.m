// Pages: one Chromium browser for each tab, and what Chromium reports about it.
#import "vein.h"
#import <QuartzCore/QuartzCore.h>
#include "include/capi/cef_request_context_handler_capi.h"
#include "include/capi/cef_ssl_status_capi.h"

@interface Page : NSObject
@property cef_browser_t *browser;
@property int ident;
@property (weak) NSView *view;
@property uint32_t blocked, early, proof;
@property NSString *address; // of a page that has no tab yet
@property NSString *app, *scope; // of a page in the window of a web app: the path of its bundle, and the start of all its addresses
@property bool opens, closing;
@property bool typed, records, rests, leaves; // the user typed in a field, the page uses the camera or the microphone, it closes and its tab stays, `vein_leave` waits for it
@property bool guessed; // `typed` comes only from a shortcut that the page has now
@end
@implementation Page
@end

static NSMutableDictionary<NSNumber *, Page *> *g_pages; // by tab
static NSMutableDictionary<NSNumber *, Page *> *g_dying; // by CEF identifier, from the moment that the tab does not need it
static NSMutableDictionary<NSNumber *, Page *> *g_popups; // by CEF identifier. They have a window of their own, or wait for a tab.
static NSMutableDictionary<NSNumber *, NSString *> *g_held; // by tab: its name. See `vein_hold`.
static uint64_t g_shown, g_beside, g_creating; // g_beside = the other page of a split view
static bool g_right;            // g_beside is on the right
static float g_part;            // how much of the width the left page has
static int32_t g_typing;        // 1 = the page got the keyboard last, 0 = the Blood UI
static cef_browser_t *g_full;   // The page in full screen. One at a time.
static __weak NSWindow *g_wide; // The window that Vein made full screen for it.
static cef_request_context_t *g_private; // The private pages share it. It has no folder, so nothing goes to the disk.
int g_live;

void vein_focus(int32_t page);
static uint64_t tab_with(int ident);

static Page *page_with(cef_browser_t *b) {
    NSNumber *ident = @(b->get_identifier(b));
    return g_dying[ident] ?: g_popups[ident] ?: g_pages[@(tab_with(ident.intValue))];
}

/// nil when the page closes. Then its view can be gone, and Chromium still gives the old pointer.
NSWindow *window_of(cef_browser_t *b) {
    if (!b->is_valid(b) || page_with(b).closing) return nil;
    cef_browser_host_t *h = b->get_host(b);
    NSWindow *w = ((__bridge NSView *)h->get_window_handle(h)).window;
    REL(h);
    return w;
}

bool is_shown(uint64_t tab) { return tab && tab == g_shown; }

/// The tab of the page is not on the screen.
bool is_hidden(cef_browser_t *b) { uint64_t tab = tab_of(b); return tab && tab != g_shown && tab != g_beside && tab != g_creating; }

/// Asks the page to leave full screen. The answer is `on_full`.
static void leave_full(void) {
    if (!g_full) return;
    cef_browser_host_t *h = g_full->get_host(g_full);
    h->exit_fullscreen(h, 1);
    REL(h);
}

__attribute__((constructor)) static void start(void) {
    g_pages = [NSMutableDictionary new];
    g_dying = [NSMutableDictionary new];
    g_popups = [NSMutableDictionary new];
    // The user can also leave full screen with the green button.
    [NSNotificationCenter.defaultCenter addObserverForName:NSWindowWillExitFullScreenNotification object:nil queue:nil usingBlock:^(NSNotification *n) {
        if (g_wide == n.object) g_wide = nil;
        if (g_full && window_of(g_full) == n.object) leave_full();
    }];
    // AppKit can take the keyboard from the page when it puts the title bar back.
    [NSNotificationCenter.defaultCenter addObserverForName:NSWindowDidExitFullScreenNotification object:nil queue:nil usingBlock:^(NSNotification *n) {
        dispatch_async(dispatch_get_main_queue(), ^{ if (g_host.window.firstResponder == g_host.window) vein_focus(g_typing); });
    }];
}

static uint64_t tab_with(int ident) {
    for (NSNumber *k in g_pages) if (g_pages[k].ident == ident) return k.unsignedLongLongValue;
    return 0;
}
// 0 = a popup window, or a page that waits for `vein_adopt`. A page that is still in `p_create` is not in `g_pages` yet.
uint64_t tab_of(cef_browser_t *b) { return tab_with(b->get_identifier(b)) ?: (b->is_popup(b) ? 0 : g_creating); }

static Page *page_at(uint64_t tab) { return tab & APART ? g_popups[@((int)tab)] : g_pages[@(tab)]; }
uint64_t asker(cef_browser_t *b) { return tab_of(b) ?: APART | home_of(b); }
uint64_t webapp_of(cef_browser_t *b) { Page *p = g_popups[@(b->get_identifier(b))]; return p.app ? APART | p.ident : 0; }
uint64_t webapp_in(NSWindow *w) {
    for (Page *p in g_popups.allValues) if (p.app && window_of(p.browser) == w) return APART | p.ident;
    return 0;
}
NSWindow *webapp_window(NSString *bundle) {
    for (Page *p in g_popups.allValues) if ([p.app isEqualToString:bundle]) return window_of(p.browser);
    return nil;
}

bool is_gone(cef_browser_t *b) { return g_dying[@(b->get_identifier(b))] != nil; }

/// A profile has a folder, and a private page has none.
bool is_private(cef_browser_t *b) {
    cef_browser_host_t *h = b->get_host(b);
    cef_request_context_t *x = h->get_request_context(h);
    bool yes = !take(x->get_cache_path(x)).length;
    REL(&x->base); REL(h);
    return yes;
}

/// Forgets the cookies and the rest of the private pages when the last one is gone.
static void end_private(void) {
    for (Page *p in g_pages.allValues) if (is_private(p.browser)) return;
    for (Page *p in g_dying.allValues) if (is_private(p.browser)) return;
    REL(&g_private->base);
    g_private = NULL;
}

// ---- Profiles. Each one has a folder with its own cookies, sign-ins and site data.

typedef struct { uint64_t home; cef_request_context_t *context; bool ready; } Home;
static Home g_homes[64];
static int g_homes_n;
static void CEF_CALLBACK on_home(cef_request_context_handler_t *s, cef_request_context_t *c) {
    for (int i = 0; i < g_homes_n; i++) if (g_homes[i].context->is_same(g_homes[i].context, (ADD(&c->base), c))) g_homes[i].ready = true;
    quiet_forms(c);
    push(EV_HOME, 0, 0, nil);
    dispatch_async(dispatch_get_main_queue(), ^{ webapps_go(); });
}
static cef_request_context_handler_t g_home_handler = {.base = BASE(cef_request_context_handler_t), .on_request_context_initialized = on_home};

/// NULL = the first profile. False = not ready. EV_HOME comes when it is.
bool context_of(uint64_t home, cef_request_context_t **out) {
    cef_request_context_settings_t cs = {.size = sizeof cs, .persist_session_cookies = 1};
    *out = NULL;
    if (home == 1) return *out = g_private = g_private ?: p_context(&cs, NULL);
    if (!home) return true;
    for (int i = 0; i < g_homes_n; i++) if (g_homes[i].home == home) { *out = g_homes[i].context; return g_homes[i].ready; }
    // shortcut: 64 profiles in one run, use a growing list when somebody needs more
    if (g_homes_n == 64) return false;
    NSData *dir = utf16([g_root stringByAppendingFormat:@"/Vein-%llu", home]);
    cs.cache_path = cstr(dir);
    cef_request_context_t *c = p_context(&cs, &g_home_handler);
    if (!c) return false;
    g_homes[g_homes_n++] = (Home){home, c, false};
    return false;
}

/// Like `context_of`, but it only looks and starts nothing. False = the profile does not run or is not ready, or there is no private context.
bool running_home(uint64_t home, cef_request_context_t **out) {
    *out = NULL;
    if (!g_ready) return false;
    if (!home) return true;
    if (home == 1) return (*out = g_private) != NULL;
    for (int i = 0; i < g_homes_n; i++) if (g_homes[i].home == home) { *out = g_homes[i].context; return g_homes[i].ready; }
    return false;
}

/// The profile of a page, with the same numbers as `context_of`.
uint64_t home_of(cef_browser_t *b) {
    if (is_private(b)) return 1;
    cef_browser_host_t *h = b->get_host(b);
    cef_request_context_t *x = h->get_request_context(h);
    uint64_t home = 0;
    for (int i = 0; i < g_homes_n; i++) if (x->is_same(x, (ADD(&g_homes[i].context->base), g_homes[i].context))) home = g_homes[i].home;
    REL(&x->base); REL(h);
    return home;
}

/// Chromium cannot close while a profile is in use.
void drop_homes(void) { for (; g_homes_n; g_homes_n--) REL(&g_homes[g_homes_n - 1].context->base); }

void page_blocked(int ident, int what) {
    for (NSNumber *k in g_pages) {
        Page *p = g_pages[k];
        if (p.ident != ident) continue;
        if (what == PAGE_ASKED) { p.opens = true; p.early = 0; return; }
        // The first requests of a page can come before the news that it is here.
        uint32_t n = what == STOPPED ? p.blocked + 1 : p.opens ? p.early : 0;
        if (what == STOPPED) p.early++; else p.opens = false;
        if (n != p.blocked) push(EV_BLOCKED, k.unsignedLongLongValue, p.blocked = n, nil);
        return;
    }
}

void place_pages(void) {
    uint64_t full = g_full ? tab_of(g_full) : 0; // It covers the page beside it too.
    NSRect all = g_host.bounds, left = all, right = all;
    left.size.width = round((all.size.width - 8) * g_part);
    right.origin.x = left.size.width + 8;
    right.size.width -= right.origin.x;
    for (NSNumber *k in g_pages) {
        uint64_t tab = k.unsignedLongLongValue;
        NSView *v = g_pages[k].view;
        v.hidden = full ? tab != full : tab != g_shown && tab != g_beside;
        if (v.hidden) continue;
        bool two = g_beside && !full;
        v.wantsLayer = YES; // A new view has no layer yet.
        v.layer.cornerRadius = two ? page_radius() : 0;
        v.layer.cornerCurve = kCACornerCurveContinuous;
        v.layer.masksToBounds = YES;
        v.frame = !two ? all : (tab == g_beside) == g_right ? right : left;
    }
}

void layout(void) {
    bool full = g_full && tab_of(g_full); // A popup has its own window.
    NSRect r = g_host.superview.bounds;
    if (!full) r = NSMakeRect(g_left, 8, MAX(r.size.width - g_left - 8, 1), MAX(r.size.height - 16, 1));
    g_host.layer.cornerRadius = full ? 0 : page_radius();
    g_host.layer.cornerCurve = kCACornerCurveContinuous;
    g_host.frame = r;
}

/// Moves the page with the same spring as the sidebar. A site lays out one time only: before the page grows, or after it became smaller.
void slide(float seconds) {
    static int turn;
    int me = ++turn;
    CALayer *now = g_host.layer.presentationLayer ?: g_host.layer;
    CGFloat x = now.position.x, w = now.bounds.size.width;
    g_host.autoresizesSubviews = seconds <= 0 || g_left < x;
    layout();
    if (seconds <= 0 || g_host.hidden) { [g_host.layer removeAllAnimations]; g_host.autoresizesSubviews = YES; place_pages(); return; }
    [CATransaction begin];
    CATransaction.completionBlock = ^{ if (me == turn) { g_host.autoresizesSubviews = YES; place_pages(); } };
    NSDictionary *moves = @{@"position.x": @[@(x), @(g_host.layer.position.x)], @"bounds.size.width": @[@(w), @(g_host.layer.bounds.size.width)]};
    for (NSString *path in moves) {
        CASpringAnimation *a = [[CASpringAnimation alloc] initWithPerceptualDuration:seconds bounce:0];
        a.keyPath = path;
        a.fromValue = moves[path][0];
        a.toValue = moves[path][1];
        a.duration = a.settlingDuration;
        [g_host.layer addAnimation:a forKey:path];
    }
    [CATransaction commit];
}

/// The site of a page in a window without an address. nil = the page is a part of Vein, or of the web app that has this window.
static NSString *site_in(cef_browser_t *b, NSString **title) {
    cef_browser_host_t *h = b->get_host(b);
    cef_navigation_entry_t *e = h->get_visible_navigation_entry(h);
    NSString *url = e ? take(e->get_url(e)) : @"", *own = page_with(b).scope;
    if (title) *title = e ? take(e->get_title(e)) : @"";
    REL(e); REL(h);
    if (own && [url hasPrefix:own]) return nil;
    NSURL *at = [NSURL URLWithString:[url hasPrefix:@"blob:"] ? [url substringFromIndex:5] : url];
    if ([at.scheme hasPrefix:@"http"]) return at.host;
    if ([at.scheme isEqual:@"devtools"]) return nil;
    // The page that opened an empty window writes in it, so its title can be a lie.
    return [at.scheme isEqual:@"chrome-extension"] ? @"Extension" : at.scheme && ![at.scheme isEqual:@"about"] ? [at.scheme stringByAppendingString:@":"] : @"about:blank";
}
/// A popup or DevTools: its own window has no address, so the title starts with the site.
static void name_window(cef_browser_t *b) {
    NSWindow *w = window_of(b);
    if (tab_of(b) || w == g_host.window) return;
    NSString *title, *site = site_in(b, &title);
    w.title = site ? [NSString stringWithFormat:@"%@ — %@", site, title] : title;
}
static void CEF_CALLBACK on_title(cef_display_handler_t *s, cef_browser_t *b, const cef_string_t *t) {
    push(EV_TITLE, tab_of(b), 0, str(t));
    name_window(b);
    REL(b);
}
/// `https://me:word@a.b/` -> `https://a.b/`. The tabs and the history go to the disk, and a password must not.
NSString *without_user(NSString *url) {
    NSRange from = [url hasPrefix:@"http"] ? [url rangeOfString:@"://"] : (NSRange){NSNotFound, 0};
    if (!from.length) return url;
    NSUInteger at = NSMaxRange(from), end = [url rangeOfCharacterFromSet:[NSCharacterSet characterSetWithCharactersInString:@"/?#"] options:0 range:NSMakeRange(at, url.length - at)].location;
    NSRange user = [url rangeOfString:@"@" options:NSBackwardsSearch range:NSMakeRange(at, MIN(end, url.length) - at)];
    return user.length ? [url stringByReplacingCharactersInRange:NSMakeRange(at, NSMaxRange(user) - at) withString:@""] : url;
}
/// EV_ADDRESS 2 when the page came over a connection that the certificate proves. A page after a certificate warning gets 0.
static uint32_t proof(cef_navigation_entry_t *e) {
    cef_sslstatus_t *s = e ? e->get_sslstatus(e) : NULL;
    // The low 16 bits are the errors. The others only tell facts.
    bool yes = s && s->is_secure_connection(s) && !(s->get_cert_status(s) & 0xFFFF);
    REL(s);
    return yes ? 2 : 0;
}
static void CEF_CALLBACK on_address(cef_display_handler_t *s, cef_browser_t *b, cef_frame_t *f, const cef_string_t *u) {
    // The page for a crash is a data: address. The tab keeps the address that crashed. Any other data: page must not keep the name of the site before it.
    if (f->is_main(f) && !stands_for(str(u))) {
        // The frame of a source view has the address of the page itself.
        cef_browser_host_t *h = b->get_host(b);
        cef_navigation_entry_t *e = h->get_visible_navigation_entry(h);
        NSString *full = e ? take(e->get_display_url(e)) : @"";
        NSString *address = without_user([full hasPrefix:@"view-source:"] ? full : str(u));
        Page *p = g_popups[@(b->get_identifier(b))];
        p.proof = proof(e);
        p.address = address;
        push(EV_ADDRESS, tab_of(b), proof(e), address);
        REL(e); REL(h);
        name_window(b);
    }
    REL(f); REL(b);
}
static bool is_full(cef_browser_t *b) { return g_full && g_full->get_identifier(g_full) == b->get_identifier(b); }
static __weak NSView *g_told;
/// A page that fills the screen can draw a false Vein. This is the notice for a window without a tab. For a tab, Blood shows it.
static void tell_full(NSWindow *w, NSString *site, bool mouse) {
    NSTextField *t = [NSTextField labelWithString:[NSString stringWithFormat:mouse ? @"%@ holds your mouse. Press Escape to get it back." : @"%@ fills the screen. Press Escape to leave.", site ?: w.title]];
    t.font = [NSFont systemFontOfSize:13 weight:NSFontWeightMedium];
    t.lineBreakMode = NSLineBreakByTruncatingHead; // The end is the warning.
    NSSize s = t.fittingSize;
    // The window grows after this, so its width of now must not cut the name of the site.
    CGFloat wide = MIN(s.width + 32, w.screen.frame.size.width - 32);
    NSVisualEffectView *v = [NSVisualEffectView new];
    v.material = NSVisualEffectMaterialHUDWindow;
    v.state = NSVisualEffectStateActive;
    v.appearance = [NSAppearance appearanceNamed:NSAppearanceNameVibrantDark];
    v.translatesAutoresizingMaskIntoConstraints = NO;
    v.wantsLayer = YES;
    v.layer.cornerRadius = 19;
    t.frame = NSMakeRect(16, (38 - s.height) / 2, wide - 32, s.height);
    [v addSubview:t];
    [w.contentView addSubview:v];
    [NSLayoutConstraint activateConstraints:@[[v.centerXAnchor constraintEqualToAnchor:w.contentView.centerXAnchor], [v.bottomAnchor constraintEqualToAnchor:w.contentView.bottomAnchor constant:-24],
        [v.widthAnchor constraintEqualToConstant:wide], [v.heightAnchor constraintEqualToConstant:38]]];
    [g_told removeFromSuperview];
    g_told = v;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 6 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{ [v removeFromSuperview]; });
}
void tell_user(cef_browser_t *b, bool mouse) {
    if (tab_of(b)) push(EV_FULL, tab_of(b), mouse, nil); else tell_full(window_of(b), site_in(b, NULL), mouse);
}
static void CEF_CALLBACK on_full(cef_display_handler_t *s, cef_browser_t *b, int full) {
    NSWindow *w = window_of(b);
    // A tab that the user does not see must not come over the one on the screen.
    if (full && is_hidden(b)) { cef_browser_host_t *h = b->get_host(b); h->exit_fullscreen(h, 1); REL(h); REL(b); return; }
    if (full && !is_full(b)) { leave_full(); g_full = b; b->base.add_ref(&b->base); }
    if (!full && is_full(b)) { REL(g_full); g_full = NULL; }
    layout();
    bool wide = w.styleMask & NSWindowStyleMaskFullScreen;
    // A window that the user made full screen stays so after the video.
    if (full ? !wide : wide && !g_full && w == g_wide) { g_wide = full ? w : nil; [w toggleFullScreen:nil]; }
    if (full) tell_user(b, false); else [g_told removeFromSuperview];
    REL(b);
}
/// Escape always leaves full screen and gives the mouse back. Chromium has this only for its own windows.
static int CEF_CALLBACK on_key(cef_input_handler_t *s, cef_browser_t *b, const cef_keyboard_input_event_t *e, const cef_input_event_context_t *x, int *shortcut) {
    cef_browser_host_t *h = b->get_host(b);
    bool asks = chord_asks((__bridge NSEvent *)x->os_event);
    // Else Chromium types the character of the shortcut when the page does not use it, for example with Option.
    if (asks) *shortcut = 1;
    // A lone modifier (the start of cmd+T) types nothing, so the tab can still sleep. The release of a key types nothing too, and it is no shortcut any more when Command went first.
    // A page can change its text with a shortcut: `on_unused` tells when it did not.
    int k = e->windows_key_code;
    bool modifier = (k >= 16 && k <= 18) || k == 20 || (k >= 91 && k <= 93), field = x->focus_on_editable_field;
    if (!modifier && e->type != KEYEVENT_KEYUP && (!asks || e->type == KEYEVENT_RAWKEYDOWN)) {
        Page *p = page_with(b);
        p.guessed = asks && field && !p.typed;
        p.typed |= field;
    }
    bool escape = e->windows_key_code == 27 && e->type == KEYEVENT_RAWKEYDOWN, full = escape && h->is_fullscreen(h), leave = (escape && pointer_escape()) || full;
    if (full) h->exit_fullscreen(h, 1);
    REL(h); REL(b);
    return leave;
}
/// This page has the keyboard now. A click in the other page of a split view moves the keyboard at once, but `g_shown` only one turn later.
static bool has_keyboard(cef_browser_t *b) {
    NSView *v = page_with(b).view;
    return v && vein_typing() == 1 && [(NSView *)g_host.window.firstResponder isDescendantOf:v];
}
/// The page did not use this key. The answer 1 stops CEF, which would run the shortcut again through the menu bar.
static int CEF_CALLBACK on_unused(cef_input_handler_t *s, cef_browser_t *b, const cef_keyboard_input_event_t *e, const cef_input_event_context_t *x) {
    NSEvent *key = (__bridge NSEvent *)x->os_event;
    bool asks = chord_asks(key);
    if (asks && e->type == KEYEVENT_RAWKEYDOWN) {
        Page *p = page_with(b);
        if (p.guessed) p.typed = p.guessed = false;
        chord_unused(key, !has_keyboard(b));
    }
    REL(b);
    return asks;
}
static void CEF_CALLBACK on_record(cef_display_handler_t *s, cef_browser_t *b, int camera, int microphone) { page_with(b).records = camera || microphone; REL(b); }
static void CEF_CALLBACK on_loading(cef_load_handler_t *s, cef_browser_t *b, int loading, int back, int fwd) {
    if (!loading) { fail_fill(b); ext_hook(b); }
    push(EV_LOADING, tab_of(b), (loading ? 1 : 0) | (back ? 2 : 0) | (fwd ? 4 : 0), nil);
    REL(b);
}
static void CEF_CALLBACK on_progress(cef_display_handler_t *s, cef_browser_t *b, double part) { push(EV_PROGRESS, tab_of(b), (uint32_t)(part * 100), nil); REL(b); }
static void CEF_CALLBACK on_status(cef_display_handler_t *s, cef_browser_t *b, const cef_string_t *text) { push(EV_LINK, tab_of(b), 0, str(text)); REL(b); }
static void CEF_CALLBACK on_start(cef_load_handler_t *s, cef_browser_t *b, cef_frame_t *f, cef_transition_type_t how) {
    pointer_page(f);
    if (f->is_main(f)) { // a new page is in the tab
        page_with(b).typed = false;
        asks_drop(b->get_identifier(b));
        local_forget(b->get_identifier(b));
        page_blocked(b->get_identifier(b), PAGE_HERE);
        if (!stands_for(take(f->get_url(f)))) [g_held removeObjectForKey:@(tab_of(b))];
        ext_hook(b);
    }
    REL(f); REL(b);
}
static int CEF_CALLBACK on_browse(cef_request_handler_t *s, cef_browser_t *b, cef_frame_t *f, cef_request_t *r, int gesture, int redirect) {
    NSString *url = take(r->get_url(r));
    bool outside = (f->is_main(f) && serve_moves(b, url)) || ask_app(b, url, gesture);
    if (f->is_main(f) && !outside) page_blocked(b->get_identifier(b), PAGE_ASKED);
    REL(r); REL(f); REL(b);
    return outside;
}
/// Opens a link in a new tab. Chromium does not know that a page asked for it, so the rules for pages are here: no `data:` page, a file only from a file, and a page of an extension only from the same extension.
void open_link(cef_browser_t *b, NSString *url, bool back) {
    cef_frame_t *f = b->get_main_frame(b);
    NSString *kind = [url componentsSeparatedByString:@":"][0];
    NSArray<NSString *> *from = [f ? take(f->get_url(f)) : @"" componentsSeparatedByString:@"/"];
    REL(f);
    if ([@[@"http", @"https", @"blob", @"about"] containsObject:kind] || ([@[@"file", @"chrome-extension"] containsObject:kind] && from.count > 2 && [url hasPrefix:[NSString stringWithFormat:@"%@//%@/", from[0], from[2]]])) {
        uint64_t from_tab = asker(b);
        if (!back) popup_opens(b->get_identifier(b));
        if (!back && from_tab & APART) main_front();
        push(EV_OPEN, from_tab, back | (is_private(b) ? FROM_PRIVATE : 0), url);
    }
}
static int CEF_CALLBACK on_popup(cef_life_span_handler_t *s, cef_browser_t *b, cef_frame_t *f, int popup_id, const cef_string_t *url,
                                 const cef_string_t *name, cef_window_open_disposition_t how, int gesture, const cef_popup_features_t *pf,
                                 cef_window_info_t *wi, cef_client_t **c, cef_browser_settings_t *bs, cef_dictionary_value_t **x, int *no_js) {
    // A page can talk to the window or the tab that it opens: a sign-in page needs this. A tab in the background loads when the user opens it.
    bool back = how == CEF_WOD_NEW_BACKGROUND_TAB, outside = gesture && ask_app(b, str(url), true);
    if (gesture && back && !outside) open_link(b, str(url), true);
    if (how != CEF_WOD_NEW_POPUP) {
        wi->parent_view = (__bridge void *)g_host;
        wi->hidden = 1;
        wi->bounds = (cef_rect_t){0, 0, g_host.bounds.size.width, g_host.bounds.size.height};
    }
    REL(f); REL(b);
    return !gesture || back || outside;
}
/// Middle click and cmd+click. Without this, the link opens in its own tab.
static int CEF_CALLBACK on_link(cef_request_handler_t *s, cef_browser_t *b, cef_frame_t *f, const cef_string_t *url, cef_window_open_disposition_t how, int gesture) {
    bool other = how != CEF_WOD_CURRENT_TAB;
    if (other && gesture && !ask_app(b, str(url), true)) open_link(b, str(url), how == CEF_WOD_NEW_BACKGROUND_TAB);
    REL(f); REL(b);
    return other;
}
static Page *page_new(cef_browser_t *b) {
    Page *p = [Page new];
    p.browser = b;
    p.ident = b->get_identifier(b);
    p.opens = true;
    cef_browser_host_t *h = b->get_host(b);
    NSView *v = (__bridge NSView *)h->get_window_handle(h);
    REL(h);
    if (v.superview == g_host) p.view = v;
    p.view.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    return p;
}
static void CEF_CALLBACK on_created(cef_life_span_handler_t *s, cef_browser_t *b) {
    g_live++;
    if (!b->is_popup(b)) { REL(b); return; }
    Page *p = page_new(b);
    g_popups[@(p.ident)] = p;
    if (!p.view) { name_window(b); return; }
    cef_browser_host_t *h = b->get_host(b);
    // The page that opened it can write in the empty page. So it gets the address of the site only when the site is there.
    uint64_t opener = tab_with(h->get_opener_identifier(h)) ?: APART | home_of(b);
    if (opener & APART) main_front();
    push(EV_OPEN, opener, p.ident << 2 | (is_private(b) ? FROM_PRIVATE : 0), @"about:blank");
    REL(h);
}
/// The page leaves its tab: the user agreed, or a script closed it.
static int CEF_CALLBACK on_do_close(cef_life_span_handler_t *s, cef_browser_t *b) {
    // Before the next tab or the main window gets the keyboard. "Leave this page?" ends in `on_closed`, because its answer here would stop a change of the profile.
    if (!is_leaving(b)) sheet_drop(b->get_identifier(b));
    uint64_t tab = tab_of(b);
    if (tab && g_pages[@(tab)]) {
        g_dying[@(b->get_identifier(b))] = g_pages[@(tab)];
        [g_pages removeObjectForKey:@(tab)];
        push(page_with(b).rests ? EV_SLEPT : EV_GONE, tab, 0, nil);
        stir();
    }
    Page *p = page_with(b);
    p.closing = true;
    NSView *v = p.view;
    popup_gone(b->get_identifier(b));
    if (p) dispatch_async(dispatch_get_main_queue(), ^{
        NSView *box = v.superview == g_host ? nil : v.superview; // of `vein_popup`
        [v removeFromSuperview];
        [box removeFromSuperview];
    });
    REL(b);
    // 0 makes CEF close the whole window, which is right only for a popup.
    return v != nil;
}
/// Closes the dialogs of Chromium, for example "Allow this site to edit files?". Chromium closes them a moment after their page,
/// and then they still use an object that CEF frees with the page: Vein crashed. Here that object still lives.
// shortcut: a dialog does not say which page it belongs to, so a dialog of another tab closes too, as with Cancel. Remove this when CEF tells its dialogs that the page goes.
static void close_dialogs(void) {
    for (NSWindow *w in NSApp.windows) {
        // A window with a title bar is not a dialog of a page.
        if (![w.className isEqualToString:@"NativeWidgetMacNSWindow"] || w.styleMask & NSWindowStyleMaskTitled) continue;
        // Escape first: without an answer, the page of another tab waits with no end and cannot ask again.
        [w.contentView cancelOperation:nil];
        [w close];
    }
}

static void CEF_CALLBACK on_closed(cef_life_span_handler_t *s, cef_browser_t *b) {
    close_dialogs();
    NSNumber *ident = @(b->get_identifier(b)), *tab = @(tab_of(b));
    Page *p = g_dying[ident] ?: g_popups[ident] ?: g_pages[tab];
    asks_drop(ident.intValue);
    sheet_forget(ident.intValue);
    local_forget(ident.intValue);
    serve_forget(b);
    install_forget(ident.intValue);
    if (p && p == g_pages[tab]) { [g_pages removeObjectForKey:tab]; push(EV_GONE, tab.unsignedLongLongValue, 0, nil); }
    [g_dying removeObjectForKey:ident];
    [g_popups removeObjectForKey:ident];
    if (p) REL(p.browser);
    if (g_private) end_private();
    if (is_full(b)) { REL(g_full); g_full = NULL; layout(); }
    g_live--;
    REL(b);
}
// ---- Handlers

static cef_display_handler_t g_display = {.base = BASE(cef_display_handler_t), .on_title_change = on_title, .on_address_change = on_address, .on_fullscreen_mode_change = on_full, .on_loading_progress_change = on_progress, .on_status_message = on_status, .on_favicon_urlchange = on_icons, .on_console_message = on_console, .on_auto_resize = on_size, .on_media_access_change = on_record};
static cef_load_handler_t g_load = {.base = BASE(cef_load_handler_t), .on_loading_state_change = on_loading, .on_load_error = on_error, .on_load_start = on_start};
static cef_life_span_handler_t g_life = {.base = BASE(cef_life_span_handler_t), .on_before_popup = on_popup, .on_after_created = on_created, .do_close = on_do_close, .on_before_close = on_closed};
static cef_display_handler_t *CEF_CALLBACK get_display(cef_client_t *s) { return &g_display; }
static cef_load_handler_t *CEF_CALLBACK get_load(cef_client_t *s) { return &g_load; }
static cef_life_span_handler_t *CEF_CALLBACK get_life(cef_client_t *s) { return &g_life; }
static cef_request_handler_t g_request = {.base = BASE(cef_request_handler_t), .on_before_browse = on_browse, .on_open_urlfrom_tab = on_link, .on_render_process_terminated = on_crash, .get_auth_credentials = on_sign_in, .on_certificate_error = on_certificate, .get_resource_request_handler = on_request};
static cef_request_handler_t *CEF_CALLBACK get_request(cef_client_t *s) { return &g_request; }
/// A page that opens where nobody sees it (the helper of the extensions), or beside the active one, must not take the keyboard. A click does not come here.
static int CEF_CALLBACK on_set_focus(cef_focus_handler_t *s, cef_browser_t *b, cef_focus_source_t from) {
    cef_browser_host_t *h = b->get_host(b);
    bool no = from == FOCUS_SOURCE_NAVIGATION && (((__bridge NSView *)h->get_window_handle(h)).isHiddenOrHasHiddenAncestor || (g_beside && tab_of(b) == g_beside));
    REL(h); REL(b);
    return no;
}
static void CEF_CALLBACK on_got_focus(cef_focus_handler_t *s, cef_browser_t *b) {
    uint64_t tab = tab_of(b);
    if (tab && tab == g_beside) push(EV_FOCUS, tab, 0, nil);
    REL(b);
}
static cef_focus_handler_t g_focus = {.base = BASE(cef_focus_handler_t), .on_set_focus = on_set_focus, .on_got_focus = on_got_focus};
static cef_focus_handler_t *CEF_CALLBACK get_focus(cef_client_t *s) { return &g_focus; }
static cef_input_handler_t g_input = {.base = BASE(cef_input_handler_t), .on_pre_keyboard_event = on_key, .on_keyboard_event = on_unused};
static cef_input_handler_t *CEF_CALLBACK get_input(cef_client_t *s) { return &g_input; }
static cef_client_t g_client = {.base = BASE(cef_client_t), .get_display_handler = get_display, .get_load_handler = get_load, .get_life_span_handler = get_life, .get_download_handler = get_down, .get_find_handler = get_find, .get_context_menu_handler = get_menu, .get_permission_handler = get_ask, .get_request_handler = get_request, .get_jsdialog_handler = get_dialog, .get_input_handler = get_input, .get_focus_handler = get_focus, .get_audio_handler = get_sound};

// ---- Called from Blood

cef_browser_host_t *host_of(uint64_t tab) { cef_browser_t *b = page_at(tab).browser; return b ? b->get_host(b) : NULL; }

cef_browser_host_t *host_under(NSView *v) {
    for (NSNumber *k in g_pages) if ([v isDescendantOf:g_pages[k].view]) return host_of(k.unsignedLongLongValue);
    return NULL;
}

/// Gives the keyboard to the page on screen, or to the Blood UI.
void vein_focus(int32_t page) {
    POOL;
    popup_drop();
    g_typing = page;
    NSView *v = page ? g_pages[@(g_shown)].view : nil;
    if (!v) for (NSView *x in g_host.superview.subviews) if ([x isKindOfClass:NSClassFromString(@"UiMetalView")]) { v = x; break; }
    [g_host.window makeFirstResponder:v];
    cef_browser_host_t *h = host_of(g_shown);
    if (h) { h->set_focus(h, page); REL(h); }
    pointer_check();
}

int32_t vein_typing(void) {
    POOL;
    NSView *v = (NSView *)g_host.window.firstResponder;
    return popup_open() ? 2 : [v isKindOfClass:NSView.class] && [v isDescendantOf:g_host];
}

/// NULL = its profile is not ready.
static cef_browser_t *make(NSView *in, NSString *url, uint64_t home) {
    NSData *u = utf16(url);
    cef_string_t cu = cstr(u);
    cef_window_info_t wi = {.size = sizeof wi, .parent_view = (__bridge void *)in, .runtime_style = CEF_RUNTIME_STYLE_ALLOY};
    wi.bounds = (cef_rect_t){0, 0, in.bounds.size.width, in.bounds.size.height};
    cef_browser_settings_t bs = {.size = sizeof bs};
    cef_request_context_t *context;
    if (!context_of(home, &context)) return NULL;
    // CEF takes one reference.
    if (context) ADD(&context->base);
    return p_create(&wi, &g_client, &cu, &bs, NULL, context);
}

cef_browser_t *popup_page(NSView *in, NSString *url, uint64_t home) {
    cef_browser_t *b = make(in, url, home);
    if (!b) return NULL;
    Page *p = g_popups[@(b->get_identifier(b))] = page_new(b);
    p.view = in.subviews.firstObject;
    return b;
}

NSWindow *webapp_page(NSString *url, NSString *scope, NSString *bundle, uint64_t home) {
    cef_browser_t *b = make(nil, url, home);
    if (!b) return nil;
    Page *p = g_popups[@(b->get_identifier(b))] = page_new(b);
    p.app = bundle;
    p.scope = scope;
    NSWindow *w = window_of(b);
    [w setContentSize:NSMakeSize(1120, 760)];
    [w center];
    // A test copy uses the same settings of macOS as the real app.
    if (!testing()) [w setFrameAutosaveName:[@"App " stringByAppendingString:bundle.lastPathComponent]];
    return w;
}

/// This tab shows a page of Vein until the user opens the real one with "Try Again" or Reload. Also after a sleep.
void vein_hold(uint64_t tab, const uint8_t *name, size_t n) {
    POOL;
    if (!g_held) g_held = [NSMutableDictionary new];
    g_held[@(tab)] = utf8(name, n);
}

/// Opens the page of a tab on first use. False = its profile is not ready.
static bool ensure(uint64_t tab, const uint8_t *url, size_t n, uint64_t home) {
    if (tab && !g_pages[@(tab)]) {
        NSString *to = utf8(url, n), *held = g_held[@(tab)];
        g_creating = tab;
        cef_browser_t *b = make(g_host, held ? stopped_page(held, to) : to, home);
        g_creating = 0;
        if (!b) return false;
        g_pages[@(tab)] = page_new(b);
    }
    return true;
}

void vein_beside(uint64_t tab, const uint8_t *url, size_t n, uint64_t home, int32_t right, float part) {
    POOL;
    g_right = right;
    g_part = part;
    g_beside = 0; // A page can take the keyboard while it opens. That is not a click of the user.
    if (g_ready && tab && ensure(tab, url, n, home)) g_beside = tab;
}

void vein_part(float part) { POOL; g_part = part; place_pages(); }

/// Opens the sheets that waited, of the tabs on the screen and of the other windows.
void sheets_shown(void) {
    if (keys_rest()) return;
    if (g_shown) sheet_shown(g_pages[@(g_shown)].ident);
    if (g_beside) sheet_shown(g_pages[@(g_beside)].ident);
    for (Page *p in g_popups.allValues) sheet_shown(p.ident);
}

/// Shows a tab, and the one of `vein_beside`. Tab 0 shows no page.
void vein_show(uint64_t tab, const uint8_t *url, size_t n, uint64_t home) {
    POOL;
    if (!g_ready) return;
    stir();
    if (!ensure(tab, url, n, home)) tab = 0; // The page of the tab before must not stay on the screen.
    if (tab != g_shown && g_full && tab_of(g_full)) leave_full();
    uint64_t was = g_shown;
    g_shown = tab;
    if (!tab || g_beside == tab) g_beside = 0;
    place_pages();
    g_host.hidden = tab == 0;
    if (tab != was && popup_open()) keys_cut();
    // An extension can close other tabs from its small page. That page stays then.
    if (tab != was || !popup_open()) vein_focus(tab != 0 && !keys_rest());
    sheets_shown();
}

/// 1 = the page that a script opened is there and has no tab.
int32_t vein_waits(uint32_t ident) { POOL; return g_popups[@(ident)] != nil; }

void vein_adopt(uint64_t tab, uint32_t ident) {
    POOL;
    Page *p = g_popups[@(ident)];
    [g_popups removeObjectForKey:@(ident)];
    g_pages[@(tab)] = p;
    // The page told these when it had no tab. An address that is only on its way does not show.
    cef_browser_t *b = p.browser;
    cef_browser_host_t *h = host_of(tab);
    cef_navigation_entry_t *e = h->get_visible_navigation_entry(h);
    if (p.address) push(EV_ADDRESS, tab, p.proof, p.address);
    if (e) push(EV_TITLE, tab, 0, take(e->get_title(e)));
    push(EV_LOADING, tab, b->is_loading(b) ? 1 : 0, nil);
    popup_opens(h->get_opener_identifier(h));
    REL(e); REL(h);
}

void load_page(cef_browser_t *b, NSString *url) {
    NSData *u = utf16(url);
    cef_string_t cu = cstr(u);
    cef_frame_t *f = b->get_main_frame(b);
    if (f) { f->load_url(f, &cu); REL(f); }
}

void vein_go(uint64_t tab, const uint8_t *url, size_t n) {
    POOL;
    cef_browser_t *b = g_pages[@(tab)].browser;
    if (b) load_page(b, utf8(url, n));
}

static void shut(Page *p) {
    cef_browser_host_t *h = p.browser->get_host(p.browser);
    h->close_browser(h, 1);
    REL(h);
}

/// Takes the page away from its tab and closes it.
static void discard(Page *p) {
    if (!p) return;
    [g_pages removeObjectsForKeys:[g_pages allKeysForObject:p]];
    [g_popups removeObjectForKey:@(p.ident)];
    g_dying[@(p.ident)] = p;
    asks_drop(p.ident);
    p.view.hidden = YES;
    if (!p.view) [window_of(p.browser) orderOut:nil]; // It has a window of its own.
    if (!downloads_run(p.ident)) { shut(p); return; }
    // The downloads of a closed page send no more news, so keep an empty page until they end.
    load_page(p.browser, @"about:blank");
}

/// Asks the page to close. 1 = it answers later with EV_GONE, because it can ask the user about changes in a form.
int32_t vein_close(uint64_t tab) {
    POOL;
    Page *p = g_pages[@(tab)];
    // shortcut: a page with a running download closes without a question. `vein_drop` keeps it until the download ends.
    // A page that waits for the answer to its dialog cannot answer here.
    if (!p || downloads_run(p.ident) || sheet_waits(p.ident)) return 0;
    p.rests = p.leaves = false;
    cef_browser_host_t *h = host_of(tab);
    h->close_browser(h, 0);
    REL(h);
    return g_pages[@(tab)] != nil;
}

/// The page of a site that can send notifications must stay, or they stop.
static bool notifies(cef_browser_host_t *h, NSString *url) {
    NSData *d = utf16(url);
    cef_string_t u = cstr(d);
    cef_request_context_t *x = h->get_request_context(h);
    bool yes = x->get_content_setting(x, &u, &u, CEF_CONTENT_SETTING_TYPE_NOTIFICATIONS) == CEF_CONTENT_SETTING_VALUE_ALLOW;
    REL(&x->base);
    return yes;
}

/// Closes the page of a tab that nobody uses. The tab stays, and EV_SLEPT comes. Nothing happens when the user could lose something.
// shortcut: a box or a list that the user changed with the mouse does not count, and the page must ask about it itself (`beforeunload`). Ask the page when users lose such a change.
void vein_rest(uint64_t tab) {
    POOL;
    Page *p = g_pages[@(tab)];
    if (!p || !is_hidden(p.browser) || p.typed || p.records || downloads_run(p.ident) || sheet_waits(p.ident)) return;
    for (NSWindow *w in NSApp.windows) if (w.visible && [w.title isEqualToString:@"Picture in Picture"]) return;
    cef_browser_host_t *h = host_of(tab);
    cef_frame_t *f = p.browser->get_main_frame(p.browser);
    if (f && !h->has_dev_tools(h) && !notifies(h, take(f->get_url(f)))) { p.rests = true; h->close_browser(h, 0); }
    REL(f); REL(h);
}
bool stays_awake(cef_browser_t *b) {
    Page *p = page_with(b);
    if (!p.rests || p.leaves) return false;
    p.rests = false;
    return p.typed = true;
}

// shortcut: the Edit menu of macOS, dictation and dropped text do not count, and a change of the profile loses such text without a question. Ask the page (`beforeunload` or its fields) when users lose such text.
void page_typed(cef_browser_t *b) { Page *p = page_with(b); p.typed = true; p.guessed = false; }
bool is_leaving(cef_browser_t *b) { return page_with(b).leaves; }

/// 1 = the user typed text in the page.
int32_t vein_typed(uint64_t tab) { POOL; return g_pages[@(tab)].typed; }

/// Asks the page to go, and its tab stays. 0 = no answer comes, and `vein_drop` can take the page. 1 = the answer is EV_SLEPT: the page closed, or EV_LEAVE.
/// A page with typed text only asks the user, and stays until `vein_drop`. So the user can still keep it after a "Stay" for another page.
int32_t vein_leave(uint64_t tab) {
    POOL;
    Page *p = g_pages[@(tab)];
    // The same pages as in `vein_close` cannot answer.
    if (!p || (!p.typed && (downloads_run(p.ident) || sheet_waits(p.ident)))) return 0;
    if (p.leaves) return 1;
    p.leaves = true;
    int ident = p.ident;
    if (p.typed) { leave_ask(p.browser, false, ^(bool ok) { page_answers(ident, ok); }); return 1; }
    p.rests = true;
    // shortcut: with DevTools open on the page, no answer can come, and the change waits forever. Handle DevTools here when users meet this.
    cef_browser_host_t *h = host_of(tab);
    h->close_browser(h, 0);
    REL(h);
    return 1;
}
void page_answers(int ident, bool leaves) {
    uint64_t tab = tab_with(ident);
    Page *p = g_pages[@(tab)];
    if (!p.leaves) return; // Another command closes it, or it is gone.
    p.leaves = p.rests = false;
    push(EV_LEAVE, tab, leaves, nil);
}

/// Closes the windows and the hidden pages of a profile. Its tabs are gone already.
void vein_end(uint64_t home) {
    POOL;
    for (Page *p in g_popups.allValues) if (home_of(p.browser) == home) discard(p);
    // Its files go when Vein quits, but until then its extensions could go on with its cookies.
    for (int i = 0; i < g_homes_n; i++) if (g_homes[i].home == home) ext_off(home);
    if (home != 1) return;
    // A page with a running download stays, and it keeps the old cookies for itself. The next private space gets new ones.
    if (g_private) REL(&g_private->base);
    g_private = NULL;
}

void vein_drop(uint64_t tab) { POOL; discard(g_pages[@(tab)]); stir(); }

/// The page of a new tab is only a file, so the tab goes away.
void page_unused(int ident) {
    uint64_t tab = tab_with(ident);
    Page *p = g_pages[@(tab)] ?: g_popups[@(ident)];
    if (!p.view) return; // a popup window
    discard(p);
    if (tab) push(EV_GONE, tab, 0, nil);
}
void page_again(int ident) { uint64_t tab = tab_with(ident); if (tab) vein_nav(tab, 2); }
void page_done(int ident) { Page *p = g_dying[@(ident)]; if (p && !downloads_run(ident)) shut(p); }

/// 0 = back, 1 = forward, 2 = reload, 3 = reload without the cache, 4 = stop.
void vein_nav(uint64_t tab, uint32_t what) {
    POOL;
    cef_browser_t *b = page_at(tab).browser;
    if (!b) return;
    cef_frame_t *f = b->get_main_frame(b);
    NSString *again = f && (what == 2 || what == 3) ? stands_for(take(f->get_url(f))) : nil;
    REL(f);
    if (again) { load_page(b, again); return; }
    void (CEF_CALLBACK *const act[])(cef_browser_t *) = {b->go_back, b->go_forward, b->reload, b->reload_ignore_cache, b->stop_load};
    if (what < 5) act[what](b);
}

void drop_all(void) {
    ext_end();
    for (NSNumber *k in g_pages.allKeys) vein_drop(k.unsignedLongLongValue);
    [g_dying addEntriesFromDictionary:g_popups];
    for (Page *p in g_dying.allValues) shut(p);
}
