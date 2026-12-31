// The page that a tab shows when a site does not open, or when its page crashed.
#import "vein.h"

static NSMutableDictionary<NSNumber *, NSString *> *g_waiting; // by CEF identifier: the JavaScript for the next error page of Chromium
static NSMutableDictionary<NSNumber *, NSURL *> *g_server;    // by CEF identifier: the next error page is for a server on this Mac that does not run
static NSMutableDictionary<NSNumber *, NSString *> *g_crashed; // by CEF identifier: the address of a page that crashed

static NSString *safe(NSString *s) { return CFBridgingRelease(CFXMLCreateStringByEscapingEntities(NULL, (__bridge CFStringRef)s, NULL)); }

/// Not an error of Chromium: those are below 0.
enum { VEIN_STOPPED = 1 };

/// `code` 0 = the page crashed. For VEIN_STOPPED, `detail` is the name of the tab, which stays.
static NSString *html_of(int code, NSString *url, NSString *detail) {
    NSString *host = [NSURL URLWithString:url].host ?: url, *title, *text, *icon;
    if (!code) {
        title = @"Page crashed";
        text = @"This page had a fault or needed too much memory. Your other tabs still work. To report it, use the menu Help.";
        icon = @"<path d='M6 3h8l4 4v14H6z'/><path d='M9.5 11v1M14.5 11v1M9 17c1.5-2 4.5-2 6 0'/>";
    } else if (code == VEIN_STOPPED) {
        title = @"Vein stopped on this page";
        text = @"Vein did not load it again. Your other tabs still work, and nothing is lost.";
        icon = @"<path d='M6 3h8l4 4v14H6z'/><path d='M9.5 11v1M14.5 11v1M9 17c1.5-2 4.5-2 6 0'/>";
    } else if (code == ERR_INTERNET_DISCONNECTED) {
        title = @"No internet connection";
        text = @"This Mac is offline. Check the Wi-Fi or the cable, then try again.";
        icon = @"<path d='M2.5 9a14 14 0 0 1 19 0M6 12.7a9 9 0 0 1 12 0M9.3 16.2a4 4 0 0 1 5.4 0M12 19.5v.1M4 3l16 18'/>";
    } else if (code == ERR_CONNECTION_REFUSED && is_local(host)) {
        title = @"No server here yet";
        text = [NSString stringWithFormat:@"Nothing runs at %@%@. Start your server: this page then opens by itself.", host, [NSURL URLWithString:url].port ? [@":" stringByAppendingFormat:@"%@", [NSURL URLWithString:url].port] : @""];
        icon = @"<rect x='4' y='4.5' width='16' height='6.5' rx='2'/><rect x='4' y='13' width='16' height='6.5' rx='2'/><path d='M7.5 7.7v.1M7.5 16.2v.1'/>";
    } else {
        title = @"Page did not open";
        text = code == ERR_NAME_NOT_RESOLVED ? [NSString stringWithFormat:@"There is no site with the name %@. Check the address for a spelling mistake.", host]
                                             : [host stringByAppendingString:@" does not answer. Try again in a moment, or check the address."];
        icon = @"<circle cx='12' cy='12' r='9'/><path d='M12 7.5v5.5M12 16.5v.1'/>";
    }
    // Only a web address becomes a link: nothing else may run from here.
    NSString *again = [url hasPrefix:@"http://"] || [url hasPrefix:@"https://"] ? [NSString stringWithFormat:@"<a href=\"%@\">Try Again</a>", safe(url)] : @"";
    return [NSString stringWithFormat:@"<!doctype html><html lang=en><meta charset=utf-8><title>%@</title><style>"
        ":root{color-scheme:light dark;--ink:22,22,26;--page:#fff}@media(prefers-color-scheme:dark){:root{--ink:255,255,255;--page:#1c1c1f}}"
        "body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--page);color:rgb(var(--ink),.94);font:15px/1.5 system-ui;-webkit-font-smoothing:antialiased}"
        "main{max-width:26em;padding:24px 24px 12vh;text-align:center;overflow-wrap:anywhere}"
        "svg{width:44px;height:44px;fill:none;stroke:rgb(var(--ink),.62);stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}"
        "h1{font-size:22px;font-weight:600;letter-spacing:-.01em;margin:14px 0 6px}p{margin:0;color:rgb(var(--ink),.78);text-wrap:pretty}"
        "a{display:inline-block;margin:22px 0 18px;padding:8px 18px;border-radius:9px;background:rgb(var(--ink),.08);color:inherit;font-weight:500;text-decoration:none}"
        "a:hover{background:rgb(var(--ink),.12)}a:active{background:rgb(var(--ink),.17)}a:focus-visible{outline:2px solid;outline-offset:2px}"
        "small{display:block;font-size:12px;color:rgb(var(--ink),.62)}"
        "</style><main><svg viewBox='0 0 24 24' aria-hidden=true>%@</svg><h1>%@</h1><p>%@</p>%@<small>%@<br>%@</small></main>",
        code == VEIN_STOPPED ? safe(detail) : title, icon, title, safe(text), again, safe(url), code == VEIN_STOPPED ? @"" : safe(detail)];
}

