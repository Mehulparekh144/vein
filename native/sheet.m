// Sheets that belong to one page: the sign-in for sites that ask with HTTP, and the dialogs of JavaScript.
// A password goes from the field to Chromium only: never to Blood, a log or an event.
#import "vein.h"

static NSMutableDictionary<NSNumber *, NSAlert *> *g_sheets; // by CEF identifier
static NSMutableSet<NSNumber *> *g_tried;                    // pages that got a password since they last opened

static void end(int page) {
    NSWindow *w = g_sheets[@(page)].window;
    [w.sheetParent endSheet:w returnCode:NSModalResponseCancel];
}

/// Shows a sheet on the window of the page. `done` gets false for "Cancel", and when the page goes away.
static void show(cef_browser_t *b, NSAlert *a, NSView *first, void (^done)(bool ok)) {
    if (!g_sheets) g_sheets = [NSMutableDictionary new];
    int page = b->get_identifier(b);
    end(page);
    cef_browser_host_t *h = b->get_host(b);
    NSWindow *w = ((__bridge NSView *)h->get_window_handle(h)).window;
    REL(h);
    if (!w) { done(false); return; }
    if (a.buttons.count > 1) a.buttons[1].keyEquivalent = @"\e";
    // A page that asks again and again must not keep the user from "Quit".
    a.window.preventsApplicationTerminationWhenModal = NO;
    [a layout];
    if (first) a.window.initialFirstResponder = first;
    g_sheets[@(page)] = a;
    [a beginSheetModalForWindow:w completionHandler:^(NSModalResponse r) {
        if (g_sheets[@(page)] == a) [g_sheets removeObjectForKey:@(page)];
        done(r == NSAlertFirstButtonReturn);
    }];
}

/// The page went away: its sheet closes.
void sheet_drop(int page) { [g_tried removeObject:@(page)]; end(page); }

static NSString *cut(NSString *s, NSUInteger n) { return s.length > n ? [[s substringToIndex:n] stringByAppendingString:@"…"] : s; }

/// Asks to open a link for another app, for example mailto:. A page can send it without a click. False = Chromium opens the address.
bool ask_app(cef_browser_t *b, NSString *address) {
    NSURL *url = [NSURL URLWithString:address];
    if (!url.scheme || [url.scheme hasPrefix:@"chrome"]
        || [@[@"http", @"https", @"file", @"about", @"data", @"blob", @"javascript", @"view-source", @"devtools", @"filesystem"] containsObject:url.scheme]) return false;
    NSURL *app = [NSWorkspace.sharedWorkspace URLForApplicationToOpenURL:url];
    if (!app || is_gone(b) || g_sheets[@(b->get_identifier(b))]) return true;
    NSAlert *a = [NSAlert new];
    a.messageText = [NSString stringWithFormat:@"Open this link in %@?", app.URLByDeletingPathExtension.lastPathComponent];
    a.informativeText = cut(address, 200);
    [a addButtonWithTitle:@"Open"];
    [a addButtonWithTitle:@"Cancel"];
    show(b, a, nil, ^(bool ok) { if (ok) [NSWorkspace.sharedWorkspace openURL:url]; });
    return true;
}

// ---- Sign in

static void sign_in(cef_browser_t *b, bool proxy, NSString *host, NSString *realm, bool open, cef_auth_callback_t *cb) {
    if (!g_tried) g_tried = [NSMutableSet new];
    NSNumber *page = @(b->get_identifier(b));
    NSAlert *a = [NSAlert new];
    a.messageText = [NSString stringWithFormat:proxy ? @"Sign in to the proxy %@" : @"Sign in to %@", host];
    NSMutableArray *lines = [NSMutableArray new];
    if ([g_tried containsObject:page]) [lines addObject:@"The user name or the password was not correct."];
    if (realm.length) [lines addObject:[NSString stringWithFormat:@"The site says: “%@”", cut(realm, 80)]];
    if (open) [lines addObject:@"This connection is not encrypted. Other people could read the password."];
    a.informativeText = [lines componentsJoinedByString:@"\n"];
    NSTextField *name = [[NSTextField alloc] initWithFrame:NSMakeRect(0, 32, 230, 24)];
    NSSecureTextField *word = [[NSSecureTextField alloc] initWithFrame:NSMakeRect(0, 0, 230, 24)];
    name.placeholderString = name.accessibilityLabel = @"User name";
    word.placeholderString = word.accessibilityLabel = @"Password";
    name.contentType = NSTextContentTypeUsername;
    word.contentType = NSTextContentTypePassword;
    name.nextKeyView = word;
    a.accessoryView = [[NSView alloc] initWithFrame:NSMakeRect(0, 0, 230, 56)];
    [a.accessoryView addSubview:name];
    [a.accessoryView addSubview:word];
    [a addButtonWithTitle:@"Sign In"];
    [a addButtonWithTitle:@"Cancel"];
    show(b, a, name, ^(bool ok) {
        if (ok) {
            [g_tried addObject:page];
            NSData *n = utf16(name.stringValue), *w = utf16(word.stringValue);
            cef_string_t cn = cstr(n), cw = cstr(w);
            cb->cont(cb, &cn, &cw);
        } else cb->cancel(cb);
        word.stringValue = @"";
        REL(cb);
    });
}

