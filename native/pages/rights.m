// The rights that the user gave to sites with a yes to a question in `ask.m`, and how to take one back. Chromium keeps them in the preferences of each profile.
#import "vein.h"
#include <dlfcn.h>
#include "include/capi/cef_request_context_capi.h"

/// The names of `Question.about`, and where Chromium keeps the yes. Camera and microphone are not here: they end with the page.
/// Do not add GEOLOCATION_WITH_OPTIONS or a type without a preference: `get_content_setting` and `set_content_setting` crash there.
static const struct { __unsafe_unretained NSString *kind, *kept; cef_content_setting_types_t type; } KINDS[] = {
    {@"location", @"geolocation", CEF_CONTENT_SETTING_TYPE_GEOLOCATION},
    {@"notifications", @"notifications", CEF_CONTENT_SETTING_TYPE_NOTIFICATIONS},
    {@"clipboard", @"clipboard", CEF_CONTENT_SETTING_TYPE_CLIPBOARD_READ_WRITE},
    {@"downloads", @"automatic_downloads", CEF_CONTENT_SETTING_TYPE_AUTOMATIC_DOWNLOADS},
    {@"network", @"local_network", CEF_CONTENT_SETTING_TYPE_LOCAL_NETWORK},
    {@"this mac", @"loopback_network", CEF_CONTENT_SETTING_TYPE_LOOPBACK_NETWORK},
    {@"files", @"file_system_access_extended_permission", CEF_CONTENT_SETTING_TYPE_FILE_SYSTEM_ACCESS_EXTENDED_PERMISSION},
    {@"cookies", @"storage_access", CEF_CONTENT_SETTING_TYPE_STORAGE_ACCESS},
    {@"cookies", @"top_level_storage_access", CEF_CONTENT_SETTING_TYPE_TOP_LEVEL_STORAGE_ACCESS},
    {@"keys", @"keyboard_lock", CEF_CONTENT_SETTING_TYPE_KEYBOARD_LOCK},
    {@"pointer", @"pointer_lock", CEF_CONTENT_SETTING_TYPE_POINTER_LOCK},
    {@"windows", @"window_placement", CEF_CONTENT_SETTING_TYPE_WINDOW_MANAGEMENT},
    {@"other", @"local_fonts", CEF_CONTENT_SETTING_TYPE_LOCAL_FONTS},
    {@"other", @"midi_sysex", CEF_CONTENT_SETTING_TYPE_MIDI_SYSEX},
    {@"other", @"idle_detection", CEF_CONTENT_SETTING_TYPE_IDLE_DETECTION},
    {@"other", @"captured_surface_control", CEF_CONTENT_SETTING_TYPE_CAPTURED_SURFACE_CONTROL},
    {@"other", @"hand_tracking", CEF_CONTENT_SETTING_TYPE_HAND_TRACKING},
    {@"other", @"ar", CEF_CONTENT_SETTING_TYPE_AR},
    {@"other", @"vr", CEF_CONTENT_SETTING_TYPE_VR},
};

/// The origin of an address or of a pattern such as `https://[*.]site.com:443`. nil = not a site.
static NSString *origin_of(NSString *text) {
    NSURLComponents *u = [NSURLComponents componentsWithString:[text stringByReplacingOccurrencesOfString:@"[*.]" withString:@""]];
    int usual = [u.scheme isEqual:@"https"] ? 443 : [u.scheme isEqual:@"http"] ? 80 : 0;
    if (!usual || !u.percentEncodedHost.length) return nil;
    return [NSString stringWithFormat:@"%@://%@%@", u.scheme, u.percentEncodedHost, u.port && u.port.intValue != usual ? [NSString stringWithFormat:@":%@", u.port] : @""];
}

/// The context of a profile that runs. The caller releases it. NULL = it does not run.
static cef_request_context_t *running(uint64_t home) {
    cef_request_context_t *c = NULL;
    if (!running_home(home, &c)) return NULL;
    if (c) { ADD(&c->base); return c; }
    NSString *fw = [NSBundle.mainBundle.privateFrameworksPath stringByAppendingPathComponent:@"Chromium Embedded Framework.framework/Chromium Embedded Framework"];
    void *lib = dlopen(fw.fileSystemRepresentation, RTLD_LAZY | RTLD_LOCAL | RTLD_FIRST | RTLD_NOLOAD);
    __typeof__(&cef_request_context_get_global_context) first = lib ? dlsym(lib, "cef_request_context_get_global_context") : NULL;
    return first ? first() : NULL;
}

