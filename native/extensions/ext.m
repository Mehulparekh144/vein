// Extensions: gets one from the Chrome Web Store, asks the user, and lets Chromium's own page for extensions install it.
#import "vein.h"
#include "include/capi/cef_dialog_handler_capi.h"
#include "include/capi/views/cef_browser_view_capi.h"
#include "include/capi/views/cef_window_capi.h"
#include "include/cef_version.h"

extern __typeof__(&cef_browser_view_create) p_view;
extern __typeof__(&cef_window_create_top_level) p_window;

static NSString *ext_dir(NSString *ident) { return [g_library stringByAppendingPathComponent:[@"Extensions" stringByAppendingPathComponent:ident]]; }

NSImage *ext_icon(NSString *ident) {
    NSData *px = [NSData dataWithContentsOfFile:[ext_dir(ident) stringByAppendingPathComponent:@"vein.rgba"]];
    if (px.length != 64 * 64 * 4) return [NSImage imageWithSystemSymbolName:@"puzzlepiece.extension" accessibilityDescription:nil];
    NSBitmapImageRep *rep = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL pixelsWide:64 pixelsHigh:64 bitsPerSample:8 samplesPerPixel:4
        hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bitmapFormat:NSBitmapFormatAlphaNonpremultiplied bytesPerRow:256 bitsPerPixel:32];
    memcpy(rep.bitmapData, px.bytes, px.length);
    NSImage *icon = [[NSImage alloc] initWithSize:NSMakeSize(16, 16)];
    [icon addRepresentation:rep];
    return icon;
}

// ---- Chromium's page for extensions. Only a window of Chrome has it, so this window never shows. One job at a time.

@interface Job : NSObject
@property uint64_t home;
@property NSString *page, *js, *folder; // `folder` = the answer when the page asks for one
@property (copy) void (^done)(NSString *);
@end
@implementation Job
@end
static NSMutableArray<Job *> *g_jobs;
static cef_browser_t *g_manager;
static cef_browser_view_t *g_view;
static bool g_ended, g_opened; // the page of the job is there
static NSString *const EARLY = @"The profile is not ready";
static void next_job(void), close_window(void);

/// Only the page of the job counts. An extension can open more pages from it.
static bool of_job(cef_browser_t *b) { return g_manager && g_manager->get_identifier(g_manager) == b->get_identifier(b); }

/// The answer of a job. Only the first one counts. A job that still waits can end too, and then the open page is not its own.
static void finish(Job *j, NSString *bad) {
    void (^done)(NSString *) = j.done;
    j.done = nil;
    if (!done || g_ended) return;
    done(bad);
    if (j == g_jobs.firstObject) { if (g_manager) close_window(); else next_job(); }
}
static void limit(Job *j, NSUInteger jobs) {
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, jobs * (testing() ? 5 : 30) * NSEC_PER_SEC), dispatch_get_main_queue(), ^{ finish(j, @"The extension did not answer"); });
}

