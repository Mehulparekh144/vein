// Sheets that belong to one page: the sign-in for sites that ask with HTTP, and the dialogs of JavaScript.
// A password goes from the field to Chromium only: never to Blood, a log or an event.
#import "vein.h"

static NSMutableDictionary<NSNumber *, NSAlert *> *g_sheets; // by CEF identifier
static NSMutableSet<NSNumber *> *g_tried;                    // pages that got a password since they last opened

static NSMutableDictionary<NSNumber *, NSArray *> *g_held;   // by CEF identifier: how a sheet of a hidden tab opens, and how it ends

static void end(int page) {
    NSWindow *w = g_sheets[@(page)].window;
    [w.sheetParent endSheet:w returnCode:NSModalResponseCancel];
    void (^done)(bool) = g_held[@(page)][1];
    if (!done) return;
    [g_held removeObjectForKey:@(page)];
    [g_sheets removeObjectForKey:@(page)];
    done(false);
}

void sheet_shown(int page) {
    dispatch_block_t begin = g_held[@(page)][0];
    [g_held removeObjectForKey:@(page)];
    if (begin) begin();
}

bool sheet_waits(int page) { return g_held[@(page)] != nil; }

/// The site for the title of a sheet. A frame can ask from a `data:` page, which has no site.
static NSString *who(cef_browser_t *b, NSString *origin) {
    if ([origin hasPrefix:@"blob:"]) origin = [origin substringFromIndex:5];
    cef_frame_t *f = b->get_main_frame(b);
    NSString *host = [NSURL URLWithString:origin].host, *page = f ? [NSURL URLWithString:take(f->get_url(f))].host : nil;
    REL(f);
    return host.length ? host : !page.length ? @"This page" : origin ? [@"A frame in " stringByAppendingString:page] : page;
}

/// Shows a sheet on the window of the page. `done` gets false for "Cancel", and when the page goes away.
/// A page in a hidden tab waits: its sheet would take the keys that the user types in another page. `now` = the user closes that tab.
static void show(cef_browser_t *b, NSAlert *a, NSView *first, bool now, void (^done)(bool ok)) {
    if (!g_sheets) { g_sheets = [NSMutableDictionary new]; g_held = [NSMutableDictionary new]; }
    // A new sheet would answer "Stay" for the user to "Leave this page?", which has `now`.
    if (!now && is_leaving(b)) { done(false); return; }
    int page = b->get_identifier(b);
    end(page);
    NSWindow *w = window_of(b);
    if (!w) { done(false); return; }
    if (a.buttons.count > 1) a.buttons[1].keyEquivalent = @"\e";
    // A page that asks again and again must not keep the user from "Quit".
    a.window.preventsApplicationTerminationWhenModal = NO;
    [a layout];
    if (first) a.window.initialFirstResponder = first;
    g_sheets[@(page)] = a;
    dispatch_block_t begin = ^{
        [a beginSheetModalForWindow:w completionHandler:^(NSModalResponse r) {
            if (g_sheets[@(page)] == a) [g_sheets removeObjectForKey:@(page)];
            done(r == NSAlertFirstButtonReturn);
        }];
    };
    if (is_hidden(b) && !now) g_held[@(page)] = @[begin, done]; else begin();
}

/// The page went away: its sheet closes.
void sheet_drop(int page) { [g_tried removeObject:@(page)]; end(page); }

// A site can ask without an end, also with a new page each time. By CEF identifier: the site that asked last, and the site that may not ask again.
static NSMutableDictionary<NSNumber *, NSString *> *g_asked, *g_quiet;

static NSString *site_of(cef_browser_t *b) {
    cef_frame_t *f = b->get_main_frame(b);
    NSString *host = f ? [NSURL URLWithString:take(f->get_url(f))].host : nil;
    REL(f);
    return host ?: @"";
}

static bool is_quiet(cef_browser_t *b) { return [g_quiet[@(b->get_identifier(b))] isEqualToString:site_of(b)]; }

/// Shows a question of the page. From the second one on, the user can block the next ones.
static void show_page(cef_browser_t *b, NSAlert *a, NSView *first, void (^done)(bool ok)) {
    if (!g_asked) { g_asked = [NSMutableDictionary new]; g_quiet = [NSMutableDictionary new]; }
    NSNumber *page = @(b->get_identifier(b));
    NSString *site = site_of(b);
    a.showsSuppressionButton = [g_asked[page] isEqualToString:site];
    a.suppressionButton.title = @"Block more questions from this site";
    g_asked[page] = site;
    show(b, a, first, false, ^(bool ok) {
        if (a.suppressionButton.state == NSControlStateValueOn) g_quiet[page] = site;
        done(ok);
    });
}

void sheet_show(cef_browser_t *b, NSAlert *a, void (^done)(bool ok)) { show(b, a, nil, false, done); }

/// The tab is gone.
void sheet_forget(int page) { [g_asked removeObjectForKey:@(page)]; [g_quiet removeObjectForKey:@(page)]; }

