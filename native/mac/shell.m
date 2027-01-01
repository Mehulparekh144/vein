// The parts of a Mac app around the window: context menus, the menu bar, the Dock menu, links from other apps and the place of the window.
#import "vein.h"
#include <objc/runtime.h>
#include "include/cef_version.h"

@interface MenuPick : NSObject
@end
@implementation MenuPick
- (void)pick:(NSMenuItem *)item { push(EV_PICK, [item.representedObject unsignedLongLongValue], (uint32_t)item.tag, nil); }
@end

/// Shows a menu. One line for each row: title, SF Symbol name and flags, with a tab character between them.
/// Line `-` = separator. A line that starts with `>` goes in the submenu of the row above it, and `>>` one level deeper. `icon:ID` instead of a symbol = the icon of an extension.
/// Flags: d = disabled, c = checked. A fourth field is the color of the symbol as a decimal number. x and y are points from the top left of the window. x below 0 = at the mouse.
/// Sends EV_PICK with `id` and the index of the chosen line, or UINT32_MAX when the user chose nothing.
void vein_menu(uint64_t id, const uint8_t *rows, size_t n, float x, float y) {
    POOL;
    static MenuPick *pick;
    if (!pick) pick = [MenuPick new];
    NSMenu *menu = [NSMenu new];
    menu.autoenablesItems = NO;
    int ix = -1;
    for (NSString *line in [utf8(rows, n) componentsSeparatedByString:@"\n"]) {
        ix++;
        NSMenu *in = menu;
        NSString *row = line;
        for (; [row hasPrefix:@">"]; row = [row substringFromIndex:1]) {
            NSMenuItem *parent = in.itemArray.lastObject;
            if (parent && !parent.submenu) { parent.submenu = [NSMenu new]; parent.submenu.autoenablesItems = NO; }
            in = parent.submenu ?: in;
        }
        NSArray<NSString *> *f = [row componentsSeparatedByString:@"\t"];
        if ([f[0] isEqualToString:@"-"]) { [in addItem:NSMenuItem.separatorItem]; continue; }
        NSMenuItem *item = [in addItemWithTitle:f[0] action:@selector(pick:) keyEquivalent:@""];
        item.target = pick;
        item.tag = ix;
        item.representedObject = @(id);
        if (f.count > 1 && f[1].length) item.image = [f[1] hasPrefix:@"icon:"] ? ext_icon([f[1] substringFromIndex:5]) : [NSImage imageWithSystemSymbolName:f[1] accessibilityDescription:nil];
        if (f.count > 3) {
            int rgb = f[3].intValue;
            NSColor *color = [NSColor colorWithSRGBRed:(rgb >> 16 & 255) / 255.0 green:(rgb >> 8 & 255) / 255.0 blue:(rgb & 255) / 255.0 alpha:1];
            item.image = [item.image imageWithSymbolConfiguration:[NSImageSymbolConfiguration configurationWithPaletteColors:@[color]]];
            item.image.template = NO;
        }
        if (f.count > 2) { item.enabled = ![f[2] containsString:@"d"]; item.state = [f[2] containsString:@"c"]; }
    }
    // A run loop block, not the main queue: Chromium works on the main queue and must go on while the menu is open.
    [NSRunLoop.mainRunLoop performBlock:^{
        NSView *v = x < 0 ? nil : g_host.window.contentView;
        NSPoint at = v ? NSMakePoint(x, v.bounds.size.height - y) : NSEvent.mouseLocation;
        if (![menu popUpMenuPositioningItem:nil atLocation:at inView:v]) push(EV_PICK, id, UINT32_MAX, nil);
        // The menu took the release of the right button, and the Blood UI still waits for it.
        [NSApp postEvent:[NSEvent mouseEventWithType:NSEventTypeRightMouseUp location:g_host.window.mouseLocationOutsideOfEventStream modifierFlags:0
            timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:g_host.window.windowNumber context:nil eventNumber:0 clickCount:1 pressure:0] atStart:NO];
    }];
}

// ---- The menu bar and the Dock menu

static NSString *g_rows;
static NSMenu *g_dock;

