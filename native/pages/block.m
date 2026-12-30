// Stops requests to ad and tracker hosts. `assets/block.txt` has one host for each line, in byte order.
#import "vein.h"
#include <os/lock.h>

static NSData *g_file;  // mapped, so the start reads nothing
static NSSet<NSString *> *g_off;
static os_unfair_lock g_lock = OS_UNFAIR_LOCK_INIT; // for g_off: Chromium asks on its network thread

/// Searches the sorted lines. The license lines start with `#`, which sorts before all hosts.
static bool listed(const char *host) {
    const char *t = g_file.bytes;
    size_t lo = 0, hi = g_file.length, n = strlen(host);
    while (lo < hi) {
        size_t at = lo + (hi - lo) / 2;
        while (at > lo && t[at - 1] != '\n') at--;
        const char *end = memchr(t + at, '\n', hi - at);
        size_t len = end ? (size_t)(end - t) - at : hi - at;
        int c = memcmp(t + at, host, MIN(len, n));
        if (!c && len == n) return true;
        if (c < 0 || (!c && len < n)) lo = at + len + 1; else hi = at;
    }
    return false;
}

/// Tests a host and its parents: a.b.example.com, b.example.com, example.com.
static bool any(const char *host, bool (^test)(const char *)) {
    for (const char *h = host; h && strchr(h, '.'); h = strchr(h, '.'), h += h != NULL) if (test(h)) return true;
    return false;
}

/// Copies the host out of an address. Chromium already made it lower case.
static void host_in(const cef_string_t *u, char to[256]) {
    size_t i = 0, n = 0;
    while (i < 8 && i + 2 < u->length && !(u->str[i] == ':' && u->str[i + 1] == '/' && u->str[i + 2] == '/')) i++;
    if (i < 8) for (i += 3; i < u->length && n < 255 && !strchr("/:?#", u->str[i] < 128 ? u->str[i] : '/'); i++) to[n++] = (char)u->str[i];
    // `ads.example.` is the same site as `ads.example`.
    while (n && to[n - 1] == '.') n--;
    to[n] = 0;
}

/// The part that one owner has: ads.example.co.uk -> example.co.uk.
// shortcut: knows only the common second levels, use the public suffix list when a site loses its own files.
static const char *owned(const char *host) {
    const char *p = host + strlen(host), *last = p;
    for (int dots = 0; p > host; p--) {
        if (p[-1] != '.') continue;
        NSString *part = [[NSString alloc] initWithBytes:p length:last - p encoding:NSASCIIStringEncoding];
        if (++dots >= 2 && !(dots == 2 && [@[@"co", @"com", @"net", @"org", @"gov", @"edu", @"ac", @"or", @"ne", @"go"] containsObject:part])) return p;
        last = p - 1;
    }
    return host;
}

struct _cef_resource_request_handler_t *CEF_CALLBACK on_request(cef_request_handler_t *s, cef_browser_t *b, cef_frame_t *f, cef_request_t *r,
        int navigation, int download, const cef_string_t *from, int *stop) {
    POOL;
    char host[256], page[256] = "";
    bool top = f && f->is_main(f);
    cef_string_userfree_t u = r->get_url(r);
    if (u) { host_in(u, host); p_free(u); } else host[0] = 0;
    // The user goes where the user wants, so a tab can open each address.
    if (!(top && navigation) && any(host, ^bool(const char *h) { return listed(h); })) {
        // For the top frame Chromium tells the page itself. Its address can still be the old one now.
        if (top && from && from->str) host_in(from, page);
        cef_frame_t *m = page[0] ? NULL : b->get_main_frame(b);
        if (m && (u = m->get_url(m))) { host_in(u, page); p_free(u); }
        REL(m);
        os_unfair_lock_lock(&g_lock);
        NSSet *off = g_off;
        os_unfair_lock_unlock(&g_lock);
        if (strcmp(owned(host), owned(page)) && ![off containsObject:@"*"] && !any(page, ^bool(const char *h) { return [off containsObject:@(h)]; })) {
            *stop = 1;
            int ident = b->get_identifier(b);
            dispatch_async(dispatch_get_main_queue(), ^{ page_blocked(ident, STOPPED); });
        }
    }
    REL(r); REL(f); REL(b);
    return NULL;
}

// ---- Called from Blood

/// The sites where the user turned the blocker off, one host for each line. Their subdomains count too. `*` = all sites.
void vein_block_off(const uint8_t *hosts, size_t n) {
    POOL;
    NSMutableSet *off = [NSMutableSet new];
    for (NSString *h in [utf8(hosts, n) componentsSeparatedByString:@"\n"]) if (h.length) [off addObject:[h componentsSeparatedByString:@":"][0]];
    if (!g_file) g_file = [NSData dataWithContentsOfURL:[NSBundle.mainBundle URLForResource:@"block" withExtension:@"txt"] options:NSDataReadingMappedAlways error:nil] ?: NSData.data;
    os_unfair_lock_lock(&g_lock);
    g_off = off;
    os_unfair_lock_unlock(&g_lock);
}
