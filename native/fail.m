// The page that a tab shows when a site does not open, or when its page crashed.
#import "vein.h"

static NSMutableDictionary<NSNumber *, NSString *> *g_waiting; // by CEF identifier: the HTML that the next empty error page gets
static NSMutableDictionary<NSNumber *, NSString *> *g_crashed; // by CEF identifier: the address of a page that crashed

static NSString *safe(NSString *s) { return CFBridgingRelease(CFXMLCreateStringByEscapingEntities(NULL, (__bridge CFStringRef)s, NULL)); }

/// `code` 0 = the page crashed.
static NSString *html_of(int code, NSString *url, NSString *detail) {
    NSString *host = [NSURL URLWithString:url].host ?: url, *title, *text, *icon;
    if (!code) {
        title = @"Page crashed";
        text = @"This page had a fault or needed too much memory. Your other tabs still work.";
        icon = @"<path d='M6 3h8l4 4v14H6z'/><path d='M9.5 11v1M14.5 11v1M9 17c1.5-2 4.5-2 6 0'/>";
    } else if (code == ERR_INTERNET_DISCONNECTED) {
        title = @"No internet connection";
        text = @"This Mac is offline. Check the Wi-Fi or the cable, then try again.";
        icon = @"<path d='M2.5 9a14 14 0 0 1 19 0M6 12.7a9 9 0 0 1 12 0M9.3 16.2a4 4 0 0 1 5.4 0M12 19.5v.1M4 3l16 18'/>";
    } else if (code <= ERR_CERT_COMMON_NAME_INVALID && code > ERR_CERT_END) {
        title = @"Connection is not private";
        text = [host stringByAppendingString:@" did not prove who it is. Other people could read what you send, so Vein did not open the page."];
        icon = @"<rect x='5' y='11' width='14' height='10' rx='2'/><path d='M8 11V8a4 4 0 0 1 8 0v3M10.3 14.3l3.4 3.4M13.7 14.3l-3.4 3.4'/>";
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
        title, icon, title, safe(text), again, safe(url), safe(detail)];
}

void CEF_CALLBACK on_error(cef_load_handler_t *s, cef_browser_t *b, cef_frame_t *f, cef_errorcode_t code, const cef_string_t *text, const cef_string_t *url) {
    if (!g_waiting) g_waiting = [NSMutableDictionary new];
    if (f->is_main(f) && code != ERR_ABORTED) {
        g_waiting[@(b->get_identifier(b))] = html_of(code, str(url), str(text));
        push(EV_ADDRESS, tab_of(b), 1, str(url));
    }
    REL(f); REL(b);
}

/// Fills the empty page that Chromium made for the failed address. "Back" and "Reload" then work as on each other page.
void fail_fill(cef_browser_t *b) {
    NSNumber *ident = @(b->get_identifier(b));
    NSString *html = g_waiting[ident];
    if (!html) return;
    [g_waiting removeObjectForKey:ident];
    NSString *json = [[NSString alloc] initWithData:[NSJSONSerialization dataWithJSONObject:html options:NSJSONWritingFragmentsAllowed error:nil] encoding:NSUTF8StringEncoding];
    NSData *d = utf16([NSString stringWithFormat:@"document.open();document.write(%@);document.close()", json]);
    cef_string_t code = cstr(d), none = {0};
    cef_frame_t *f = b->get_main_frame(b);
    if (f) { f->execute_java_script(f, &code, &none, 0); REL(f); }
}

void CEF_CALLBACK on_crash(cef_request_handler_t *s, cef_browser_t *b, cef_termination_status_t status, int code, const cef_string_t *text) {
    if (!g_crashed) g_crashed = [NSMutableDictionary new];
    cef_frame_t *f = b->get_main_frame(b);
    NSString *url = f ? take(f->get_url(f)) : @"";
    int ident = b->get_identifier(b);
    REL(f);
    asks_drop(ident);
    if (url.length && ![url hasPrefix:@"data:"]) {
        g_crashed[@(ident)] = url;
        NSData *html = [html_of(0, url, str(text)) dataUsingEncoding:NSUTF8StringEncoding];
        load_page(b, [@"data:text/html;base64," stringByAppendingString:[html base64EncodedStringWithOptions:0]]);
    }
    REL(b);
}

NSString *crashed(int ident) { return g_crashed[@(ident)]; }
void fail_forget(int ident) { [g_crashed removeObjectForKey:@(ident)]; }