/// The sites of the open private pages.
static NSArray<NSString *> *private_sites(void) {
    NSMutableArray<NSString *> *pages = [NSMutableArray new];
    for (NSView *v in g_host.subviews) {
        cef_browser_host_t *h = host_under(v);
        if (!h) continue;
        cef_browser_t *b = h->get_browser(h);
        if (home_of(b) == 1) {
            cef_frame_t *f = b->get_main_frame(b);
            NSString *site = f ? origin_of(take(f->get_url(f))) : nil;
            if (site) [pages addObject:site];
            REL(f);
        }
        REL(b); REL(h);
    }
    return pages;
}

/// The keys "site,page" below this name. The page is `*` when the right counts on each page.
static NSArray<NSString *> *kept(cef_request_context_t *c, NSString *name) {
    NSMutableArray *out = [NSMutableArray new];
    NSData *d = utf16([@"profile.content_settings.exceptions." stringByAppendingString:name]);
    cef_string_t key = cstr(d);
    cef_value_t *v = c->base.get_preference(&c->base, &key);
    cef_dictionary_value_t *all = v ? v->get_dictionary(v) : NULL;
    cef_string_list_t keys = p_list_new();
    if (all) all->get_keys(all, keys);
    cef_string_t k = {0};
    for (size_t i = 0; p_list_value(keys, i, &k); i++) [out addObject:str(&k)];
    if (k.dtor) k.dtor(k.str);
    p_list_free(keys);
    REL(all); REL(v);
    return out;
}

/// One line "origin\tkind" for each right. Takes the right with the line `end` back.
static NSSet<NSString *> *rights(uint64_t home, NSString *end) {
    NSMutableSet<NSString *> *lines = [NSMutableSet new];
    cef_request_context_t *c = running(home);
    if (!c) return lines;
    NSArray<NSString *> *pages = home == 1 ? private_sites() : @[];
    for (size_t i = 0; i < sizeof KINDS / sizeof *KINDS; i++) {
        // The private space keeps its rights only in memory, and its preferences show the ones of the first profile. So ask for the sites of its pages too.
        // shortcut: a private site without an open page is not in the list. Keep the yes in ask.m when a user needs it.
        NSArray<NSString *> *keys = kept(c, KINDS[i].kept);
        for (NSString *key in [keys arrayByAddingObjectsFromArray:pages]) {
            NSArray<NSString *> *part = [key componentsSeparatedByString:@","];
            NSString *site = origin_of(part[0]), *page = origin_of(part.lastObject) ?: site;
            if (!site) continue;
            NSData *d = utf16(site), *e = utf16(page);
            cef_string_t asks = cstr(d), top = cstr(e);
            // The preference also has each "no", and rights that are over.
            if (c->get_content_setting(c, &asks, &top, KINDS[i].type) != CEF_CONTENT_SETTING_VALUE_ALLOW) continue;
            NSString *line = [NSString stringWithFormat:@"%@\t%@", site, KINDS[i].kind];
            [lines addObject:line];
            // The private space takes some rights from the first profile. There the default is a yes again, so it gets a rule of its own.
            if ([line isEqualToString:end]) c->set_content_setting(c, &asks, &top, KINDS[i].type, home == 1 ? CEF_CONTENT_SETTING_VALUE_ASK : CEF_CONTENT_SETTING_VALUE_DEFAULT);
        }
    }
    REL(&c->base);
    return lines;
}

/// What the sites of a profile may do: "origin\tkind" lines, sorted, with "\n" between them. The answer is the length. Lines that do not fit are left out.
uint64_t vein_rights(uint64_t home, uint8_t *out, size_t n) {
    POOL;
    size_t at = 0;
    for (NSString *line in [rights(home, nil).allObjects sortedArrayUsingSelector:@selector(compare:)]) {
        NSData *d = [at ? [@"\n" stringByAppendingString:line] : line dataUsingEncoding:NSUTF8StringEncoding];
        if (d.length > n - at) break;
        memcpy(out + at, d.bytes, d.length);
        at += d.length;
    }
    return at;
}

/// 1 = the profile runs, so an empty `vein_rights` means that no site has a right.
int32_t vein_runs(uint64_t home) {
    POOL;
    cef_request_context_t *c;
    return running_home(home, &c);
}

/// Takes the right in this line of `vein_rights` back. The site must ask again.
void vein_revoke(uint64_t home, const uint8_t *line, size_t n) { POOL; rights(home, utf8(line, n)); }
