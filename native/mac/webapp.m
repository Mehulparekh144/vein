// Web apps: a site with its own icon in the Applications folder and its own window.
// An app is a small bundle that opens Vein with the path of the bundle. `VeinApp` in its Info.plist has the address, the scope and the profile.
#import "vein.h"

static NSMutableArray<NSURL *> *g_waiting; // apps that opened before Chromium or their profile was ready
static bool g_alone; // an app started Vein, so the window of the browser stays away
static NSArray<NSString *> *g_profiles; // the ids of the ones that the user has. nil = not known yet

static NSDictionary *app_at(NSURL *u) {
    if (!u.fileURL || ![u.pathExtension isEqualToString:@"app"]) return nil;
    NSDictionary *a = [NSDictionary dictionaryWithContentsOfURL:[u URLByAppendingPathComponent:@"Contents/Info.plist"] error:nil][@"VeinApp"];
    if (![a isKindOfClass:NSDictionary.class] || ![a[@"url"] isKindOfClass:NSString.class] || ![a[@"scope"] isKindOfClass:NSString.class] || ![a[@"profile"] isKindOfClass:NSNumber.class]) return nil;
    return [@[@"http", @"https"] containsObject:[NSURL URLWithString:a[@"url"]].scheme.lowercaseString ?: @""] ? a : nil;
}

/// Opens each app that waits. An app that is open comes to the front.
void webapps_go(void) {
    if (!g_ready || !g_profiles) return;
    for (NSURL *u in g_waiting.copy) {
        NSDictionary *a = app_at(u);
        if (!a) { [g_waiting removeObject:u]; continue; } // The user removed it.
        NSWindow *w = webapp_window(u.path);
        uint64_t home = [a[@"profile"] unsignedLongLongValue];
        // The user can have removed its profile. The folder does not tell: "Clear Browsing Data" removes it, and "Delete Profile" keeps it until Vein quits.
        if (![g_profiles containsObject:@(home).stringValue]) home = 0;
        if (!w) w = webapp_page(a[@"url"], a[@"scope"], u.path, home);
        if (!w) continue;
        [g_waiting removeObject:u];
        [w makeKeyAndOrderFront:nil];
        if (g_alone) [g_host.window orderOut:nil];
    }
    g_alone = false;
}

void vein_homes(const uint8_t *p, size_t n) { POOL; g_profiles = [utf8(p, n) componentsSeparatedByString:@"\n"]; webapps_go(); }

/// False = the file is not an app of Vein.
bool webapp_open(NSURL *u) {
    if (!app_at(u)) return false;
    if (!g_waiting) g_waiting = [NSMutableArray new];
    if (![g_waiting containsObject:u]) [g_waiting addObject:u];
    g_alone |= !g_ready;
    webapps_go();
    return true;
}

/// Does one action of the menu bar in the window of an app. False = this window does not know it.
bool webapp_run(NSWindow *w, NSString *what, bool only_ask) {
    NSDictionary<NSString *, void (^)(uint64_t)> *all = @{
        @"back": ^(uint64_t p) { vein_nav(p, 0); }, @"forward": ^(uint64_t p) { vein_nav(p, 1); }, @"reload": ^(uint64_t p) { vein_nav(p, 2); },
        @"hard-reload": ^(uint64_t p) { vein_nav(p, 3); }, @"stop": ^(uint64_t p) { vein_nav(p, 4); },
        @"zoom-in": ^(uint64_t p) { vein_zoom(p, 2); }, @"zoom-out": ^(uint64_t p) { vein_zoom(p, 0); }, @"zoom-reset": ^(uint64_t p) { vein_zoom(p, 1); },
        @"print": ^(uint64_t p) { vein_print(p); }, @"devtools": ^(uint64_t p) { vein_devtools(p); }, @"mute-tab": ^(uint64_t p) { vein_mute(p); },
        @"picture-in-picture": ^(uint64_t p) { vein_pip(p); },
    };
    uint64_t page = webapp_in(w);
    if (!page || !all[what]) return false;
    if (!only_ask) all[what](page);
    return true;
}