void main_front(void) {
    NSWindow *w = g_host.window; // nil before the first window
    if (w.miniaturized) [w deminiaturize:nil];
    [w makeKeyAndOrderFront:nil];
}

// The Blood UI makes the application delegate.
@interface UiAppDelegate : NSObject
@end
@interface UiAppDelegate (Vein)
@end
@implementation UiAppDelegate (Vein)
- (NSMenu *)applicationDockMenu:(NSApplication *)app { return g_dock; }

- (BOOL)in_popup { return NSApp.keyWindow && NSApp.keyWindow != g_host.window; }
// A sign-in popup or the developer tools have the keyboard: only Close Tab works, and it closes that window. The window of a web app has the actions for a page too.
- (BOOL)validateMenuItem:(NSMenuItem *)item {
    if (item.action == @selector(setDefaultBrowser:)) {
        // Only a release build asks macOS for web links. See tools/bundle.sh.
        NSURL *now = [NSWorkspace.sharedWorkspace URLForApplicationToOpenURL:[NSURL URLWithString:@"https://example.com"]];
        return NSBundle.mainBundle.infoDictionary[@"CFBundleURLTypes"] && ![now.path isEqual:NSBundle.mainBundle.bundlePath];
    }
    return item.action != @selector(run:) || !self.in_popup || [item.representedObject isEqual:@"close-tab"] || webapp_run(NSApp.keyWindow, item.representedObject, true);
}
- (void)run:(NSMenuItem *)item {
    if (self.in_popup) { if (!webapp_run(NSApp.keyWindow, item.representedObject, false)) [NSApp.keyWindow performClose:nil]; return; }
    // The Dock menu does not activate the app.
    [NSApp activate];
    [g_host.window makeKeyAndOrderFront:nil];
    push(EV_ACTION, 0, 0, item.representedObject);
}

- (void)showAbout:(id)sender {
    NSMutableParagraphStyle *middle = [NSMutableParagraphStyle new];
    middle.alignment = NSTextAlignmentCenter;
    NSMutableDictionary *look = [@{NSFontAttributeName: [NSFont systemFontOfSize:11], NSForegroundColorAttributeName: NSColor.secondaryLabelColor, NSParagraphStyleAttributeName: middle} mutableCopy];
    NSString *text = [NSString stringWithFormat:@"Chromium %d.%d.%d.%d\n\nThe interface is written in Blood.\nThe pages are Chromium, through CEF.\n\n",
        CHROME_VERSION_MAJOR, CHROME_VERSION_MINOR, CHROME_VERSION_BUILD, CHROME_VERSION_PATCH];
    NSMutableAttributedString *credits = [[NSMutableAttributedString alloc] initWithString:text attributes:look];
    look[NSLinkAttributeName] = [NSBundle.mainBundle URLForResource:@"Licenses" withExtension:@"html"];
    [credits appendAttributedString:[[NSAttributedString alloc] initWithString:@"Open-Source Licenses" attributes:look]];
    [NSApp orderFrontStandardAboutPanelWithOptions:@{NSAboutPanelOptionCredits: credits, NSAboutPanelOptionVersion: @""}];
}

/// macOS asks the user, and changes the setting only after a yes.
- (void)setDefaultBrowser:(id)sender {
    NSURL *me = NSBundle.mainBundle.bundleURL;
    [NSWorkspace.sharedWorkspace setDefaultApplicationAtURL:me toOpenURLsWithScheme:@"http" completionHandler:^(NSError *no) {
        if (!no) [NSWorkspace.sharedWorkspace setDefaultApplicationAtURL:me toOpenURLsWithScheme:@"https" completionHandler:nil];
    }];
}

/// Links and files from other apps. They can arrive before Chromium runs: the event queue keeps them.
- (void)application:(NSApplication *)app openURLs:(NSArray<NSURL *> *)urls {
    // Any app can send any address, for example javascript:.
    bool link = false;
    for (NSURL *u in urls) if (!webapp_open(u) && [@[@"http", @"https", @"file"] containsObject:u.scheme.lowercaseString]) { push(EV_URL, 0, 0, u.absoluteString); link = true; }
    if (link) main_front();
}
@end

