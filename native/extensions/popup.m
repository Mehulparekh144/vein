// The small page of an extension, below its button. It is as large as its page wants.
#import "vein.h"
#import <QuartzCore/QuartzCore.h>

enum { CARD = 9 }; // its number in `vein_glass`
void vein_glass(uint32_t ident, float x, float y, float w, float h, float radius, uint32_t dark);
void vein_focus(int32_t page);

static cef_browser_t *g_page; // one at a time
static NSView *g_box;
static NSString *g_url;
static NSString *g_name; // only `vein-tabs.js` in the popup knows it
static NSPoint g_at; // its corner, from the top of the window
static uint32_t g_dark;
static double g_shut;

static double now(void) { return NSProcessInfo.processInfo.systemUptime; }

/// The page tells its size after its first layout, and after each change.
int CEF_CALLBACK on_size(cef_display_handler_t *s, cef_browser_t *b, const cef_size_t *to) {
    bool ours = g_page && b->get_identifier(b) == g_page->get_identifier(g_page);
    REL(b);
    if (!ours) return 0;
    NSSize all = g_box.superview.bounds.size;
    CGFloat w = MIN(to->width, all.width - 16), h = MIN(to->height, all.height - g_at.y - 8), x = MIN(g_at.x, all.width - w - 8);
    g_box.frame = NSMakeRect(x, all.height - g_at.y - h, w, h);
    g_box.subviews.firstObject.frame = g_box.bounds;
    vein_glass(CARD, x, g_at.y, w, h, 12, g_dark);
    if (g_box.alphaValue == 0) [NSAnimationContext runAnimationGroup:^(NSAnimationContext *c) { c.duration = 0.12; g_box.animator.alphaValue = 1; }];
    return 1;
}

/// The page closes. Its view goes in `on_do_close`, together with the box.
void popup_gone(int ident) {
    if (!g_page || g_page->get_identifier(g_page) != ident) return;
    g_page = NULL;
    g_box.hidden = YES;
    g_box = nil;
    g_shut = now();
    vein_glass(CARD, 0, 0, 0, 0, 0, 0);
    // Not at once: a click on another tab, or a tab that the popup opens, closes it before the tab changes.
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC / 2), dispatch_get_main_queue(), ^{ sheets_shown(); });
}

bool popup_open(void) { return g_page != NULL; }

void popup_drop(void) {
    if (!g_page) return;
    int ident = g_page->get_identifier(g_page);
    popup_gone(ident);
    page_unused(ident);
}

/// This page opens a tab in the front. When it is the popup, it closes first, so the page of the tab gets the keyboard at once.
void popup_opens(int ident) { if (g_page && g_page->get_identifier(g_page) == ident) popup_drop(); }

/// The same for the functions of an extension, which can also show another tab. `name` = what the page that asks knows about itself.
void popup_asks(NSString *name) { if (g_page && [g_name isEqual:name]) popup_drop(); }

/// Shows a page of an extension. A second click on the button closes it.
void vein_popup(const uint8_t *p, size_t n, uint64_t home, float x, float y, uint32_t dark) {
    POOL;
    NSString *url = utf8(p, n);
    // The press of this click closed it already.
    if (g_page || ([url isEqualToString:g_url] && now() - g_shut < 0.6)) { popup_drop(); return; }
    g_url = url;
    g_at = NSMakePoint(x, y);
    g_dark = dark;
    NSView *root = g_host.superview;
    g_box = [[NSView alloc] initWithFrame:NSMakeRect(x, root.bounds.size.height - y - 400, 360, 400)];
    g_box.wantsLayer = YES;
    g_box.layer.cornerRadius = 12;
    g_box.layer.cornerCurve = kCACornerCurveContinuous;
    g_box.layer.masksToBounds = YES;
    g_box.alphaValue = 0;
    [root addSubview:g_box];
    // For `vein-tabs.js`. The number makes the name a secret, so no other page can speak as the popup.
    g_name = [NSString stringWithFormat:@"vein-popup%u", arc4random()];
    g_page = popup_page(g_box, [NSString stringWithFormat:@"%@%@%@", url, [url containsString:@"#"] ? @"" : @"#", g_name], home);
    if (!g_page) { [g_box removeFromSuperview]; g_box = nil; return; }
    cef_browser_host_t *h = g_page->get_host(g_page);
    cef_size_t least = {25, 25}, most = {800, 600}; // the same as in Chrome
    h->set_auto_resize_enabled(h, 1, &least, &most);
    [root.window makeFirstResponder:(__bridge NSView *)h->get_window_handle(h)];
    h->set_focus(h, 1);
    REL(h);
}

/// Escape and a press outside close it. True = the event was only for that.
bool popup_ends(NSEvent *e) {
    if (!g_page || e.window != g_box.window) return false;
    bool key = e.type == NSEventTypeKeyDown && e.keyCode == 53;
    if (key || ((e.type == NSEventTypeLeftMouseDown || e.type == NSEventTypeRightMouseDown) && !NSPointInRect([g_box convertPoint:e.locationInWindow fromView:nil], g_box.bounds))) vein_focus(1);
    return key;
}

__attribute__((constructor)) static void start(void) {
    [NSNotificationCenter.defaultCenter addObserverForName:NSApplicationDidResignActiveNotification object:nil queue:nil usingBlock:^(NSNotification *n) { popup_drop(); }];
}