static void CEF_CALLBACK on_result(cef_dev_tools_message_observer_t *s, cef_browser_t *b, int ident, int ok, const void *p, size_t n) {
    NSData *d = [NSData dataWithBytes:p length:n];
    bool ours = of_job(b);
    REL(b);
    if (ident != 7 || !g_jobs.count || !ours) return;
    NSDictionary *r = [NSJSONSerialization JSONObjectWithData:d options:0 error:nil];
    // An extension can load the page again before it answers. Then `ok` is 0.
    NSString *bad = !ok ? [r[@"message"] description] ?: @"error" : r[@"exceptionDetails"] ? [r[@"result"][@"description"] description] ?: @"error" : [r[@"result"][@"value"] description] ?: @"";
    Job *j = g_jobs[0];
    dispatch_async(dispatch_get_main_queue(), ^{ finish(j, bad); });
}
static cef_dev_tools_message_observer_t g_observer = {.base = BASE(cef_dev_tools_message_observer_t), .on_dev_tools_method_result = on_result};
/// The page is there. Its end of loading is too late: an extension can ask for more loads, and then the end does not come.
static void CEF_CALLBACK on_page(cef_load_handler_t *s, cef_browser_t *b, cef_frame_t *f, cef_transition_type_t how) {
    if (g_jobs.count && g_jobs[0].done && of_job(b) && f->is_main(f) && [take(f->get_url(f)) isEqualToString:g_jobs[0].page]) {
        g_opened = true;
        NSDictionary *m = @{@"id": @7, @"method": @"Runtime.evaluate", @"params": @{@"expression": g_jobs[0].js, @"awaitPromise": @YES, @"returnByValue": @YES, @"userGesture": @YES}};
        NSData *d = [NSJSONSerialization dataWithJSONObject:m options:0 error:nil];
        cef_browser_host_t *h = b->get_host(b);
        h->send_dev_tools_message(h, d.bytes, d.length);
        REL(h);
    }
    REL(f); REL(b);
}
/// The page does not open, for example because the extension has no files. A load that another one stops (ERR_ABORTED) is not the end.
static void CEF_CALLBACK on_no_page(cef_load_handler_t *s, cef_browser_t *b, cef_frame_t *f, cef_errorcode_t code, const cef_string_t *text, const cef_string_t *url) {
    if (g_jobs.count && of_job(b) && f->is_main(f) && code != ERR_ABORTED && [str(url) isEqualToString:g_jobs[0].page]) {
        Job *j = g_jobs[0];
        dispatch_async(dispatch_get_main_queue(), ^{ finish(j, @"The page did not open"); });
    }
    REL(f); REL(b);
}
/// An extension knows the number of this tab. It can try to move it to its own site, or load it again and again. Then a job would end without its work, so the page loads one time.
static int CEF_CALLBACK on_browse(cef_request_handler_t *s, cef_browser_t *b, cef_frame_t *f, cef_request_t *r, int gesture, int redirect) {
    bool moves = f->is_main(f) && (g_opened || !g_jobs.firstObject.done || ![take(r->get_url(r)) isEqualToString:g_jobs.firstObject.page]);
    REL(r); REL(f); REL(b);
    return moves;
}
static int CEF_CALLBACK on_folder(cef_dialog_handler_t *s, cef_browser_t *b, cef_file_dialog_mode_t mode, const cef_string_t *title, const cef_string_t *path,
                                  cef_string_list_t kinds, cef_string_list_t ends, cef_string_list_t names, cef_file_dialog_callback_t *cb) {
    NSData *d = utf16(g_jobs.firstObject.folder ?: @"");
    cef_string_t dir = cstr(d);
    cef_string_list_t list = p_list_new();
    p_list_add(list, &dir);
    cb->cont(cb, list);
    p_list_free(list);
    REL(cb); REL(b);
    return 1;
}
static cef_registration_t *g_seen;
static void CEF_CALLBACK on_made(cef_life_span_handler_t *s, cef_browser_t *b) {
    g_live++;
    cef_browser_host_t *h = b->get_host(b);
    if (g_manager) { h->close_browser(h, 1); REL(h); REL(b); return; }
    g_manager = b;
    g_seen = h->add_dev_tools_message_observer(h, &g_observer);
    REL(h);
}
static int CEF_CALLBACK no_popup(cef_life_span_handler_t *s, cef_browser_t *b, cef_frame_t *f, int id, const cef_string_t *url, const cef_string_t *name, cef_window_open_disposition_t how, int gesture,
                                 const cef_popup_features_t *size, cef_window_info_t *window, cef_client_t **client, cef_browser_settings_t *settings, cef_dictionary_value_t **more, int *no_js) { REL(f); REL(b); return 1; }