static void set_key(NSMenuItem *item, NSString *chord) {
    static NSDictionary *names;
    if (!names) names = @{@"tab": @"\t", @"return": @"\r", @"escape": @"\x1b", @"space": @" ", @"delete": @"\b",
                          @"left": @"\uF702", @"right": @"\uF703", @"down": @"\uF701", @"up": @"\uF700"};
    NSArray<NSString *> *p = [chord componentsSeparatedByString:@"+"];
    // The binds file names the character that the user types, on each keyboard layout.
    item.allowsAutomaticKeyEquivalentLocalization = NO;
    item.keyEquivalent = names[p.lastObject] ?: p.lastObject;
    item.keyEquivalentModifierMask = ([p containsObject:@"cmd"] ? NSEventModifierFlagCommand : 0) | ([p containsObject:@"ctrl"] ? NSEventModifierFlagControl : 0)
        | ([p containsObject:@"alt"] ? NSEventModifierFlagOption : 0) | ([p containsObject:@"shift"] ? NSEventModifierFlagShift : 0);
}

/// True = an item of the menu bar has this shortcut.
bool menu_has(NSString *chord) { return [[g_rows stringByAppendingString:@"\n"] containsString:[NSString stringWithFormat:@"\t%@\n", chord]]; }

void menu_bar(void) {
    NSMenu *old = NSApp.mainMenu, *bar = [NSMenu new];
    g_dock = [NSMenu new];
    for (NSString *line in [g_rows componentsSeparatedByString:@"\n"]) {
        NSArray<NSString *> *f = [line componentsSeparatedByString:@"\t"];
        if (f.count != 4) continue;
        NSMenu *menu = [f[0] isEqualToString:@"Dock"] ? g_dock : [bar itemWithTitle:f[0]].submenu;
        if (!menu) {
            // The Blood UI knows the Edit menu by its object: a text field gets ⌘C before that menu does. So use the same objects again.
            for (NSMenuItem *i in old.itemArray) if ([i.submenu.title isEqualToString:f[0]]) { menu = i.submenu; i.submenu = nil; }
            [menu removeAllItems];
            if (!menu) menu = [[NSMenu alloc] initWithTitle:f[0]];
            [bar addItemWithTitle:f[0] action:nil keyEquivalent:@""].submenu = menu;
        }
        if ([f[1] isEqualToString:@"-"]) {
            // The rows between two lines can be missing.
            if (!menu.itemArray.lastObject.separatorItem) [menu addItem:NSMenuItem.separatorItem];
            continue;
        }
        bool command = [f[2] hasSuffix:@":"];
        NSMenuItem *item = [menu addItemWithTitle:f[1] action:command ? NSSelectorFromString(f[2]) : @selector(run:) keyEquivalent:@""];
        if (!command) { item.target = (id)NSApp.delegate; item.representedObject = f[2]; }
        if ([f[2] isEqualToString:@"services:"]) item.submenu = NSApp.servicesMenu = [NSMenu new];
        set_key(item, f[3]);
    }
    for (NSMenuItem *top in bar.itemArray)
        if (top.submenu.itemArray.lastObject.separatorItem) [top.submenu removeItemAtIndex:top.submenu.numberOfItems - 1];
    NSApp.mainMenu = bar;
    NSApp.windowsMenu = [bar itemWithTitle:@"Window"].submenu;
    NSApp.helpMenu = [bar itemWithTitle:@"Help"].submenu;
}

/// Makes the menu bar from the rows of `menu_text()`.
void vein_menubar(const uint8_t *p, size_t n) {
    POOL;
    NSString *rows = utf8(p, n);
    if (g_ready && [rows isEqualToString:g_rows]) return;
    g_rows = rows;
    // The Blood UI makes its own menu bar with the first window, so `vein_start` calls this again.
    if (g_ready) menu_bar();
}

// ---- The window

static void save_frame(NSWindow *win, NSString *file) {
    if (win.styleMask & NSWindowStyleMaskFullScreen) return;
    NSRect r = win.frame;
    [[NSString stringWithFormat:@"{\"x\":%.0f,\"y\":%.0f,\"w\":%.0f,\"h\":%.0f}", r.origin.x, r.origin.y, r.size.width, r.size.height]
        writeToFile:file atomically:YES encoding:NSUTF8StringEncoding error:nil];
}

