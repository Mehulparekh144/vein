// Test driver. It runs only with VEIN_TEST=1 and reads one command for each stdin line:
//   key cmd+t | text gh xyz | click X Y | rclick X Y | move X Y | shot FILE.png | find TAB FORWARD NEXT TEXT | windows | pick TITLE | clip | bar | quit
// `bar` presses cmd+t and prints the milliseconds until the command bar is on the screen.
// It posts normal AppKit events, so a test uses the same path as a person.
#import <AppKit/AppKit.h>
#include <dlfcn.h>
#include <objc/runtime.h>
#include <sys/sysctl.h>
#include <unistd.h>

void vein_find(uint64_t tab, const uint8_t *text, size_t n, int32_t forward, int32_t next);

static NSWindow *g_win;
static NSString *g_pick; // the menu item that the next context menu runs

static void key(NSString *chars, unsigned short code, NSEventModifierFlags mods) {
    for (int up = 0; up < 2; up++)
        [NSApp postEvent:[NSEvent keyEventWithType:up ? NSEventTypeKeyUp : NSEventTypeKeyDown location:NSZeroPoint modifierFlags:mods
            timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:g_win.windowNumber context:nil characters:chars
            charactersIgnoringModifiers:chars isARepeat:NO keyCode:code] atStart:NO];
}

static void wait_bar(double from) {
    for (NSView *v in g_win.contentView.subviews)
        if ([v isKindOfClass:NSClassFromString(@"UiOverlayMetalView")] && !v.hidden) {
            printf("bar %.1f\n", (NSProcessInfo.processInfo.systemUptime - from) * 1000);
            fflush(stdout);
            return;
        }
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_MSEC / 2), dispatch_get_main_queue(), ^{ wait_bar(from); });
}