static void CEF_CALLBACK on_end(cef_life_span_handler_t *s, cef_browser_t *b) {
    if (!of_job(b)) { REL(b); g_live--; return; }
    REL(g_seen); REL(g_manager); REL(b);
    g_seen = NULL;
    g_manager = NULL;
    g_live--;
    Job *j = g_jobs.firstObject;
    void (^done)(NSString *) = g_ended ? nil : j.done;
    j.done = nil;
    // The job stays first in the list until its end, so a job that `done` adds waits.
    dispatch_async(dispatch_get_main_queue(), ^{ if (done) done(@"The extension closed the page"); if (g_jobs.count) [g_jobs removeObjectAtIndex:0]; next_job(); });
}
static cef_load_handler_t g_load = {.base = BASE(cef_load_handler_t), .on_load_start = on_page, .on_load_error = on_no_page};
static cef_dialog_handler_t g_dialog = {.base = BASE(cef_dialog_handler_t), .on_file_dialog = on_folder};
static cef_life_span_handler_t g_life = {.base = BASE(cef_life_span_handler_t), .on_before_popup = no_popup, .on_after_created = on_made, .on_before_close = on_end};
static cef_request_handler_t g_request = {.base = BASE(cef_request_handler_t), .on_before_browse = on_browse};
static cef_request_handler_t *CEF_CALLBACK get_request(cef_client_t *s) { return &g_request; }
static cef_load_handler_t *CEF_CALLBACK get_load(cef_client_t *s) { return &g_load; }
static cef_dialog_handler_t *CEF_CALLBACK get_folder(cef_client_t *s) { return &g_dialog; }
static cef_life_span_handler_t *CEF_CALLBACK get_life(cef_client_t *s) { return &g_life; }
static cef_client_t g_client = {.base = BASE(cef_client_t), .get_load_handler = get_load, .get_request_handler = get_request, .get_life_span_handler = get_life, .get_dialog_handler = get_folder};

static cef_runtime_style_t CEF_CALLBACK page_style(cef_browser_view_delegate_t *s) { return CEF_RUNTIME_STYLE_CHROME; }
static cef_runtime_style_t CEF_CALLBACK window_style(cef_window_delegate_t *s) { return CEF_RUNTIME_STYLE_CHROME; }
static void CEF_CALLBACK on_window(cef_window_delegate_t *s, cef_window_t *w) { w->base.add_child_view(&w->base, &g_view->base); REL(&w->base.base); }
// Without this answer the window stays when its page closes, and then Chromium crashes at its end.
static int CEF_CALLBACK may_close(cef_window_delegate_t *s, cef_window_t *w) { REL(&w->base.base); return 1; }
static cef_browser_view_delegate_t g_page_rules = {.base = {.base = BASE(cef_browser_view_delegate_t)}, .get_browser_runtime_style = page_style};
static cef_window_delegate_t g_window_rules = {.base = {.base = {.base = BASE(cef_window_delegate_t)}}, .on_window_created = on_window, .can_close = may_close, .get_window_runtime_style = window_style};

/// Vein starts. A new Vein can have new tab functions, and Chromium reads the files at its start. Blood hears each day that it is time to look for new versions.
void ext_start(void) {
    for (NSString *f in [NSFileManager.defaultManager contentsOfDirectoryAtPath:ext_dir(@"") error:nil]) tabs_file(ext_dir(f));
    void (^look)(NSTimer *) = ^(NSTimer *t) { push(EV_EXT, 0, 4, nil); };
    [NSTimer scheduledTimerWithTimeInterval:24 * 3600 repeats:YES block:look];
    [NSTimer scheduledTimerWithTimeInterval:testing() ? 2 : 60 repeats:NO block:look];
}

static void next_job(void) {
    while (g_jobs.count && !g_jobs[0].done) [g_jobs removeObjectAtIndex:0]; // its time is over
    if (!g_jobs.count || g_manager || g_ended) return;
    NSData *u = utf16(g_jobs[0].page);
    cef_string_t url = cstr(u);
    cef_browser_settings_t bs = {.size = sizeof bs};
    cef_request_context_t *context;
    if (!context_of(g_jobs[0].home, &context)) { Job *j = g_jobs[0]; [g_jobs removeObjectAtIndex:0]; finish(j, EARLY); next_job(); return; }
    if (context) ADD(&context->base);
    g_opened = false;
    g_view = p_view(&g_client, &url, &bs, NULL, context, &g_page_rules);
    cef_window_t *w = p_window(&g_window_rules);
    if (w) REL(&w->base.base);
    limit(g_jobs[0], 1);
}