/// Chromium calls this on its network thread.
int CEF_CALLBACK on_sign_in(cef_request_handler_t *s, cef_browser_t *b, const cef_string_t *origin, int proxy, const cef_string_t *host, int port,
                            const cef_string_t *realm, const cef_string_t *scheme, cef_auth_callback_t *cb) {
    NSURL *from = [NSURL URLWithString:str(origin)];
    NSString *h = str(host), *r = str(realm);
    // A picture from another site could ask for the password of this one.
    if (!b || (!proxy && ![from.host isEqualToString:h])) { REL(cb); REL(b); return 0; }
    bool open = !proxy && ![from.scheme isEqualToString:@"https"];
    NSString *name = port == 80 || port == 443 ? h : [NSString stringWithFormat:@"%@:%d", h, port];
    dispatch_async(dispatch_get_main_queue(), ^{ sign_in(b, proxy, name, r, open, cb); REL(b); });
    return 1;
}

// ---- Dialogs of JavaScript

static int CEF_CALLBACK on_dialog(cef_jsdialog_handler_t *s, cef_browser_t *b, const cef_string_t *origin, cef_jsdialog_type_t type,
                                  const cef_string_t *text, const cef_string_t *preset, cef_jsdialog_callback_t *cb, int *quiet) {
    if ((*quiet = is_gone(b))) { REL(cb); REL(b); return 0; }
    NSAlert *a = [NSAlert new];
    a.messageText = [([NSURL URLWithString:str(origin)].host ?: @"This page") stringByAppendingString:@" says"];
    a.informativeText = cut(str(text), 1000);
    NSTextField *field = type == JSDIALOGTYPE_PROMPT ? [[NSTextField alloc] initWithFrame:NSMakeRect(0, 0, 230, 24)] : nil;
    field.stringValue = str(preset);
    a.accessoryView = field;
    [a addButtonWithTitle:@"OK"];
    if (type != JSDIALOGTYPE_ALERT) [a addButtonWithTitle:@"Cancel"];
    show(b, a, field, ^(bool ok) {
        NSData *d = utf16(field.stringValue ?: @"");
        cef_string_t answer = cstr(d);
        cb->cont(cb, ok, &answer);
        REL(cb);
    });
    REL(b);
    return 1;
}

static int CEF_CALLBACK on_leave(cef_jsdialog_handler_t *s, cef_browser_t *b, const cef_string_t *text, int reload, cef_jsdialog_callback_t *cb) {
    void (^done)(bool) = ^(bool ok) { cb->cont(cb, ok, NULL); REL(cb); };
    if (is_gone(b)) done(true);
    else {
        NSAlert *a = [NSAlert new];
        a.messageText = reload ? @"Reload this page?" : @"Leave this page?";
        // The page can be in a tab that is not on the screen.
        cef_browser_host_t *h = b->get_host(b);
        cef_navigation_entry_t *e = h->get_visible_navigation_entry(h);
        NSString *title = e ? take(e->get_title(e)) : @"";
        a.informativeText = [NSString stringWithFormat:@"Vein cannot save the changes that you made on %@.", title.length ? [NSString stringWithFormat:@"“%@”", cut(title, 80)] : @"it"];
        REL(e); REL(h);
        [a addButtonWithTitle:reload ? @"Reload" : @"Leave"];
        [a addButtonWithTitle:@"Stay"];
        show(b, a, nil, done);
    }
    REL(b);
    return 1;
}
static void CEF_CALLBACK on_reset(cef_jsdialog_handler_t *s, cef_browser_t *b) { end(b->get_identifier(b)); REL(b); }

static cef_jsdialog_handler_t g_dialog = {.base = BASE(cef_jsdialog_handler_t), .on_jsdialog = on_dialog, .on_before_unload_dialog = on_leave, .on_reset_dialog_state = on_reset};
cef_jsdialog_handler_t *CEF_CALLBACK get_dialog(cef_client_t *s) { return &g_dialog; }