static bool g_no_buttons;
static void buttons(bool show) {
    for (NSNumber *kind in @[@(NSWindowCloseButton), @(NSWindowMiniaturizeButton), @(NSWindowZoomButton)]) {
        NSButton *b = [g_host.window standardWindowButton:kind.unsignedIntegerValue];
        if (show && b.hidden) { b.alphaValue = 0; b.animator.alphaValue = 1; }
        b.hidden = !show;
    }
}
void vein_buttons(int32_t on) { POOL; g_no_buttons = !on; buttons(on || g_host.window.styleMask & NSWindowStyleMaskFullScreen); }

/// The user clicked the empty top of the window. Up to macOS 15, macOS itself does what a double-click on a title bar does there. From macOS 26 on it does not, so Vein does it.
void vein_bar(void) {
    POOL;
    if (@available(macOS 26, *)) {} else if (!testing()) return; // the clicks of a test never reach macOS
    static NSTimeInterval last;
    static NSPoint from;
    NSWindow *win = g_host.window;
    NSTimeInterval now = NSProcessInfo.processInfo.systemUptime;
    NSPoint at = NSEvent.mouseLocation;
    // Somebody who moves the window two times does not double-click.
    bool twice = now - last < NSEvent.doubleClickInterval && (testing() || hypot(at.x - from.x, at.y - from.y) < 5); // a test does not move the real mouse
    last = twice ? 0 : now;
    from = at;
    NSString *how = [NSUserDefaults.standardUserDefaults stringForKey:@"AppleActionOnDoubleClick"];
    if (!twice || win.styleMask & NSWindowStyleMaskFullScreen || [how isEqualToString:@"None"]) return;
    if ([how isEqualToString:@"Minimize"]) [win miniaturize:nil]; else [win zoom:nil];
}

/// Saves the place of the window. A closed window is only hidden: its pages go on, and a click on the Dock icon shows it again.
void window_rules(NSWindow *win, NSString *file) {
    // macOS keeps the state of a restorable window on the disk. Vein saves the place itself, and private pages must leave nothing.
    win.restorable = NO;
    NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
    for (NSString *name in @[NSWindowDidResignKeyNotification, NSWindowWillCloseNotification])
        [center addObserverForName:name object:win queue:nil usingBlock:^(NSNotification *n) { save_frame(win, file); }];

    // A window without its space would leave an empty full screen space.
    __block bool leave;
    [center addObserverForName:NSWindowDidExitFullScreenNotification object:win queue:nil usingBlock:^(NSNotification *n) {
        if (leave) [win orderOut:nil];
        leave = false;
        buttons(!g_no_buttons);
    }];
    // In full screen the buttons are in the bar that macOS shows at the top.
    [center addObserverForName:NSWindowWillEnterFullScreenNotification object:win queue:nil usingBlock:^(NSNotification *n) { buttons(true); }];
    // The Blood UI reads a close request as the end of the app. That is right for Quit only.
    class_replaceMethod(object_getClass(win.delegate), @selector(windowShouldClose:), imp_implementationWithBlock(^BOOL(id me, NSWindow *w) {
        leave = (win.styleMask & NSWindowStyleMaskFullScreen) != 0;
        if (leave) [win toggleFullScreen:nil]; else [win orderOut:nil];
        return NO;
    }), "c@:@");
    class_replaceMethod(object_getClass(NSApp.delegate), @selector(applicationShouldHandleReopen:hasVisibleWindows:), imp_implementationWithBlock(^BOOL(id me, NSApplication *a, BOOL any) {
        if (!win.visible && !win.miniaturized) [win makeKeyAndOrderFront:nil];
        return YES;
    }), "c@:@c");

    // The place can come from a larger screen.
    NSRect room = win.screen.visibleFrame, r = win.frame;
    if (win.screen && (r.size.width > room.size.width || r.size.height > room.size.height))
        [win setFrame:(NSRect){room.origin, {MIN(r.size.width, room.size.width), MIN(r.size.height, room.size.height)}} display:YES];
}