/// Closes the window of the job.
static void close_window(void) {
    if (!g_manager) return;
    cef_browser_host_t *h = g_manager->get_host(g_manager);
    h->close_browser(h, 1);
    REL(h);
}

/// Vein quits. A job that did not start yet never starts.
void ext_end(void) { g_ended = true; close_window(); }

/// Runs JavaScript in Chromium's page for extensions, or in `page`. `done` gets its text: "" = all is well.
static void manage(uint64_t home, NSString *page, NSString *js, NSString *folder, void (^done)(NSString *)) {
    Job *j = [Job new];
    j.home = home; j.page = page ?: @"chrome://extensions/"; j.js = js; j.folder = folder; j.done = done;
    [g_jobs = g_jobs ?: [NSMutableArray new] addObject:j];
    // The page of an extension can keep its answer back, and an extension can keep a page from closing. The next jobs wait for that, but not without an end.
    limit(j, g_jobs.count);
    if (g_jobs.count == 1) next_job();
}

void ext_off(uint64_t home) {
    manage(home, nil, @"chrome.management.getAll().then((all) => Promise.all(all.filter((x) => x.enabled).map((x) => chrome.management.setEnabled(x.id, false)))).then(() => '')", nil, ^(NSString *bad) { if (bad.length) push(EV_EXT, 0, 0, @"An extension of the deleted profile can still run. Restart Vein."); });
}

// ---- The store

static NSString *store(void) { return testing() && getenv("VEIN_TEST_STORE") ? @(getenv("VEIN_TEST_STORE")) : @"https://chromewebstore.google.com/"; }
static bool in_store(cef_browser_t *b) {
    cef_frame_t *f = b->get_main_frame(b);
    bool yes = f && [take(f->get_url(f)) hasPrefix:store()] && !is_private(b);
    REL(f);
    return yes;
}

static void run_js(uint64_t tab, NSString *js) {
    cef_browser_host_t *h = host_of(tab);
    if (!h) return;
    cef_browser_t *b = h->get_browser(h);
    cef_frame_t *f = b->get_main_frame(b);
    NSData *d = utf16(js);
    cef_string_t code = cstr(d), none = {0};
    if (f && in_store(b)) f->execute_java_script(f, &code, &none, 0);
    REL(f); REL(b); REL(h);
}

/// The button "Add to Chrome" of the store asks Vein. Chromium's own answer needs a window of Chrome.
void ext_hook(cef_browser_t *b) {
    if (!in_store(b)) return;
    run_js(tab_of(b), @"(() => { const w = globalThis.chrome?.webstorePrivate; if (!w || w.vein) return; let end; w.vein = (x) => end?.(x);"
        "w.beginInstallWithManifest3 = (d, cb) => new Promise((r) => { end = (x) => { cb?.(x); r(x); }; console.debug('vein-install ' + d.id); });"
        "w.completeInstall = async (id, cb) => { cb?.(); }; })()");
}

static NSString *part(NSDictionary *m, NSString *group, NSString *name) { NSDictionary *d = m[group]; NSString *s = [d isKindOfClass:NSDictionary.class] ? d[name] : nil; return ![s isKindOfClass:NSString.class] || [s rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].length ? @"" : [s hasPrefix:@"/"] ? [s substringFromIndex:1] : s; }

static NSData *icon(NSString *dir, NSDictionary *m) {
    NSDictionary *all = [m[@"icons"] isKindOfClass:NSDictionary.class] ? m[@"icons"] : @{};
    NSString *big = [all.allKeys sortedArrayUsingSelector:@selector(localizedStandardCompare:)].lastObject;
    // The path must not lead to a picture of the user.
    NSString *path = [dir stringByAppendingPathComponent:[all[big] description] ?: @""].stringByStandardizingPath;
    return [path hasPrefix:[dir.stringByStandardizingPath stringByAppendingString:@"/"]] ? [NSData dataWithContentsOfFile:path] : nil;
}