static void run(NSString *line) {
    NSArray<NSString *> *w = [line componentsSeparatedByString:@" "];
    NSString *rest = line.length > w[0].length ? [line substringFromIndex:w[0].length + 1] : @"";
    if ([w[0] isEqualToString:@"key"]) {
        NSDictionary *codes = @{@"return": @36, @"tab": @48, @"escape": @53, @"delete": @51, @"left": @123, @"right": @124, @"down": @125, @"up": @126,
            @"t": @17, @"w": @13, @"l": @37, @"d": @2, @"g": @5, @"n": @45, @"s": @1, @"r": @15, @"[": @33, @"]": @30,
            @"f": @3, @"=": @24, @"-": @27, @"0": @29, @"p": @35, @".": @47, @"u": @32, @"i": @34};
        NSArray<NSString *> *p = [rest componentsSeparatedByString:@"+"];
        NSEventModifierFlags m = 0;
        if ([p containsObject:@"cmd"]) m |= NSEventModifierFlagCommand;
        if ([p containsObject:@"ctrl"]) m |= NSEventModifierFlagControl;
        if ([p containsObject:@"alt"]) m |= NSEventModifierFlagOption;
        if ([p containsObject:@"shift"]) m |= NSEventModifierFlagShift;
        NSNumber *code = codes[p.lastObject];
        NSDictionary *chars = @{@"return": @"\r", @"tab": @"\t", @"escape": @"\x1b", @"delete": @"\x7f",
            @"left": @"\uF702", @"right": @"\uF703", @"down": @"\uF701", @"up": @"\uF700"};
        key(chars[p.lastObject] ?: p.lastObject, code.unsignedShortValue, m);
    } else if ([w[0] isEqualToString:@"text"]) {
        for (NSUInteger i = 0; i < rest.length; i++) key([rest substringWithRange:NSMakeRange(i, 1)], [rest characterAtIndex:i] == ' ' ? 49 : 0, 0);
    } else if ([w[0] isEqualToString:@"click"] || [w[0] isEqualToString:@"rclick"] || [w[0] isEqualToString:@"move"]) {
        NSPoint at = NSMakePoint(w[1].doubleValue, g_win.contentView.bounds.size.height - w[2].doubleValue);
        // A window without the keyboard uses the first click to activate. The page must get it here.
        NSView *hit = [g_win.contentView hitTest:at];
        if (hit) class_replaceMethod(hit.class, @selector(acceptsFirstMouse:), imp_implementationWithBlock(^BOOL(id v, id e) { return YES; }), "c@:@");
        BOOL right = [w[0] isEqualToString:@"rclick"];
        NSEventType types[] = {NSEventTypeMouseMoved, right ? NSEventTypeRightMouseDown : NSEventTypeLeftMouseDown, right ? NSEventTypeRightMouseUp : NSEventTypeLeftMouseUp};
        for (int i = 0; i < ([w[0] isEqualToString:@"move"] ? 1 : 3); i++)
            [NSApp postEvent:[NSEvent mouseEventWithType:types[i] location:at modifierFlags:0 timestamp:NSProcessInfo.processInfo.systemUptime
                windowNumber:g_win.windowNumber context:nil eventNumber:0 clickCount:i > 0 pressure:i == 1] atStart:NO];
    } else if ([w[0] isEqualToString:@"shot"]) {
        // The SDK hides this function, but it needs no permission for the app's own window.
        CGImageRef (*grab)(CGRect, uint32_t, uint32_t, uint32_t) = dlsym(RTLD_DEFAULT, "CGWindowListCreateImage");
        CGImageRef img = grab ? grab(CGRectNull, 1u << 3, (uint32_t)g_win.windowNumber, 1u) : NULL;
        if (img) {
            [[[[NSBitmapImageRep alloc] initWithCGImage:img] representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:rest atomically:YES];
            CGImageRelease(img);
        }
    } else if ([w[0] isEqualToString:@"find"]) {
        const char *t = [[w subarrayWithRange:NSMakeRange(4, w.count - 4)] componentsJoinedByString:@" "].UTF8String;
        vein_find(w[1].integerValue, (const uint8_t *)t, strlen(t), w[2].intValue, w[3].intValue);
    } else if ([w[0] isEqualToString:@"pick"]) {
        g_pick = rest;
    } else if ([w[0] isEqualToString:@"clip"]) {
        NSString *types = [NSPasteboard.generalPasteboard.types componentsJoinedByString:@" "];
        printf("clip %s %s\n", types.UTF8String ?: "", [NSPasteboard.generalPasteboard stringForType:NSPasteboardTypeString].UTF8String ?: "");
    } else if ([w[0] isEqualToString:@"windows"]) {
        for (NSWindow *x in NSApp.windows) if (x.visible) printf("window %ld %s %s\n", x.level, x.className.UTF8String, x.title.UTF8String);
    } else if ([w[0] isEqualToString:@"bar"]) {
        run(@"key cmd+t");
        wait_bar(NSProcessInfo.processInfo.systemUptime);
    } else if ([w[0] isEqualToString:@"quit"]) {
        [g_win performClose:nil];
    }
    printf("ok %s\n", line.UTF8String);
    fflush(stdout);
}

static void swap(Class c, SEL name, id body) { method_setImplementation(class_getInstanceMethod(c, name), imp_implementationWithBlock(body)); }

/// Keeps a test away from the user: no Dock icon, no activation, and each window stays behind the desktop picture.
/// The windows still act as if they have the keyboard.
void vein_background(void) {
    [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
    swap(NSApplication.class, @selector(setActivationPolicy:), ^BOOL(id a, NSInteger p) { return YES; });
    swap(NSApplication.class, @selector(activateIgnoringOtherApps:), ^(id a, BOOL force) {});
    swap(NSApplication.class, @selector(activate), ^(id a) {});
    void (^show)(NSWindow *, id) = ^(NSWindow *w, id from) {
        w.level = CGWindowLevelForKey(kCGDesktopWindowLevelKey) - 1;
        w.collectionBehavior = NSWindowCollectionBehaviorStationary | NSWindowCollectionBehaviorIgnoresCycle;
        [w orderBack:nil];
        [NSNotificationCenter.defaultCenter postNotificationName:NSWindowDidBecomeKeyNotification object:w];
    };
    swap(NSWindow.class, @selector(makeKeyAndOrderFront:), show);
    swap(NSWindow.class, @selector(orderFront:), show);
    swap(NSWindow.class, @selector(orderFrontRegardless), ^(NSWindow *w) { show(w, nil); });
    // Sheets, menus and tool windows come this way.
    void (*order)(id, SEL, NSInteger, NSInteger) = (void *)class_getMethodImplementation(NSWindow.class, @selector(orderWindow:relativeTo:));
    swap(NSWindow.class, @selector(orderWindow:relativeTo:), ^(NSWindow *w, NSInteger how, NSInteger to) {
        if (how != NSWindowOut) w.level = CGWindowLevelForKey(kCGDesktopWindowLevelKey) - 1;
        order(w, @selector(orderWindow:relativeTo:), how, to);
    });
    // A menu would open in front, so print it and run the picked item.
    swap(object_getClass(NSMenu.class), @selector(popUpContextMenu:withEvent:forView:), ^(id c, NSMenu *m, id e, id v) {
        if ([m.delegate respondsToSelector:@selector(menuWillOpen:)]) [m.delegate menuWillOpen:m];
        printf("menu");
        for (NSMenuItem *i in m.itemArray) printf(" | %s", i.separatorItem ? "-" : i.title.UTF8String);
        printf("\n");
        fflush(stdout);
        NSInteger at = g_pick ? [m indexOfItemWithTitle:g_pick] : -1;
        g_pick = nil;
        if (at >= 0) [m performActionForItemAtIndex:at];
        if ([m.delegate respondsToSelector:@selector(menuDidClose:)]) [m.delegate menuDidClose:m];
    });
    // The user's clipboard stays as it is.
    NSPasteboard *own = [NSPasteboard pasteboardWithUniqueName];
    swap(object_getClass(NSPasteboard.class), @selector(generalPasteboard), ^NSPasteboard *(id c) { return own; });
    swap(NSPrintPanel.class, @selector(runModalWithPrintInfo:), ^NSInteger(id p, id info) { printf("print panel\n"); fflush(stdout); return NSModalResponseCancel; });
    swap(NSWindow.class, @selector(makeKeyWindow), ^(NSWindow *w) {});
    swap(NSWindow.class, @selector(isKeyWindow), ^BOOL(NSWindow *w) { return w.isVisible; });
    swap(NSApplication.class, @selector(keyWindow), ^NSWindow *(id a) { return g_win; });
}

void vein_drive(NSWindow *win, double shown) {
    g_win = win;
    // Milliseconds from the start of the process to the first window, then to a running Chromium.
    struct kinfo_proc me;
    size_t n = sizeof me;
    sysctl((int[]){CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()}, 4, &me, &n, NULL, 0);
    double born = me.kp_proc.p_starttime.tv_sec + me.kp_proc.p_starttime.tv_usec / 1e6;
    printf("window %.0f\nready %.0f\n", (shown - born) * 1000, (NSDate.date.timeIntervalSince1970 - born) * 1000);
    fflush(stdout);
    [NSThread detachNewThreadWithBlock:^{
        char buf[4096];
        while (fgets(buf, sizeof buf, stdin)) {
            NSString *line = [[NSString stringWithUTF8String:buf] stringByTrimmingCharactersInSet:NSCharacterSet.newlineCharacterSet];
            if (line.length) dispatch_sync(dispatch_get_main_queue(), ^{ run(line); });
            // A thread that waits in `fgets` blocks `exit`.
            if ([line isEqualToString:@"quit"]) return;
        }
    }];
}