NSString *cut(NSString *s, NSUInteger n) { return s.length > n ? [[s substringToIndex:[s rangeOfComposedCharacterSequenceAtIndex:n].location] stringByAppendingString:@"…"] : s; }

/// Asks to open a link for another app, for example mailto:. A page can send it without a click. False = Chromium opens the address.
bool ask_app(cef_browser_t *b, NSString *address, bool click) {
    NSURL *url = [NSURL URLWithString:address];
    if (!url.scheme || [url.scheme hasPrefix:@"chrome"]
        || [@[@"http", @"https", @"file", @"about", @"data", @"blob", @"javascript", @"view-source", @"devtools", @"filesystem"] containsObject:url.scheme]) return false;
    NSURL *app = [NSWorkspace.sharedWorkspace URLForApplicationToOpenURL:url];
    if (!app || is_gone(b) || (!click && is_quiet(b)) || is_hidden(b) || g_sheets[@(b->get_identifier(b))]) return true;
    NSAlert *a = [NSAlert new];
    a.messageText = [NSString stringWithFormat:@"Open this link in %@?", app.URLByDeletingPathExtension.lastPathComponent];
    a.informativeText = [NSString stringWithFormat:@"%@ asks for this.\n%@", who(b, nil), cut(address, 200)];
    NSButton *yes = [a addButtonWithTitle:@"Open"];
    // The user can type at the moment when the question comes. A page can also ask at the moment of a click.
    if (!click) yes.keyEquivalent = @"";
    yes.enabled = NO;
    wake(yes);
    [a addButtonWithTitle:@"Cancel"];
    show_page(b, a, nil, ^(bool ok) { if (ok) [NSWorkspace.sharedWorkspace openURL:url]; });
    return true;
}

// ---- Sign in

static void sign_in(cef_browser_t *b, bool proxy, NSString *host, NSString *realm, bool open, cef_auth_callback_t *cb) {
    if (is_gone(b)) { cb->cancel(cb); REL(cb); return; }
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
    show(b, a, name, false, ^(bool ok) {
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
    if ((*quiet = is_gone(b) || is_quiet(b))) { REL(cb); REL(b); return 0; }
    NSAlert *a = [NSAlert new];
    a.messageText = [who(b, str(origin)) stringByAppendingString:@" says"];
    a.informativeText = cut(str(text), 1000);
    NSTextField *field = type == JSDIALOGTYPE_PROMPT ? [[NSTextField alloc] initWithFrame:NSMakeRect(0, 0, 230, 24)] : nil;
    field.stringValue = str(preset);
    a.accessoryView = field;
    [a addButtonWithTitle:@"OK"];
    if (type != JSDIALOGTYPE_ALERT) [a addButtonWithTitle:@"Cancel"];
    show_page(b, a, field, ^(bool ok) {
        NSData *d = utf16(field.stringValue ?: @"");
        cef_string_t answer = cstr(d);
        cb->cont(cb, ok, &answer);
        REL(cb);
    });
    REL(b);
    return 1;
}

void leave_ask(cef_browser_t *b, bool reload, void (^done)(bool ok)) {
    NSAlert *a = [NSAlert new];
    a.messageText = reload ? @"Reload this page?" : @"Leave this page?";
    // The page can be in a tab that is not on the screen.
    cef_browser_host_t *h = b->get_host(b);
    cef_navigation_entry_t *e = h->get_visible_navigation_entry(h);
    NSString *title = e ? take(e->get_title(e)) : @"";
    if (!title.length) title = site_of(b);
    a.informativeText = [NSString stringWithFormat:@"Vein cannot save the changes that you made on %@.", title.length ? [NSString stringWithFormat:@"“%@”", cut(title, 80)] : @"it"];
    REL(e); REL(h);
    [a addButtonWithTitle:reload ? @"Reload" : @"Leave"];
    [a addButtonWithTitle:@"Stay"];
    show(b, a, nil, true, done);
}

static int CEF_CALLBACK on_leave(cef_jsdialog_handler_t *s, cef_browser_t *b, const cef_string_t *text, int reload, cef_jsdialog_callback_t *cb) {
    void (^done)(bool) = ^(bool ok) { cb->cont(cb, ok, NULL); REL(cb); };
    int ident = b->get_identifier(b);
    if (is_gone(b)) done(true);
    else if (stays_awake(b)) done(false);
    else leave_ask(b, reload, ^(bool ok) {
        if (!ok) page_answers(ident, false);
        done(ok);
    });
    REL(b);
    return 1;
}
// Chromium also calls this after a dialog that got no sheet. "Leave this page?" must stay then. A new page closes it in `on_start`.
static void CEF_CALLBACK on_reset(cef_jsdialog_handler_t *s, cef_browser_t *b) { if (!is_leaving(b)) end(b->get_identifier(b)); REL(b); }

static cef_jsdialog_handler_t g_dialog = {.base = BASE(cef_jsdialog_handler_t), .on_jsdialog = on_dialog, .on_before_unload_dialog = on_leave, .on_reset_dialog_state = on_reset};
cef_jsdialog_handler_t *CEF_CALLBACK get_dialog(cef_client_t *s) { return &g_dialog; }