static NSArray<NSString *> *g_on;                    // the extensions that work in the space on the screen
static NSDictionary<NSString *, NSString *> *g_keys; // "id\tcommand" by shortcut. nil = read the manifests again
static NSMutableArray<void (^)(void)> *g_wishes; // one after the other
static NSMutableSet<NSString *> *g_stopped;         // "id profile" that the user turned off or removed since the start
static NSMutableSet<NSString *> *g_leaving;         // "id profile" that the user removed. A second removal would turn it on again.
static NSString *key_of(NSString *ident, NSString *home) { return [NSString stringWithFormat:@"%@ %@", ident, home]; }
static bool g_asked;                             // a store page waits for its answer

/// Gets the extension, checks it, asks the user, and installs it in the profiles. The answer goes to the store page: "" = done.
/// `from` = the folder of a plugin. The same folder again brings its new files.
/// Without a tab and a folder it only looks for a new version. Then it asks only when this version can do more, and it tells no problem: the next day it looks again.
static void install(uint64_t tab, NSArray<NSString *> *homes, NSString *ident, NSString *from) {
    bool looks = !tab && !from;
    NSData *now = !looks ? nil : [NSData dataWithContentsOfFile:[ext_dir(ident) stringByAppendingPathComponent:@"manifest.json"]];
    NSDictionary *was = now ? [NSJSONSerialization JSONObjectWithData:now options:0 error:nil] : nil;
    void (^tell)(NSString *, NSString *) = ^(NSString *answer, NSString *problem) {
        if (problem && !looks) push(EV_EXT, 0, 0, problem);
        run_js(tab, [NSString stringWithFormat:@"chrome.webstorePrivate.vein('%@')", answer]);
        if (tab) g_asked = false;
        [g_wishes removeObjectAtIndex:0];
        if (g_wishes.count) g_wishes[0]();
    };
    if (looks && !was) { tell(@"", nil); return; }
    NSString *version = [[was[@"version"] description] stringByTrimmingCharactersInSet:[NSCharacterSet characterSetWithCharactersInString:@"0123456789."].invertedSet];
    NSString *shop = testing() && getenv("VEIN_TEST_STORE") ? [store() stringByAppendingString:@"crx"] : @"https://clients2.google.com/service/update2/crx";
    NSURL *url = [NSURL URLWithString:[NSString stringWithFormat:@"%@?response=redirect&acceptformat=crx3&prodversion=%d.%d.%d.%d&x=id%%3D%@%@%%26uc", shop, CHROME_VERSION_MAJOR, CHROME_VERSION_MINOR, CHROME_VERSION_BUILD, CHROME_VERSION_PATCH, ident, was ? [@"%26v%3D" stringByAppendingString:version] : @""]];
    NSString *dir = ext_dir([@"new-" stringByAppendingString:ident]);
    NSURLSession *web = [NSURLSession sessionWithConfiguration:NSURLSessionConfiguration.ephemeralSessionConfiguration];
    void (^got)(NSData *, NSURLResponse *, NSError *) = ^(NSData *file, NSURLResponse *r, NSError *no) {
        NSFileManager *fm = NSFileManager.defaultManager;
        NSData *key = [from dataUsingEncoding:NSUTF8StringEncoding], *zip = file ? crx_archive(file, ident, &key) : nil;
        [fm removeItemAtPath:dir error:nil];
        if (from) [fm createDirectoryAtPath:ext_dir(@"") withIntermediateDirectories:YES attributes:nil error:nil];
        // The user can choose a wrong folder, and that one can be large.
        bool plugin = [fm fileExistsAtPath:[from stringByAppendingPathComponent:@"manifest.json"]] && [fm copyItemAtPath:from toPath:dir error:&no];
        NSDictionary *m = zip || plugin ? ext_unpack(zip, key, dir) : nil;
        dispatch_async(dispatch_get_main_queue(), ^{
            if (!m) { [fm removeItemAtPath:dir error:nil]; tell(@"install_error", no ? no.localizedDescription : from ? @"This folder has no plugin that Vein can use" : zip ? @"This extension is too old for Vein" : @"The store did not send a signed file"); return; }
            if (was && [[m[@"version"] description] compare:version options:NSNumericSearch] != NSOrderedDescending) { [fm removeItemAtPath:dir error:nil]; tell(@"", nil); return; }
            NSString *name = ext_text(dir, m, @"name");
            NSMutableArray *can = ext_powers(m).mutableCopy;
            if (was) [can removeObjectsInArray:ext_powers(was)];
            NSAlert *a = [NSAlert new];
            a.messageText = [NSString stringWithFormat:was ? @"Update “%@”?" : @"Add “%@” to Vein?", name];
            a.informativeText = can.count ? [was ? @"The new version can also:\n• " : @"It can:\n• " stringByAppendingString:[can componentsJoinedByString:@"\n• "]] : @"It needs no special permission.";
            a.icon = [[NSImage alloc] initWithData:icon(dir, m) ?: NSData.data];
            [a addButtonWithTitle:was ? @"Update" : from ? @"Add Plugin" : @"Add Extension"].keyEquivalent = @""; // Return must not start this.
            [a addButtonWithTitle:was ? @"Not Now" : @"Cancel"].keyEquivalent = @"\e";
            void (^go)(NSModalResponse) = ^(NSModalResponse r) {
                // The user can turn it off or remove it while the new version comes. An update does not bring it back.
                NSArray<NSString *> *to = [homes filteredArrayUsingPredicate:[NSPredicate predicateWithBlock:^BOOL(NSString *h, NSDictionary *x) { return !looks || ![g_stopped containsObject:key_of(ident, h)]; }]];
                if (!to.count) r = NSAlertSecondButtonReturn;
                if (r != NSAlertFirstButtonReturn) { [fm removeItemAtPath:dir error:nil]; tell(@"user_cancelled", nil); return; }
                for (NSString *h in to) { [g_stopped removeObject:key_of(ident, h)]; [g_leaving removeObject:key_of(ident, h)]; }
                [fm removeItemAtPath:ext_dir(ident) error:nil];
                [fm moveItemAtPath:dir toPath:ext_dir(ident) error:nil];
                g_keys = nil;
                tabs_file(ext_dir(ident));
                save_icon([NSBitmapImageRep imageRepWithData:icon(ext_dir(ident), m) ?: NSData.data].CGImage, [ext_dir(ident) stringByAppendingPathComponent:@"vein.rgba"]);
                // Chromium keeps an extension from a folder only in its developer mode.
                // It also lets such an extension read the files of the Mac, and one from the store must not.
                NSString *js = [NSString stringWithFormat:@"(async () => { const d = chrome.developerPrivate; await d.updateProfileConfiguration({inDeveloperMode: true});"
                    "const bad = (await d.loadUnpacked({failQuietly: true, populateError: true}))?.error; if (bad) return bad;"
                    "await d.updateExtensionConfiguration({extensionId: '%@', fileAccess: false}); return ''; })()", ident];
                NSString *options = part(m, @"options_ui", @"page");
                if (!options.length) options = part(@{@"": m}, @"", @"options_page");
                // Chromium can load the extension also when the answer comes too late, or not at all. Then this takes the right to read files away. "" = it is there without this right, "none" = it is not there.
                // shortcut: it looks one time. An extension that needs even longer to load has no row until its next install, and the next start of Vein removes its files.
                NSString *safe = [NSString stringWithFormat:@"chrome.management.get('%@').then(() => chrome.developerPrivate.updateExtensionConfiguration({extensionId: '%@', fileAccess: false})"
                    ".then(() => '', () => chrome.management.setEnabled('%@', false).then(() => 'off')), () => 'none')", ident, ident, ident];
                for (NSString *home in to) {
                    void (^end)(NSString *) = ^(NSString *bad) {
                        // The new files are in place, also when this profile did not start yet.
                        if (!bad.length || was) push(EV_EXT, home.longLongValue, was ? 3 : 1, [@[ident, name, part(m, @"action", @"default_popup"), options, from ? @"1" : @""] componentsJoinedByString:@"\t"]);
                        if (home == to.lastObject) tell(bad.length ? @"install_error" : @"", bad.length ? bad : nil);
                    };
                    manage(home.longLongValue, nil, js, ext_dir(ident), ^(NSString *bad) {
                        if (!bad.length) { end(nil); return; }
                        manage(home.longLongValue, nil, safe, nil, ^(NSString *no) {
                            // It can run now, and it can read files. Without a row in the list, the next start of Vein removes its files.
                            bool unknown = !was && ![@[@"", @"none", EARLY] containsObject:no];
                            end(!no.length ? nil : unknown ? [NSString stringWithFormat:@"“%@” can still run. Restart Vein, and it is gone.", name] : bad);
                        });
                    });
                }
            };
            if (was && !can.count) go(NSAlertFirstButtonReturn); else [a beginSheetModalForWindow:g_host.window completionHandler:go];
        });
    };
    if (from) dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{ got(nil, nil, nil); }); else [[web dataTaskWithURL:url completionHandler:got] resume];
}

