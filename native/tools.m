// Tools for the page of one tab: find, zoom, print, DevTools, sound, picture in picture and other browsers.
#import "vein.h"

static void CEF_CALLBACK on_found(cef_find_handler_t *s, cef_browser_t *b, int ident, int count, const cef_rect_t *at, int active, int final) {
    if (final) push(EV_FOUND, tab_of(b), MAX(active, 0), @(count).stringValue);
    REL(b);
}
static cef_find_handler_t g_find = {.base = BASE(cef_find_handler_t), .on_find_result = on_found};
cef_find_handler_t *CEF_CALLBACK get_find(cef_client_t *s) { return &g_find; }

// ---- Called from Blood

/// `next` = 0 starts a new search, 1 goes to the next or previous result of the same search.
void vein_find(uint64_t tab, const uint8_t *text, size_t n, int32_t forward, int32_t next) {
    POOL;
    cef_browser_host_t *h = host_of(tab);
    if (!h) return;
    NSData *t = utf16(utf8(text, n));
    cef_string_t ct = cstr(t);
    // Chromium selects a result only for "next", and it starts at the first result only after a stop.
    if (!next) h->stop_finding(h, 0);
    h->find(h, &ct, forward, 0, 1);
    REL(h);
}

void vein_find_stop(uint64_t tab) {
    POOL;
    cef_browser_host_t *h = host_of(tab);
    if (h) { h->stop_finding(h, 0); REL(h); }
}

/// 0 = out, 1 = normal size, 2 = in.
void vein_zoom(uint64_t tab, uint32_t what) {
    POOL;
    cef_browser_host_t *h = host_of(tab);
    if (!h) return;
    h->zoom(h, (cef_zoom_command_t)what);
    // One Chromium zoom level is a factor of 1.2.
    push(EV_ZOOM, tab, (uint32_t)lround(100 * pow(1.2, h->get_zoom_level(h))), nil);
    REL(h);
}

void vein_print(uint64_t tab) {
    POOL;
    cef_browser_host_t *h = host_of(tab);
    if (h) { h->print(h); REL(h); }
}

void inspect(cef_browser_host_t *h, const cef_point_t *at) {
    cef_window_info_t wi = {.size = sizeof wi, .bounds = {120, 120, 1100, 760}};
    cef_browser_settings_t bs = {.size = sizeof bs};
    h->show_dev_tools(h, &wi, h->get_client(h), &bs, at);
}

/// Opens DevTools in its own window, or closes them.
void vein_devtools(uint64_t tab) {
    POOL;
    cef_browser_host_t *h = host_of(tab);
    if (!h) return;
    if (h->has_dev_tools(h)) h->close_dev_tools(h); else inspect(h, NULL);
    REL(h);
}

/// Turns the sound of a page off or on.
void vein_mute(uint64_t tab) {
    POOL;
    cef_browser_host_t *h = host_of(tab);
    if (!h) return;
    h->set_audio_muted(h, !h->is_audio_muted(h));
    push(EV_MUTE, tab, h->is_audio_muted(h), nil);
    REL(h);
}

/// Moves the largest video to a small window that stays on top, or back into the page.
void vein_pip(uint64_t tab) {
    POOL;
    cef_browser_host_t *h = host_of(tab);
    if (!h) return;
    // shortcut: only videos of the page itself, look in its frames when users miss it there.
    NSString *js = @"(() => { if (document.pictureInPictureElement) return document.exitPictureInPicture();"
        "const size = (v) => v.clientWidth * v.clientHeight;"
        "return [...document.querySelectorAll('video')].filter((v) => v.readyState > 0).sort((a, b) => size(b) - size(a))[0]?.requestPictureInPicture() })()";
    // Chromium allows it only after a click or a key. The shortcut is one, but the page does not see it.
    NSDictionary *m = @{@"id": @1, @"method": @"Runtime.evaluate", @"params": @{@"expression": js, @"userGesture": @YES}};
    NSData *d = [NSJSONSerialization dataWithJSONObject:m options:0 error:nil];
    h->send_dev_tools_message(h, d.bytes, d.length);
    REL(h);
}

/// Opens the address in Chrome, or in Safari when there is no Chrome.
void vein_elsewhere(const uint8_t *url, size_t n) {
    POOL;
    NSURL *u = [NSURL URLWithString:utf8(url, n)];
    if (![@[@"http", @"https"] containsObject:u.scheme.lowercaseString ?: @""]) return;
    NSWorkspace *w = NSWorkspace.sharedWorkspace;
    NSURL *app = [w URLForApplicationWithBundleIdentifier:@"com.google.Chrome"] ?: [w URLForApplicationWithBundleIdentifier:@"com.apple.Safari"];
    if (app) [w openURLs:@[u] withApplicationAtURL:app configuration:[NSWorkspaceOpenConfiguration configuration] completionHandler:nil];
}
