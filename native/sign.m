// The sign-in sheet for sites that ask with HTTP. The password goes from the field to Chromium only: never to Blood, a log or an event.
#import "vein.h"

static NSMutableDictionary<NSNumber *, NSAlert *> *g_sheets; // by CEF identifier
static NSMutableSet<NSNumber *> *g_tried;                    // pages that got a password since they last opened

static void show(int page, bool proxy, NSString *host, NSString *realm, bool open, cef_auth_callback_t *cb) {
    if (!g_sheets) { g_sheets = [NSMutableDictionary new]; g_tried = [NSMutableSet new]; }
    NSAlert *a = [NSAlert new];
    a.messageText = [NSString stringWithFormat:proxy ? @"Sign in to the proxy %@" : @"Sign in to %@", host];
    NSMutableArray *lines = [NSMutableArray new];
    if ([g_tried containsObject:@(page)]) [lines addObject:@"The user name or the password was not correct."];
    if (realm.length) [lines addObject:[NSString stringWithFormat:@"The site says: “%@”", realm.length > 80 ? [[realm substringToIndex:80] stringByAppendingString:@"…"] : realm]];
    if (open) [lines addObject:@"This connection is not encrypted. Other people could read the password."];
    a.informativeText = [lines componentsJoinedByString:@"\n"];
    NSTextField *name = [[NSTextField alloc] initWithFrame:NSMakeRect(0, 32, 230, 24)];
    NSSecureTextField *word = [[NSSecureTextField alloc] initWithFrame:NSMakeRect(0, 0, 230, 24)];
    name.placeholderString = @"User name";
    word.placeholderString = @"Password";
    name.accessibilityLabel = name.placeholderString;
    word.accessibilityLabel = word.placeholderString;
    name.contentType = NSTextContentTypeUsername;
    word.contentType = NSTextContentTypePassword;
    name.nextKeyView = word;
    a.accessoryView = [[NSView alloc] initWithFrame:NSMakeRect(0, 0, 230, 56)];
    [a.accessoryView addSubview:name];
    [a.accessoryView addSubview:word];
    [a addButtonWithTitle:@"Sign In"];
    [a addButtonWithTitle:@"Cancel"].keyEquivalent = @"\e";
    [a layout];
    a.window.initialFirstResponder = name;
    [g_sheets[@(page)].window.sheetParent endSheet:g_sheets[@(page)].window returnCode:NSModalResponseCancel];
    g_sheets[@(page)] = a;
    [a beginSheetModalForWindow:g_host.window completionHandler:^(NSModalResponse r) {
        if (g_sheets[@(page)] == a) [g_sheets removeObjectForKey:@(page)];
        if (r == NSAlertFirstButtonReturn) {
            [g_tried addObject:@(page)];
            NSData *n = utf16(name.stringValue), *w = utf16(word.stringValue);
            cef_string_t cn = cstr(n), cw = cstr(w);
            cb->cont(cb, &cn, &cw);
        } else cb->cancel(cb);
        word.stringValue = @"";
        REL(cb);
    }];
}

/// Chromium calls this on its network thread.
int CEF_CALLBACK on_sign_in(cef_request_handler_t *s, cef_browser_t *b, const cef_string_t *origin, int proxy, const cef_string_t *host, int port,
                            const cef_string_t *realm, const cef_string_t *scheme, cef_auth_callback_t *cb) {
    NSURL *from = [NSURL URLWithString:str(origin)];
    NSString *h = str(host), *r = str(realm);
    // A picture from another site could ask for the password of this one.
    if (!b || (!proxy && ![from.host isEqualToString:h])) { REL(cb); REL(b); return 0; }
    int page = b->get_identifier(b);
    bool open = !proxy && ![from.scheme isEqualToString:@"https"];
    NSString *name = port == 80 || port == 443 ? h : [NSString stringWithFormat:@"%@:%d", h, port];
    dispatch_async(dispatch_get_main_queue(), ^{ show(page, proxy, name, r, open, cb); });
    REL(b);
    return 1;
}

/// The page went away: its sheet closes.
void sign_drop(int page) {
    [g_tried removeObject:@(page)];
    NSWindow *w = g_sheets[@(page)].window;
    [w.sheetParent endSheet:w returnCode:NSModalResponseCancel];
}