void CEF_CALLBACK on_error(cef_load_handler_t *s, cef_browser_t *b, cef_frame_t *f, cef_errorcode_t code, const cef_string_t *text, const cef_string_t *url) {
    if (!g_waiting) { g_waiting = [NSMutableDictionary new]; g_server = [NSMutableDictionary new]; }
    if (f->is_main(f) && code != ERR_ABORTED && !serve_again(b)) {
        // For a wrong certificate, a site without HTTPS and a name like that of a known site, Chromium has its own warning, which knows when the user can go on.
        // Only the advertisement for Chrome goes.
        bool warning = (code <= ERR_CERT_COMMON_NAME_INVALID && code > ERR_CERT_END) || code == ERR_BLOCKED_BY_CLIENT;
        NSData *html = warning ? nil : [NSJSONSerialization dataWithJSONObject:html_of(code, str(url), str(text)) options:NSJSONWritingFragmentsAllowed error:nil];
        g_waiting[@(b->get_identifier(b))] = warning ? @"document.getElementById('enhanced-protection-message')?.remove()"
            : [NSString stringWithFormat:@"document.open();document.write(%@);document.close()", [[NSString alloc] initWithData:html encoding:NSUTF8StringEncoding]];
        NSURL *at = [NSURL URLWithString:str(url)];
        g_server[@(b->get_identifier(b))] = code == ERR_CONNECTION_REFUSED && is_local(at.host) ? at : nil;
        push(EV_ADDRESS, tab_of(b), 1, without_user(str(url)));
    }
    REL(f); REL(b);
}

/// Changes the page that Chromium made for the failed address. "Back" and "Reload" then work as on each other page.
void fail_fill(cef_browser_t *b) {
    NSNumber *ident = @(b->get_identifier(b));
    NSString *js = g_waiting[ident];
    if (!js) return;
    [g_waiting removeObjectForKey:ident];
    if (g_server[ident]) local_wait(ident.intValue, g_server[ident]);
    [g_server removeObjectForKey:ident];
    NSData *d = utf16(js);
    cef_string_t code = cstr(d), none = {0};
    cef_frame_t *f = b->get_main_frame(b);
    if (f) { f->execute_java_script(f, &code, &none, 0); REL(f); }
}

static NSString *data_of(NSString *html) { return [@"data:text/html;base64," stringByAppendingString:[[html dataUsingEncoding:NSUTF8StringEncoding] base64EncodedStringWithOptions:0]]; }
NSString *stopped_page(NSString *name, NSString *url) { return data_of(html_of(VEIN_STOPPED, url, name)); }
void fail_keep(int ident, NSString *url) {
    if (!g_crashed) g_crashed = [NSMutableDictionary new];
    g_crashed[@(ident)] = url;
}

void CEF_CALLBACK on_crash(cef_request_handler_t *s, cef_browser_t *b, cef_termination_status_t status, int code, const cef_string_t *text) {
    cef_frame_t *f = b->get_main_frame(b);
    NSString *url = f ? take(f->get_url(f)) : @"";
    int ident = b->get_identifier(b);
    REL(f);
    asks_drop(ident);
    if (url.length && ![url hasPrefix:@"data:"] && !serve_again(b)) {
        fail_keep(ident, url);
        load_page(b, data_of(html_of(0, url, str(text))));
    }
    REL(b);
}

NSString *crashed(int ident) { return g_crashed[@(ident)]; }
void fail_forget(int ident) { [g_crashed removeObjectForKey:@(ident)]; }