static void wish(uint64_t tab, NSArray<NSString *> *homes, NSString *ident, NSString *from) {
    [g_wishes = g_wishes ?: [NSMutableArray new] addObject:^{ install(tab, homes, ident, from); }];
    if (g_wishes.count == 1) g_wishes[0]();
}

/// Looks for new versions. `p` = "id\tprofile\tprofile…" for each extension that is on.
void vein_refresh(const uint8_t *p, size_t n) {
    POOL;
    for (NSString *line in [utf8(p, n) componentsSeparatedByString:@"\n"]) { NSArray<NSString *> *f = [line componentsSeparatedByString:@"\t"]; if (f.count > 1) wish(0, [f subarrayWithRange:NSMakeRange(1, f.count - 1)], f[0], nil); }
}

/// Asks for the folder of a plugin and adds it to a profile. The path of the folder gives the plugin its id.
void vein_plugin(uint64_t home) {
    POOL;
    void (^add)(NSString *) = ^(NSString *from) { wish(0, @[@(home).stringValue], id_of([from dataUsingEncoding:NSUTF8StringEncoding]), from); };
    if (testing() && getenv("VEIN_TEST_PLUGIN")) { add(@(getenv("VEIN_TEST_PLUGIN"))); return; }
    NSOpenPanel *p = [NSOpenPanel openPanel];
    p.canChooseFiles = NO;
    p.canChooseDirectories = YES;
    p.message = @"Choose the folder of the plugin. It has a file with the name manifest.json.";
    p.prompt = @"Choose";
    [p beginSheetModalForWindow:g_host.window completionHandler:^(NSModalResponse r) { if (r == NSModalResponseOK) add(p.URL.path); }];
}

