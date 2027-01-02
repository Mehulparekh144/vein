// What a page must ask for: camera, microphone, location and so on. Nothing is allowed without an answer of the user.
#import "vein.h"

@interface Ask : NSObject
@property uint64_t tab, prompt;
@property int page; // the CEF identifier of its page
@property uint32_t want;
@property NSString *origin;
@property cef_media_access_callback_t *media;
@property cef_permission_prompt_callback_t *other;
@end
@implementation Ask
@end

static NSMutableDictionary<NSNumber *, Ask *> *g_asks;
static NSMutableDictionary<NSString *, NSNumber *> *g_allowed; // camera and microphone, until the page goes away
static uint32_t g_last;

static NSString *key_of(int page, NSString *origin) { return [NSString stringWithFormat:@"%d %@", page, origin]; }

static void ask(Ask *a, cef_browser_t *b, NSString *kind) {
    if (!g_asks) { g_asks = [NSMutableDictionary new]; g_allowed = [NSMutableDictionary new]; }
    a.page = b->get_identifier(b);
    g_asks[@(++g_last)] = a;
    // The user needs the pointer for the answer.
    if (!is_hidden(b)) pointer_escape();
    push(EV_ASK, a.tab ?: webapp_of(b), g_last, [NSString stringWithFormat:@"%@\t%@", kind, a.origin]);
}

static void answer(NSNumber *ident, bool allow) {
    Ask *a = g_asks[ident];
    if (!a) return;
    // Chromium can report the end of the question inside this call.
    [g_asks removeObjectForKey:ident];
    if (a.media && allow) {
        // Pages often ask again in the same call. The screen needs an answer each time.
        NSString *k = key_of(a.page, a.origin);
        g_allowed[k] = @(g_allowed[k].unsignedIntValue | (a.want & 3));
        a.media->cont(a.media, a.want);
    } else if (a.media) a.media->cancel(a.media);
    // Chromium keeps a "deny" for ever and Vein has no page to change it, so "no" only closes the question.
    else a.other->cont(a.other, allow ? CEF_PERMISSION_RESULT_ACCEPT : CEF_PERMISSION_RESULT_DISMISS);
    REL(a.media); REL(a.other);
}

void asks_drop(int page) {
    pointer_forget(page);
    sheet_drop(page);
    for (NSNumber *k in g_asks.allKeys) if (g_asks[k].page == page) { push(EV_ASK_GONE, g_asks[k].tab, k.unsignedIntValue, nil); answer(k, false); }
    for (NSString *k in g_allowed.allKeys) if ([k hasPrefix:[NSString stringWithFormat:@"%d ", page]]) [g_allowed removeObjectForKey:k];
}

static int CEF_CALLBACK on_media(cef_permission_handler_t *s, cef_browser_t *b, cef_frame_t *f, const cef_string_t *origin, uint32_t want, cef_media_access_callback_t *cb) {
    Ask *a = [Ask new];
    a.tab = tab_of(b);
    a.origin = str(origin);
    a.want = want;
    a.media = cb;
    bool mic = want & CEF_MEDIA_PERMISSION_DEVICE_AUDIO_CAPTURE, camera = want & CEF_MEDIA_PERMISSION_DEVICE_VIDEO_CAPTURE, screen = want & ~3u;
    if (!screen && !(want & ~g_allowed[key_of(b->get_identifier(b), a.origin)].unsignedIntValue)) { cb->cont(cb, want); REL(cb); }
    else if (a.tab || webapp_of(b)) ask(a, b, screen ? @"screen" : camera && mic ? @"camera and microphone" : camera ? @"camera" : @"microphone");
    else { cb->cancel(cb); REL(cb); } // A popup window has no place for the question.
    REL(f); REL(b);
    return 1;
}

static NSString *kind(uint32_t want) {
    switch (want) {
        case CEF_PERMISSION_TYPE_GEOLOCATION: return @"location";
        case CEF_PERMISSION_TYPE_NOTIFICATIONS: return @"notifications";
        case CEF_PERMISSION_TYPE_CLIPBOARD: return @"clipboard";
        case CEF_PERMISSION_TYPE_MULTIPLE_DOWNLOADS: return @"downloads";
        case CEF_PERMISSION_TYPE_LOCAL_NETWORK: return @"network";
        case CEF_PERMISSION_TYPE_LOOPBACK_NETWORK: return @"this mac";
        case CEF_PERMISSION_TYPE_FILE_SYSTEM_ACCESS: return @"files";
        case CEF_PERMISSION_TYPE_STORAGE_ACCESS: case CEF_PERMISSION_TYPE_TOP_LEVEL_STORAGE_ACCESS: return @"cookies";
        case CEF_PERMISSION_TYPE_KEYBOARD_LOCK: return @"keys";
        case CEF_PERMISSION_TYPE_POINTER_LOCK: return @"pointer";
        case CEF_PERMISSION_TYPE_WINDOW_MANAGEMENT: return @"windows";
        default: return @"other";
    }
}

static int CEF_CALLBACK on_prompt(cef_permission_handler_t *s, cef_browser_t *b, uint64_t prompt, const cef_string_t *origin, uint32_t want, cef_permission_prompt_callback_t *cb) {
    Ask *a = [Ask new];
    a.tab = tab_of(b);
    a.origin = str(origin);
    a.prompt = prompt;
    a.other = cb;
    int shown = a.tab || webapp_of(b);
    if (shown) ask(a, b, kind(want)); else REL(cb);
    REL(b);
    return shown;
}

static void CEF_CALLBACK on_dismiss(cef_permission_handler_t *s, cef_browser_t *b, uint64_t prompt, cef_permission_request_result_t result) {
    for (NSNumber *k in g_asks.allKeys) {
        Ask *a = g_asks[k];
        if (!a.other || a.prompt != prompt) continue;
        [g_asks removeObjectForKey:k];
        push(EV_ASK_GONE, a.tab, k.unsignedIntValue, nil);
        REL(a.other);
    }
    REL(b);
}

static cef_permission_handler_t g_ask = {.base = BASE(cef_permission_handler_t), .on_request_media_access_permission = on_media, .on_show_permission_prompt = on_prompt, .on_dismiss_permission_prompt = on_dismiss};
cef_permission_handler_t *CEF_CALLBACK get_ask(cef_client_t *s) { return &g_ask; }

/// The answer of the user to one question.
void vein_permit(uint32_t ident, int32_t allow) { POOL; answer(@(ident), allow != 0); }

/// A page can ask while the user clicks in it again and again. The button works after half a second without a click.
void wake(NSButton *b) {
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC / 2), dispatch_get_main_queue(), ^{
        if (CGEventSourceSecondsSinceLastEventType(kCGEventSourceStateCombinedSessionState, kCGEventLeftMouseDown) < 0.5) wake(b); else b.enabled = YES;
    });
}

/// The question of a page in the window of a web app is a sheet on that window.
void vein_ask(uint64_t page, uint32_t ident, const uint8_t *p, size_t n) {
    POOL;
    cef_browser_host_t *h = host_of(page);
    if (!h) return;
    cef_browser_t *b = h->get_browser(h);
    NSAlert *a = [NSAlert new];
    a.messageText = utf8(p, n);
    // Return does not allow it: the user can type at the moment when the question comes.
    NSButton *yes = [a addButtonWithTitle:@"Allow"];
    yes.keyEquivalent = @"";
    yes.enabled = NO; // `show` in sheet.m turns it on
    [a addButtonWithTitle:@"Don’t Allow"];
    sheet_show(b, a, ^(bool ok) { answer(@(ident), ok); });
    REL(b); REL(h);
}
