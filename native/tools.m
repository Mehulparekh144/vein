// Tools for the page of one tab: find, zoom, print and DevTools.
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
    cef_window_info_t wi = {.size = sizeof wi, .bounds = {120, 120, 1100, 760}, .runtime_style = CEF_RUNTIME_STYLE_ALLOY};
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