/// Tells which extensions can take a shortcut now: one id in each line.
void vein_on(const uint8_t *p, size_t n) {
    POOL;
    NSArray *on = [utf8(p, n) componentsSeparatedByString:@"\n"];
    if (![on isEqual:g_on]) { g_on = on; g_keys = nil; }
}

NSArray<NSString *> *ext_on(void) { return g_on; }
/// The name of an extension for its lines in the right-click menu. nil = it did not ask for them.
NSString *ext_menu(NSString *ident) {
    NSData *d = [NSData dataWithContentsOfFile:[ext_dir(ident) stringByAppendingPathComponent:@"manifest.json"]];
    NSDictionary *m = d ? [NSJSONSerialization JSONObjectWithData:d options:0 error:nil] : nil;
    NSArray *can = m[@"permissions"];
    return [can isKindOfClass:NSArray.class] && [can containsObject:@"contextMenus"] ? ext_text(ext_dir(ident), m, @"name") : nil;
}

/// "id\tcommand" of the extension that has this shortcut, or nil. The shortcuts of the menu bar come first, so no extension can take Copy or Quit.
// shortcut: the user cannot change these keys, add them to the settings when two extensions want the same one.
NSString *ext_command(NSString *chord) {
    if (!g_keys) {
        NSMutableDictionary *all = [NSMutableDictionary new];
        for (NSString *ident in g_on) {
            NSData *d = ident.length ? [NSData dataWithContentsOfFile:[ext_dir(ident) stringByAppendingPathComponent:@"manifest.json"]] : nil;
            NSDictionary *keys = d ? ext_keys([NSJSONSerialization JSONObjectWithData:d options:0 error:nil]) : nil;
            for (NSString *k in keys) all[k] = all[k] ?: [NSString stringWithFormat:@"%@\t%@", ident, keys[k]];
        }
        g_keys = all;
    }
    return menu_has(chord) ? nil : g_keys[chord];
}

/// 0 = turns the extension off, 1 = on, 2 = asks to remove it. `p` = "id\tname".
void vein_extension(uint64_t home, const uint8_t *p, size_t n, uint32_t what) {
    POOL;
    NSArray<NSString *> *f = [utf8(p, n) componentsSeparatedByString:@"\t"];
    NSString *key = key_of(f[0], @(home).stringValue);
    g_stopped = g_stopped ?: [NSMutableSet new];
    void (^turn)(void) = ^{
        if (what == 1) [g_stopped removeObject:key]; else [g_stopped addObject:key];
        manage(home, nil, [NSString stringWithFormat:@"chrome.management.setEnabled('%@', %@).then(() => '')", f[0], what ? @"true" : @"false"], nil,
            ^(NSString *bad) { if (!bad.length) push(EV_EXT, home, what ? 7 : 5, f[0]); else if (what < 2) push(EV_EXT, 0, 0, what ? bad : @"It is still on. Try again, or remove it."); });
    };
    if (what < 2) { turn(); return; }
    // Chromium's page would ask again, in this window that nobody sees. Only the extension itself can go without a question, and it must be on for that.
    void (^go)(void) = ^{
        if ([g_leaving containsObject:key]) return;
        [g_leaving = g_leaving ?: [NSMutableSet new] addObject:key];
        push(EV_EXT, home, 8, f[0]);
        ext_forget(home, f[0]); // The user can quit before the end.
        turn();
        manage(home, [NSString stringWithFormat:@"chrome-extension://%@/manifest.json", f[0]], @"chrome.management.uninstallSelf({showConfirmDialog: false}).then(() => '')", nil, ^(NSString *bad) {});
        // The extension can change that page and stay. So Chromium's own page looks, and turns it off. Its files go when Vein quits.
        manage(home, nil, [NSString stringWithFormat:@"chrome.management.get('%@').then(() => chrome.management.setEnabled('%@', false).then(() => ''), () => '')", f[0], f[0]], nil,
            ^(NSString *bad) {
                ext_forget(home, f[0]);
                if (!bad.length) { push(EV_EXT, home, 2, f[0]); return; }
                // The extension can close Chromium's page. All profiles share its files, and Vein removes them at the next start.
                push(EV_EXT, 0, 0, [NSString stringWithFormat:@"“%@” can still run. Restart Vein, and it is gone from all profiles.", f[1]]);
                push(EV_EXT, home, 6, f[0]);
            });
    };
    sure([NSString stringWithFormat:@"Remove “%@”?\tVein removes the extension and its data.\tRemove", f[1]], go);
}

/// The page tells its wish here. A script can tell it too, so the user must agree.
int CEF_CALLBACK on_console(cef_display_handler_t *s, cef_browser_t *b, cef_log_severity_t level, const cef_string_t *text, const cef_string_t *source, int line) {
    NSString *t = str(text);
    if (serve(b, t) || pointer_ask(b, t)) { REL(b); return 1; }
    bool ours = [t hasPrefix:@"vein-install "] && in_store(b);
    NSString *ident = ours ? [t substringFromIndex:13] : nil;
    if (ours && [ident rangeOfString:@"^[a-p]{32}$" options:NSRegularExpressionSearch].length && !g_asked) { g_asked = true; wish(tab_of(b), @[@(home_of(b)).stringValue], ident, nil); }
    REL(b);
    return ours;
}
