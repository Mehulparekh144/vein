// Test driver. It runs only in a test copy with VEIN_TEST=1 and reads one command for each stdin line:
//   key cmd+t | text gh xyz | click X Y | rclick X Y | mclick X Y | move X Y | press X Y | drag X Y | release X Y | swipe X Y DX [DY] | look 0..2 | shot FILE.png | find TAB FORWARD NEXT TEXT | windows | clip | bar | quit
//   rights HOME | revoke HOME ORIGIN KIND
//   menu | menu File/New Tab | dock | dock New Tab | popup ID ROWS | choose A/B | menushot FILE.png | blur
//   nudge X Y | download ID WHAT | permit ID ALLOW | sheet | button TITLE | show TAB PRIVATE URL | drop TAB
//   front TITLE | close | dockclick | frame | frame X Y W H | openurl URL | panel FILE.png | record ON | views | fullscreen | dropfile X Y FILE
// `nudge` moves the mouse by this distance, but not the pointer: this is what macOS sends while a page holds the mouse.
// `click X Y cmd` holds the command key. `views` prints the size of the page container, its number of pages, the number of glass panels and who has the keyboard.
// `dropfile` lets go of a file above the page. No open panel comes: `choose FILE` picks the file for the next one.
// `key cmd+w repeat` is a repeat of a held key. `key ctrl+tab hold` does not let go of the modifiers. `letgo` does that. `key cmd+0 early` lets go of them before the key.
// `flags KEYCODE MODIFIERFLAGS` (decimal) presses or lets go of one modifier key in the front window.
// `trace 1` prints `sent TYPE` (the number of NSEventType) for each event that reaches `sendEvent:`, so for each one that the Blood loop lets through. `trace 0` stops.
// `post TYPE X Y [BUTTON]` posts one mouse event of this NSEventType to the front window, without the help of `click`. It goes the way of a real one.
//   Types: 1 2 6 left, 3 4 7 right, 25 26 27 other (BUTTON 2, 3 or 4), 5 move, 8 entered, 9 exited.
// `wheel X Y DX DY PHASE MOMENTUM` is a scroll of a trackpad: PHASE 1 began, 2 changed, 4 ended, and MOMENTUM 1 began, 2 goes on, 3 ended.
// `mark TEXT` and `insert TEXT` call `setMarkedText:` and `insertText:` on the view with the keyboard, as an input method does.
// `front` gives the keyboard to the window with this text in its title, and without a text to the main window.
// `panel` prints the text of the last window that is not the main window, and makes a picture of it.
// VEIN_TEST_URL=URL sends one address at the start of the app, before Chromium runs.
// `popup` calls vein_menu; write \n and \t in ROWS. No menu opens: the driver prints it and takes the row that `choose` named.
// `menu` and `dock` print the menu, or do one item. `menushot` draws the last menu to a file. It is a drawing of the real NSMenu, because an open menu would be in front of the user.
// `bar` presses cmd+t and prints the milliseconds until the command bar is on the screen.
// It posts normal AppKit events, so a test uses the same path as a person.
#import "vein.h"
#include <dlfcn.h>
#include <execinfo.h>
#include <objc/runtime.h>
#include <sys/sysctl.h>
#include <unistd.h>

void vein_appearance(uint32_t mode);
void vein_find(uint64_t tab, const uint8_t *text, size_t n, int32_t forward, int32_t next);
void vein_download(uint64_t ident, uint32_t what);
void vein_permit(uint32_t ident, int32_t allow);
void vein_show(uint64_t tab, const uint8_t *url, size_t n, uint64_t home);
void vein_record(int32_t on);
uint64_t vein_rights(uint64_t home, uint8_t *out, size_t n);
void vein_revoke(uint64_t home, const uint8_t *line, size_t n);
void vein_menu(uint64_t id, const uint8_t *rows, size_t n, float x, float y);

static NSWindow *g_win, *g_wall;
static __weak NSWindow *g_front;
static bool g_trace;
static NSString *g_choice;
static NSMenu *g_menu;

static NSString *shortcut(NSMenuItem *i) {
    NSEventModifierFlags m = i.keyEquivalentModifierMask;
    NSString *k = i.keyEquivalent;
    if (!k.length) return @"";
    NSDictionary *names = @{@"\t": @"⇥", @"\r": @"↩", @"\x1b": @"⎋", @"\x7f": @"⌫", @"\uF702": @"←", @"\uF703": @"→", @"\uF701": @"↓", @"\uF700": @"↑", @" ": @"Space"};
    return [NSString stringWithFormat:@"%@%@%@%@%@", m & NSEventModifierFlagControl ? @"⌃" : @"", m & NSEventModifierFlagOption ? @"⌥" : @"",
            m & NSEventModifierFlagShift ? @"⇧" : @"", m & NSEventModifierFlagCommand ? @"⌘" : @"", names[k] ?: k.uppercaseString];
}

static void print_menu(NSMenu *m, NSString *at) {
    for (NSMenuItem *i in m.itemArray) {
        NSString *path = [at stringByAppendingString:i.separatorItem ? @"-" : i.title];
        printf("item %s|%s|%s%s%s\n", path.UTF8String, shortcut(i).UTF8String, i.enabled ? "" : "disabled ", i.state ? "checked " : "", i.image ? "image" : "");
        if (i.submenu) print_menu(i.submenu, [path stringByAppendingString:@"/"]);
    }
    fflush(stdout);
}

static NSMenuItem *item_at(NSMenu *m, NSString *path) {
    NSMenuItem *i;
    for (NSString *name in [path componentsSeparatedByString:@"/"]) { i = [m itemWithTitle:name]; m = i.submenu; }
    return i;
}

static bool take_item(NSMenuItem *i) {
    if (i.enabled) [i.menu performActionForItemAtIndex:[i.menu indexOfItem:i]];
    return i.enabled;
}

static void draw_menus(NSArray<NSMenu *> *menus, NSString *file) {
    CGFloat w = 268, h = 0;
    // An alternate item shows only while the user holds a key.
    for (NSMenu *m in menus) for (NSMenuItem *i in m.itemArray) if (i.alternate || i.hidden) [m removeItem:i];
    for (NSMenu *m in menus) { CGFloat t = 44; for (NSMenuItem *i in m.itemArray) t += i.separatorItem ? 11 : 24; h = MAX(h, t); }
    NSBitmapImageRep *r = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL pixelsWide:w * menus.count * 2 pixelsHigh:h * 2 bitsPerSample:8 samplesPerPixel:4
        hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
    r.size = NSMakeSize(w * menus.count, h);
    [NSGraphicsContext saveGraphicsState];
    NSGraphicsContext.currentContext = [NSGraphicsContext graphicsContextWithBitmapImageRep:r];
    [[NSColor colorWithSRGBRed:.85 green:.86 blue:.88 alpha:1] setFill];
    NSRectFill(NSMakeRect(0, 0, w * menus.count, h));
    [[NSAppearance appearanceNamed:NSAppearanceNameAqua] performAsCurrentDrawingAppearance:^{
        NSUInteger col = 0;
        for (NSMenu *m in menus) {
            CGFloat x = w * col++ + 8, y = h - 28, end = 0;
            NSDictionary *bold = @{NSFontAttributeName: [NSFont boldSystemFontOfSize:13], NSForegroundColorAttributeName: NSColor.blackColor};
            [m.title drawAtPoint:NSMakePoint(x + 10, y + 5) withAttributes:bold];
            for (NSMenuItem *i in m.itemArray) end += i.separatorItem ? 11 : 24;
            [NSColor.whiteColor setFill];
            [[NSBezierPath bezierPathWithRoundedRect:NSMakeRect(x, y - end - 10, w - 16, end + 10) xRadius:12 yRadius:12] fill];
            y -= 5;
            for (NSMenuItem *i in m.itemArray) {
                if (i.separatorItem) { y -= 11; [[NSColor colorWithWhite:.88 alpha:1] setFill]; NSRectFill(NSMakeRect(x + 14, y + 5, w - 44, 1)); continue; }
                y -= 24;
                NSColor *ink = i.enabled ? NSColor.blackColor : [NSColor colorWithWhite:.65 alpha:1];
                NSDictionary *a = @{NSFontAttributeName: [NSFont menuFontOfSize:13], NSForegroundColorAttributeName: ink};
                if (i.state) [@"✓" drawAtPoint:NSMakePoint(x + 10, y + 4) withAttributes:a];
                NSImage *pic = !i.image.template ? i.image : [i.image imageWithSymbolConfiguration:[NSImageSymbolConfiguration configurationWithHierarchicalColor:ink]];
                NSSize s = pic.size;
                [pic drawInRect:NSMakeRect(x + 34 - s.width / 2, y + 12 - s.height / 2, s.width, s.height)];
                [i.title drawAtPoint:NSMakePoint(x + (pic ? 50 : 26), y + 4) withAttributes:a];
                NSString *end = i.submenu ? @"›" : shortcut(i);
                [end drawAtPoint:NSMakePoint(x + w - 30 - [end sizeWithAttributes:a].width, y + 4) withAttributes:a];
            }
        }
    }];
    [NSGraphicsContext restoreGraphicsState];
    [[r representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:file atomically:YES];
}

static void flags(unsigned short code, NSEventModifierFlags mods) {
    NSWindow *to = g_front ?: g_win;
    [NSApp postEvent:[NSEvent keyEventWithType:NSEventTypeFlagsChanged location:NSZeroPoint modifierFlags:mods timestamp:NSProcessInfo.processInfo.systemUptime
        windowNumber:to.windowNumber context:nil characters:@"" charactersIgnoringModifiers:@"" isARepeat:NO keyCode:code] atStart:NO];
}
static void let_go(void) { flags(59, 0); }

static void key(NSString *chars, unsigned short code, NSEventModifierFlags mods, bool again, bool early) {
    for (int up = 0; up < 2; up++) {
        if (up && early) { let_go(); mods = 0; }
        [NSApp postEvent:[NSEvent keyEventWithType:up ? NSEventTypeKeyUp : NSEventTypeKeyDown location:NSZeroPoint modifierFlags:mods
            timestamp:NSProcessInfo.processInfo.systemUptime windowNumber:g_win.windowNumber context:nil characters:chars
            charactersIgnoringModifiers:chars isARepeat:again keyCode:code] atStart:NO];
    }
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

/// Moves the mouse in the page below it, and clicks when `button` is not -1.
static void page_mouse(NSPoint at, int button, uint32_t held) {
    NSView *v = [g_win.contentView hitTest:at];
    cef_browser_host_t *h = host_under(v);
    if (!h) return;
    while (v.superview != g_host) v = v.superview;
    NSPoint p = [v convertPoint:at fromView:nil];
    cef_mouse_event_t e = {(int)p.x, (int)(v.isFlipped ? p.y : v.bounds.size.height - p.y), held};
    h->send_mouse_move_event(h, &e, 0);
    for (int up = 0; button >= 0 && up < 2; up++) h->send_mouse_click_event(h, &e, button, up, 1);
    REL(h);
}

static void press(NSView *v, NSString *key) {
    if ([v isKindOfClass:NSButton.class] && [@[((NSButton *)v).keyEquivalent, ((NSButton *)v).title] containsObject:key]) [(NSButton *)v performClick:nil];
    for (NSView *x in v.subviews) press(x, key);
}

/// AppKit gives no typed keys to an app that cannot be active, so this does in the sheet what the keys do.
static bool sheet_key(NSString *key, NSString *text) {
    NSWindow *w = (g_front ?: g_win).attachedSheet;
    if (!w) return false;
    if (text) { if ([w.firstResponder isKindOfClass:NSTextView.class]) [(NSTextView *)w.firstResponder insertText:text replacementRange:NSMakeRange(NSNotFound, 0)]; }
    else if ([key isEqualToString:@"tab"]) [w selectNextKeyView:nil];
    else if ([key isEqualToString:@"return"]) [w.defaultButtonCell performClick:nil];
    else press(w.contentView, @"\e");
    return true;
}

static void print_labels(NSView *v) {
    if ([v isKindOfClass:NSTextField.class] && !((NSTextField *)v).editable) printf(" | %s%s", [((NSTextField *)v).stringValue stringByReplacingOccurrencesOfString:@"\n" withString:@" "].UTF8String,
        NSIsEmptyRect([((NSTextField *)v).cell expansionFrameWithFrame:v.bounds inView:v]) ? "" : " (cut)");
    for (NSView *x in v.subviews) print_labels(x);
}

/// The AppKit events of a mouse command.
static NSArray<NSNumber *> *mouse_types(NSString *command) {
    return @{@"move": @[@(NSEventTypeMouseMoved)], @"press": @[@(NSEventTypeLeftMouseDown)], @"drag": @[@(NSEventTypeLeftMouseDragged)], @"release": @[@(NSEventTypeLeftMouseUp)],
        @"click": @[@(NSEventTypeMouseMoved), @(NSEventTypeLeftMouseDown), @(NSEventTypeLeftMouseUp)],
        @"rclick": @[@(NSEventTypeMouseMoved), @(NSEventTypeRightMouseDown), @(NSEventTypeRightMouseUp)],
        @"mclick": @[@(NSEventTypeMouseMoved), @(NSEventTypeOtherMouseDown), @(NSEventTypeOtherMouseUp)]}[command];
}

static void print_text(NSView *v) {
    NSString *s = [v isKindOfClass:NSTextField.class] ? ((NSTextField *)v).stringValue : [v isKindOfClass:NSTextView.class] ? ((NSTextView *)v).string : @"";
    if (s.length) printf("text %s\n", s.UTF8String);
    for (NSView *x in v.subviews) print_text(x);
}

/// The same Apple event that macOS sends for a link, but only to this process.
static void open_url(NSString *url) {
    NSAppleEventDescriptor *e = [NSAppleEventDescriptor appleEventWithEventClass:kInternetEventClass eventID:kAEGetURL
        targetDescriptor:NSAppleEventDescriptor.currentProcessDescriptor returnID:kAutoGenerateReturnID transactionID:kAnyTransactionID];
    [e setParamDescriptor:[NSAppleEventDescriptor descriptorWithString:url] forKeyword:keyDirectObject];
    NSError *bad;
    if (![e sendEventWithOptions:NSAppleEventSendNoReply timeout:5 error:&bad]) printf("bad %s\n", bad.description.UTF8String);
}

@interface FakeDrag : NSObject
@property NSPoint draggingLocation;
@property NSPasteboard *draggingPasteboard;
@end
@implementation FakeDrag
- (NSWindow *)draggingDestinationWindow { return g_win; }
- (NSDragOperation)draggingSourceOperationMask { return NSDragOperationCopy; }
- (NSPoint)draggedImageLocation { return self.draggingLocation; }
- (NSImage *)draggedImage { return nil; }
- (id)draggingSource { return nil; }
- (NSInteger)draggingSequenceNumber { return 1; }
- (NSInteger)numberOfValidItemsForDrop { return 1; }
- (void)setNumberOfValidItemsForDrop:(NSInteger)n {}
@end

/// Gives a file to the view that takes files at this point, as AppKit does.
static void drop_file(NSPoint at, NSString *file) {
    NSView *v = [g_win.contentView hitTest:at];
    while (v && ![v.registeredDraggedTypes containsObject:NSPasteboardTypeFileURL]) v = v.superview;
    FakeDrag *d = [FakeDrag new];
    d.draggingLocation = at;
    d.draggingPasteboard = [NSPasteboard pasteboardWithUniqueName];
    [d.draggingPasteboard writeObjects:@[[NSURL fileURLWithPath:file]]];
    id<NSDraggingInfo> info = (id)d;
    printf("drop on %s", v.className.UTF8String ?: "nothing");
    printf(" enter %lu", v ? [v draggingEntered:info] : 0);
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 200 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
        printf("drag over %lu\n", [v draggingUpdated:info]);
        printf("dropped %d\n", [v performDragOperation:info]);
        fflush(stdout);
    });
}

/// AppKit has no function that makes a scroll event for a window, so the window goes in the private fields. It takes `c` and releases it.
static NSEvent *in_window(CGEventRef c, NSWindow *w, CGPoint at) {
    void (*place)(CGEventRef, CGPoint) = dlsym(RTLD_DEFAULT, "CGEventSetWindowLocation");
    CGEventSetIntegerValueField(c, (CGEventField)51, w.windowNumber);
    if (place) place(c, at);
    NSEvent *e = [NSEvent eventWithCGEvent:c];
    CFRelease(c);
    return e;
}

static void run(NSString *line) {
    NSArray<NSString *> *w = [line componentsSeparatedByString:@" "];
    NSString *rest = line.length > w[0].length ? [line substringFromIndex:w[0].length + 1] : @"";
    if ([w[0] isEqualToString:@"key"] && sheet_key(rest, nil)) {
    } else if ([w[0] isEqualToString:@"text"] && sheet_key(nil, rest)) {
    } else if ([w[0] isEqualToString:@"key"]) {
        NSDictionary *codes = @{@"return": @36, @"tab": @48, @"escape": @53, @"delete": @51, @"left": @123, @"right": @124, @"down": @125, @"up": @126,
            @"t": @17, @"w": @13, @"l": @37, @"d": @2, @"g": @5, @"n": @45, @"s": @1, @"r": @15, @"[": @33, @"]": @30,
            @"f": @3, @"=": @24, @"-": @27, @"0": @29, @"p": @35, @".": @47, @"u": @32, @"i": @34, @"a": @0, @"y": @16, @"q": @12, @"c": @8, @"f5": @96,
            @"1": @18, @"2": @19, @"3": @20, @"4": @21, @"5": @23, @"6": @22, @"7": @26, @"8": @28, @"9": @25,
            @"k": @40, @"b": @11, @"v": @9, @"x": @7, @"z": @6,
            @"f1": @122, @"f12": @111, @"home": @115, @"end": @119, @"pageup": @116, @"pagedown": @121, @"fdelete": @117, @"enter": @76};
        NSArray<NSString *> *p = [w[1] componentsSeparatedByString:@"+"];
        NSEventModifierFlags m = 0;
        if ([p containsObject:@"cmd"]) m |= NSEventModifierFlagCommand;
        if ([p containsObject:@"ctrl"]) m |= NSEventModifierFlagControl;
        if ([p containsObject:@"alt"]) m |= NSEventModifierFlagOption;
        if ([p containsObject:@"shift"]) m |= NSEventModifierFlagShift;
        NSNumber *code = codes[p.lastObject];
        NSDictionary *chars = @{@"return": @"\r", @"tab": @"\t", @"escape": @"\x1b", @"delete": @"\x7f",
            @"left": @"\uF702", @"right": @"\uF703", @"down": @"\uF701", @"up": @"\uF700",
            @"f1": @"\uF704", @"f5": @"\uF708", @"f12": @"\uF70F", @"home": @"\uF729", @"end": @"\uF72B", @"pageup": @"\uF72C", @"pagedown": @"\uF72D", @"fdelete": @"\uF728", @"enter": @"\x03"};
        // A keyboard sends "L" with shift. For "l", the menu bar takes ⇧⌘L as ⌘L.
        bool early = [w.lastObject isEqualToString:@"early"];
        key(chars[p.lastObject] ?: (m & NSEventModifierFlagShift ? p.lastObject.uppercaseString : p.lastObject), code.unsignedShortValue, m, [w.lastObject isEqualToString:@"repeat"], early);
        if (m && !early && ![w.lastObject isEqualToString:@"hold"]) let_go();
    } else if ([w[0] isEqualToString:@"flags"]) {
        flags(w[1].intValue, w[2].intValue);
    } else if ([w[0] isEqualToString:@"letgo"]) {
        let_go();
    } else if ([w[0] isEqualToString:@"text"]) {
        for (NSUInteger i = 0; i < rest.length; i++) key([rest substringWithRange:NSMakeRange(i, 1)], [rest characterAtIndex:i] == ' ' ? 49 : 0, 0, false, false);
    } else if (mouse_types(w[0])) {
        NSPoint at = NSMakePoint(w[1].doubleValue, g_win.contentView.bounds.size.height - w[2].doubleValue);
        // AppKit sends a drag to the view that got the press.
        bool page = ![w[0] isEqualToString:@"drag"] && ![w[0] isEqualToString:@"release"] && [[g_win.contentView hitTest:at] isDescendantOf:g_host];
        NSNumber *button = @{@"click": @(MBT_LEFT), @"mclick": @(MBT_MIDDLE), @"rclick": @(MBT_RIGHT)}[w[0]];
        // AppKit gives the keyboard to the view under a press.
        if (page && button) [g_win makeFirstResponder:[g_win.contentView hitTest:at]];
        if (page) page_mouse(at, button ? button.intValue : -1, [w.lastObject isEqualToString:@"cmd"] ? EVENTFLAG_COMMAND_DOWN : 0);
        // The Blood UI must know that the mouse left the sidebar.
        for (NSNumber *type in page ? mouse_types(@"move") : mouse_types(w[0]))
            [NSApp postEvent:[NSEvent mouseEventWithType:type.unsignedIntegerValue location:at modifierFlags:0 timestamp:NSProcessInfo.processInfo.systemUptime
                windowNumber:g_win.windowNumber context:nil eventNumber:0 clickCount:type.intValue != NSEventTypeMouseMoved pressure:0] atStart:NO];
    } else if ([w[0] isEqualToString:@"nudge"]) {
        CGEventRef c = CGEventCreateMouseEvent(NULL, kCGEventMouseMoved, CGPointZero, kCGMouseButtonLeft);
        // The number without the speed-up is different, so a test can tell which one the page got.
        CGEventSetIntegerValueField(c, kCGMouseEventDeltaX, 2 * w[1].intValue);
        CGEventSetIntegerValueField(c, kCGMouseEventDeltaY, 2 * w[2].intValue);
        CGEventSetIntegerValueField(c, kCGEventUnacceleratedPointerMovementX, w[1].intValue);
        CGEventSetIntegerValueField(c, kCGEventUnacceleratedPointerMovementY, w[2].intValue);
        [NSApp postEvent:[NSEvent eventWithCGEvent:c] atStart:NO];
        CFRelease(c);
    } else if ([w[0] isEqualToString:@"swipe"]) {
        // Two fingers on the trackpad.
        CGEventRef c = CGEventCreateScrollWheelEvent(NULL, kCGScrollEventUnitPixel, 2, w.count > 4 ? w[4].intValue : 0, w[3].intValue);
        NSEvent *e = in_window(c, g_win, NSMakePoint(w[1].doubleValue, w[2].doubleValue));
        printf("swipe %ld %s\n", e.windowNumber, NSStringFromPoint(e.locationInWindow).UTF8String);
        [NSApp postEvent:e atStart:NO];
    } else if ([w[0] isEqualToString:@"trace"]) {
        g_trace = rest.intValue;
    } else if ([w[0] isEqualToString:@"post"] || [w[0] isEqualToString:@"wheel"]) {
        NSWindow *to = g_front ?: g_win;
        bool wheel = [w[0] isEqualToString:@"wheel"];
        int x = wheel ? 1 : 2;
        NSPoint at = NSMakePoint(w[x].doubleValue, to.contentView.bounds.size.height - w[x + 1].doubleValue);
        NSEventType type = w[1].integerValue;
        NSEvent *e;
        if (wheel) {
            CGEventRef c = CGEventCreateScrollWheelEvent(NULL, kCGScrollEventUnitPixel, 2, w[4].intValue, w[3].intValue);
            CGEventSetIntegerValueField(c, kCGScrollWheelEventScrollPhase, w[5].intValue);
            CGEventSetIntegerValueField(c, kCGScrollWheelEventMomentumPhase, w[6].intValue);
            e = in_window(c, to, NSMakePoint(w[1].doubleValue, w[2].doubleValue));
        } else if (type == NSEventTypeOtherMouseDown || type == NSEventTypeOtherMouseUp || type == NSEventTypeOtherMouseDragged) {
            // Only a CGEvent keeps the number of the button. CoreGraphics has the same numbers for these types.
            CGEventRef c = CGEventCreateMouseEvent(NULL, (CGEventType)type, CGPointZero, w.count > 4 ? w[4].intValue : 2);
            e = in_window(c, to, CGPointMake(w[2].doubleValue, w[3].doubleValue));
        } else if (type == NSEventTypeMouseEntered || type == NSEventTypeMouseExited) {
            e = [NSEvent enterExitEventWithType:type location:at modifierFlags:0 timestamp:NSProcessInfo.processInfo.systemUptime
                windowNumber:to.windowNumber context:nil eventNumber:0 trackingNumber:0 userData:NULL];
        } else {
            e = [NSEvent mouseEventWithType:type location:at modifierFlags:0 timestamp:NSProcessInfo.processInfo.systemUptime
                windowNumber:to.windowNumber context:nil eventNumber:0 clickCount:type != NSEventTypeMouseMoved pressure:0];
        }
        [NSApp postEvent:e atStart:NO];
    } else if ([w[0] isEqualToString:@"mark"]) {
        [(id<NSTextInputClient>)g_win.firstResponder setMarkedText:rest selectedRange:NSMakeRange(rest.length, 0) replacementRange:NSMakeRange(NSNotFound, 0)];
    } else if ([w[0] isEqualToString:@"insert"]) {
        [(id<NSTextInputClient>)g_win.firstResponder insertText:rest replacementRange:NSMakeRange(NSNotFound, 0)];
    } else if ([w[0] isEqualToString:@"look"]) {
        vein_appearance(rest.intValue);
    } else if ([w[0] isEqualToString:@"shot"]) {
        NSMutableArray *all = [NSMutableArray arrayWithObject:g_win];
        if ((g_front ?: g_win).attachedSheet) [all insertObject:(g_front ?: g_win).attachedSheet atIndex:0];
        if (g_wall) [all addObject:g_wall];
        [picture_of(all, false) writeToFile:rest atomically:YES];
    } else if ([w[0] isEqualToString:@"find"]) {
        const char *t = [[w subarrayWithRange:NSMakeRange(4, w.count - 4)] componentsJoinedByString:@" "].UTF8String;
        vein_find(w[1].integerValue, (const uint8_t *)t, strlen(t), w[2].intValue, w[3].intValue);
    } else if ([w[0] isEqualToString:@"download"]) {
        vein_download(w[1].longLongValue, w[2].intValue);
    } else if ([w[0] isEqualToString:@"permit"]) {
        vein_permit(w[1].intValue, w[2].intValue);
    } else if ([w[0] isEqualToString:@"rights"]) {
        static uint8_t text[1 << 16];
        printf("%.*s\n", (int)vein_rights(rest.longLongValue, text, sizeof text), text);
    } else if ([w[0] isEqualToString:@"revoke"]) {
        const char *t = [NSString stringWithFormat:@"%@\t%@", w[2], [[w subarrayWithRange:NSMakeRange(3, w.count - 3)] componentsJoinedByString:@" "]].UTF8String;
        vein_revoke(w[1].longLongValue, (const uint8_t *)t, strlen(t));
    } else if ([w[0] isEqualToString:@"show"]) {
        vein_show(w[1].longLongValue, (const uint8_t *)w[3].UTF8String, strlen(w[3].UTF8String), w[2].intValue);
    } else if ([w[0] isEqualToString:@"rest"]) {
        push(EV_MEMORY, 0, w[1].intValue, nil);
    } else if ([w[0] isEqualToString:@"drop"]) {
        vein_drop(w[1].longLongValue);
    } else if ([w[0] isEqualToString:@"sheet"]) {
        printf("sheet");
        if ((g_front ?: g_win).attachedSheet) print_labels((g_front ?: g_win).attachedSheet.contentView);
        printf("\n");
    } else if ([w[0] isEqualToString:@"button"]) {
        press((g_front ?: g_win).attachedSheet.contentView, rest);
    } else if ([w[0] isEqualToString:@"clip"]) {
        NSString *types = [NSPasteboard.generalPasteboard.types componentsJoinedByString:@" "];
        printf("clip %s %s\n", types.UTF8String ?: "", [NSPasteboard.generalPasteboard stringForType:NSPasteboardTypeString].UTF8String ?: "");
    } else if ([w[0] isEqualToString:@"panel"]) {
        for (NSWindow *x in NSApp.windows) if (x.visible && x != g_win && x != g_wall && x.contentView) {
            print_text(x.contentView);
            NSView *all = x.contentView.superview;
            NSBitmapImageRep *r = [all bitmapImageRepForCachingDisplayInRect:all.bounds];
            [all cacheDisplayInRect:all.bounds toBitmapImageRep:r];
            [[r representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:rest atomically:YES];
        }
    } else if ([w[0] isEqualToString:@"windows"]) {
        for (NSWindow *x in NSApp.windows) if (x.visible) { printf("window %ld %s %s%s", x.level, x.className.UTF8String, [x.className hasPrefix:@"Native"] && !(x.styleMask & NSWindowStyleMaskTitled) ? "(no title bar) " : "", x.title.UTF8String); print_labels(x.contentView); printf("\n"); }
    } else if ([w[0] isEqualToString:@"front"]) {
        g_front = nil;
        for (NSWindow *x in NSApp.windows) if (rest.length && x.visible && [x.title containsString:rest]) g_front = x;
    } else if ([w[0] isEqualToString:@"popup"]) {
        rest = [[[rest substringFromIndex:w[1].length + 1] stringByReplacingOccurrencesOfString:@"\\n" withString:@"\n"] stringByReplacingOccurrencesOfString:@"\\t" withString:@"\t"];
        vein_menu(w[1].longLongValue, (const uint8_t *)rest.UTF8String, strlen(rest.UTF8String), 100, 100);
    } else if ([w[0] isEqualToString:@"menu"] || [w[0] isEqualToString:@"dock"]) {
        g_menu = [w[0] isEqualToString:@"menu"] ? NSApp.mainMenu : [NSApp.delegate applicationDockMenu:NSApp];
        [g_menu update];
        for (NSMenuItem *i in g_menu.itemArray) [i.submenu update];
        if (rest.length) printf("%s\n", take_item(item_at(g_menu, rest)) ? "done" : "not enabled"); else print_menu(g_menu, @"");
    } else if ([w[0] isEqualToString:@"blur"]) {
        [NSNotificationCenter.defaultCenter postNotificationName:NSWindowDidResignKeyNotification object:g_win];
    } else if ([w[0] isEqualToString:@"choose"]) {
        g_choice = rest;
    } else if ([w[0] isEqualToString:@"menushot"]) {
        NSMutableArray *all = [NSMutableArray arrayWithArray:g_menu == NSApp.mainMenu ? @[] : @[g_menu]];
        for (NSMenuItem *i in g_menu.itemArray) if (i.submenu) { i.submenu.title = i.title; [all addObject:i.submenu]; }
        draw_menus(all, rest);
    } else if ([w[0] isEqualToString:@"bar"]) {
        run(@"key cmd+t");
        wait_bar(NSProcessInfo.processInfo.systemUptime);
    } else if ([w[0] isEqualToString:@"quit"]) {
        [NSApp terminate:nil];
    } else if ([w[0] isEqualToString:@"close"]) {
        [g_win performClose:nil];
        printf("visible %d\n", g_win.visible);
    } else if ([w[0] isEqualToString:@"dropfile"]) {
        drop_file(NSMakePoint(w[1].doubleValue, g_win.contentView.bounds.size.height - w[2].doubleValue), [[w subarrayWithRange:NSMakeRange(3, w.count - 3)] componentsJoinedByString:@" "]);
    } else if ([w[0] isEqualToString:@"fullscreen"]) {
        [g_win toggleFullScreen:nil];
    } else if ([w[0] isEqualToString:@"views"]) {
        printf("views %s of %s hidden %d pages %lu corner %.0f in %.0f glass %lu keyboard %s\n", NSStringFromRect(g_host.frame).UTF8String, NSStringFromSize(g_host.superview.bounds.size).UTF8String, g_host.hidden,
            g_host.subviews.count, g_host.layer.cornerRadius, [[g_win valueForKey:@"cornerRadius"] doubleValue], [[g_host.superview.subviews valueForKey:@"className"] filteredArrayUsingPredicate:[NSPredicate predicateWithFormat:@"SELF = 'GlassPanel'"]].count, g_win.firstResponder.className.UTF8String);
    } else if ([w[0] isEqualToString:@"record"]) {
        vein_record(rest.intValue);
    } else if ([w[0] isEqualToString:@"openurl"]) {
        open_url(rest);
    } else if ([w[0] isEqualToString:@"dockclick"]) {
        [NSApp.delegate applicationShouldHandleReopen:NSApp hasVisibleWindows:g_win.visible];
        printf("visible %d\n", g_win.visible);
    } else if ([w[0] isEqualToString:@"frame"]) {
        if (w.count == 5) [g_win setFrame:NSMakeRect(w[1].doubleValue, w[2].doubleValue, w[3].doubleValue, w[4].doubleValue) display:YES];
        printf("frame %s buttons %d\n", NSStringFromRect(g_win.frame).UTF8String, ![g_win standardWindowButton:NSWindowCloseButton].hidden);
    }
    printf("ok %s\n", line.UTF8String);
    fflush(stdout);
}

/// The place of a crash, as library and offset. macOS does not write a report for each one.
static void crashed_at(int sig) {
    void *at[40];
    int n = backtrace(at, 40);
    dprintf(2, "CRASH signal %d\n", sig);
    for (int i = 0; i < n; i++) {
        Dl_info d = {0};
        dladdr(at[i], &d);
        dprintf(2, "at %s 0x%lx %s\n", d.dli_fname ? strrchr(d.dli_fname, '/') + 1 : "?", (long)at[i] - (long)d.dli_fbase, d.dli_sname ?: "");
    }
    signal(sig, SIG_DFL);
    raise(sig);
}

static void swap(Class c, SEL name, id body) { method_setImplementation(class_getInstanceMethod(c, name), imp_implementationWithBlock(body)); }

/// Keeps a test away from the user: no Dock icon, no activation, and each window stays behind the desktop picture.
/// The windows still act as if they have the keyboard.
void vein_background(void) {
    // macOS makes a new app active during its start, and then it takes the user's keys. A prohibited app cannot become active.
    // Chromium gives such an app no mouse events, so `page_mouse` gives them to the page itself.
    [NSApp setActivationPolicy:NSApplicationActivationPolicyProhibited];
    swap(NSApplication.class, @selector(setActivationPolicy:), ^BOOL(id a, NSInteger p) { return YES; });
    [NSNotificationCenter.defaultCenter addObserverForName:NSApplicationDidBecomeActiveNotification object:nil queue:nil
        usingBlock:^(id n) { printf("ACTIVE\n"); fflush(stdout); [NSApp deactivate]; }];
    // macOS hides such an app a moment after its start. In a hidden window the page has no keyboard and cannot be full screen.
    swap(NSApplication.class, NSSelectorFromString(@"_doHideMaybeFakingIt:"), ^(id a, BOOL fake) {});
    swap(NSApplication.class, @selector(activateIgnoringOtherApps:), ^(id a, BOOL force) {});
    swap(NSApplication.class, @selector(activate), ^(id a) {});
    // Picture in picture asks for a level above all windows.
    void (*level)(id, SEL, NSInteger) = (void *)class_getMethodImplementation(NSWindow.class, @selector(setLevel:));
    swap(NSWindow.class, @selector(setLevel:), ^(NSWindow *w, NSInteger to) { level(w, @selector(setLevel:), CGWindowLevelForKey(kCGDesktopWindowLevelKey) - 1); });
    [NSNotificationCenter.defaultCenter addObserverForName:NSApplicationDidFinishLaunchingNotification object:nil queue:nil usingBlock:^(id n) {
        const char *url = getenv("VEIN_TEST_URL");
        if (url) { printf("early %d\n", !g_ready); open_url(@(url)); }
    }];
    void (^show)(NSWindow *, id) = ^(NSWindow *w, id from) {
        w.level = CGWindowLevelForKey(kCGDesktopWindowLevelKey) - 1;
        w.collectionBehavior = NSWindowCollectionBehaviorStationary | NSWindowCollectionBehaviorIgnoresCycle;
        [w orderBack:nil];
        [NSNotificationCenter.defaultCenter postNotificationName:NSWindowDidBecomeKeyNotification object:w];
    };
    swap(NSWindow.class, @selector(makeKeyAndOrderFront:), ^(NSWindow *w, id from) {
        // A test reads this: behind other windows, nothing else shows that the window was asked to come to the front.
        if (w == g_win) { printf("main window to the front\n"); fflush(stdout); }
        show(w, from);
    });
    swap(NSWindow.class, @selector(orderFront:), show);
    swap(NSWindow.class, @selector(orderFrontRegardless), ^(NSWindow *w) { show(w, nil); });
    // Sheets, menus and tool windows come this way.
    void (*order)(id, SEL, NSInteger, NSInteger) = (void *)class_getMethodImplementation(NSWindow.class, @selector(orderWindow:relativeTo:));
    swap(NSWindow.class, @selector(orderWindow:relativeTo:), ^(NSWindow *w, NSInteger how, NSInteger to) {
        if (how != NSWindowOut) w.level = CGWindowLevelForKey(kCGDesktopWindowLevelKey) - 1;
        order(w, @selector(orderWindow:relativeTo:), how, to);
    });
    // A made event has no button number. `post` can give one.
    swap(NSEvent.class, @selector(buttonNumber), ^NSInteger(NSEvent *e) {
        if (e.type == NSEventTypeRightMouseDown || e.type == NSEventTypeRightMouseUp) return 1;
        if (e.type != NSEventTypeOtherMouseDown && e.type != NSEventTypeOtherMouseUp && e.type != NSEventTypeOtherMouseDragged) return 0;
        return CGEventGetIntegerValueField(e.CGEvent, kCGMouseEventButtonNumber) ?: 2;
    });
    // macOS gives a mouse press only to an app that can become active, so the view gets it here.
    void (*send)(id, SEL, NSEvent *) = (void *)class_getMethodImplementation(NSApp.class, @selector(sendEvent:));
    swap(NSApp.class, @selector(sendEvent:), ^(id a, NSEvent *e) {
        if (g_trace) { printf("sent %lu\n", e.type); fflush(stdout); }
        NSView *hit = e.window == g_win ? [g_win.contentView hitTest:e.locationInWindow] : nil;
        if (hit && e.type == NSEventTypeLeftMouseDown) [hit mouseDown:e];
        else if (hit && e.type == NSEventTypeRightMouseDown) [hit rightMouseDown:e];
        else if (hit && e.type == NSEventTypeOtherMouseDown) [hit otherMouseDown:e];
        // AppKit gives typed keys only to an active app.
        else if ((e.type == NSEventTypeKeyDown || e.type == NSEventTypeKeyUp) && !(e.modifierFlags & NSEventModifierFlagCommand) && [g_win.firstResponder isKindOfClass:NSView.class] && [(NSView *)g_win.firstResponder isDescendantOf:g_host])
            e.type == NSEventTypeKeyDown ? [g_win.firstResponder keyDown:e] : [g_win.firstResponder keyUp:e];
        // A modifier key too. Only Vein and the Blood loop send one here, for the window that gets it.
        else if (e.type == NSEventTypeFlagsChanged && [e.window.firstResponder isKindOfClass:NSView.class]) [e.window.firstResponder flagsChanged:e];
        else send(a, @selector(sendEvent:), e);
    });
    // A menu would open in front, so print it and run the picked item.
    swap(object_getClass(NSMenu.class), @selector(popUpContextMenu:withEvent:forView:), ^(id c, NSMenu *m, id e, id v) {
        if ([m.delegate respondsToSelector:@selector(menuWillOpen:)]) [m.delegate menuWillOpen:m];
        printf("menu");
        for (NSMenuItem *i in m.itemArray) printf(" | %s", i.separatorItem ? "-" : i.title.UTF8String);
        printf("\n");
        fflush(stdout);
        take_item(item_at(g_menu = m, g_choice ?: @""));
        g_choice = nil;
        if ([m.delegate respondsToSelector:@selector(menuDidClose:)]) [m.delegate menuDidClose:m];
    });
    // No other application opens.
    swap(NSWorkspace.class, @selector(openURL:), ^BOOL(id c, NSURL *u) { printf("open %s\n", u.absoluteString.UTF8String); fflush(stdout); return YES; });
    swap(NSWorkspace.class, @selector(openURLs:withApplicationAtURL:configuration:completionHandler:), ^(id c, NSArray<NSURL *> *u, NSURL *app, id how, id end) {
        printf("open %s with %s\n", u[0].absoluteString.UTF8String, app.lastPathComponent.UTF8String); fflush(stdout); });
    swap(NSWorkspace.class, @selector(setDefaultApplicationAtURL:toOpenURLsWithScheme:completionHandler:), ^(id c, NSURL *app, NSString *scheme, void (^end)(NSError *)) {
        printf("default %s\n", scheme.UTF8String);
        if (end) end(nil);
    });
    swap(NSWorkspace.class, @selector(activateFileViewerSelectingURLs:), ^(id c, NSArray<NSURL *> *u) { printf("show %s\n", u[0].absoluteString.UTF8String); fflush(stdout); });
    // These would open on the screen of the user. A list field of a page opens a menu.
    swap(NSPopUpButtonCell.class, @selector(performClickWithFrame:inView:), ^(id c, NSRect r, id v) { printf("list\n"); fflush(stdout); });
    swap(NSSharingServicePicker.class, @selector(showRelativeToRect:ofView:preferredEdge:), ^(NSSharingServicePicker *p, NSRect r, id v, NSRectEdge e) {
        printf("share sheet\n"); fflush(stdout);
        [p.delegate sharingServicePicker:p didChooseSharingService:nil]; });
    swap(NSColorSampler.class, @selector(showSamplerWithSelectionHandler:), ^(id c, void (^end)(NSColor *)) { printf("color sampler\n"); fflush(stdout); end(nil); });
    // The user's clipboard stays as it is.
    NSPasteboard *own = [NSPasteboard pasteboardWithUniqueName];
    swap(object_getClass(NSPasteboard.class), @selector(generalPasteboard), ^NSPasteboard *(id c) { return own; });
    swap(NSPrintPanel.class, @selector(runModalWithPrintInfo:), ^NSInteger(id p, id info) {
        // The real panel runs its own loop, so the keys must arrive in the mode of that loop.
        int keys = 0;
        for (int i = 0; i < 20; i++) [NSApp postEvent:[NSEvent keyEventWithType:NSEventTypeKeyDown location:NSZeroPoint modifierFlags:0 timestamp:0 windowNumber:0 context:nil characters:@"1" charactersIgnoringModifiers:@"1" isARepeat:NO keyCode:18] atStart:NO];
        while ([NSApp nextEventMatchingMask:NSEventMaskKeyDown untilDate:NSDate.distantPast inMode:NSModalPanelRunLoopMode dequeue:YES]) keys++;
        printf("print panel, %d keys\n", keys);
        fflush(stdout);
        return NSModalResponseCancel;
    });
    swap(NSMenu.class, @selector(popUpMenuPositioningItem:atLocation:inView:), ^BOOL(NSMenu *m, id first, NSPoint at, id v) {
        print_menu(g_menu = m, @"");
        return take_item(item_at(m, g_choice ?: @""));
    });
    // Full screen would open a space in front of the user. The window only acts as if it is there.
    static __weak NSWindow *full;
    NSUInteger (*style)(id, SEL) = (void *)class_getMethodImplementation(NSWindow.class, @selector(styleMask));
    swap(NSWindow.class, @selector(styleMask), ^NSUInteger(NSWindow *w) { return style(w, @selector(styleMask)) | (w == full ? NSWindowStyleMaskFullScreen : 0); });
    swap(NSWindow.class, @selector(toggleFullScreen:), ^(NSWindow *w, id from) {
        bool leave = w == full;
        [NSNotificationCenter.defaultCenter postNotificationName:leave ? NSWindowWillExitFullScreenNotification : NSWindowWillEnterFullScreenNotification object:w];
        full = leave ? nil : w;
        printf("full screen %d %s\n", !leave, w == g_win ? "main" : "popup");
        dispatch_async(dispatch_get_main_queue(), ^{ [NSNotificationCenter.defaultCenter postNotificationName:leave ? NSWindowDidExitFullScreenNotification : NSWindowDidEnterFullScreenNotification object:w]; });
    });
    void (^chosen)(NSOpenPanel *, NSWindow *, void (^)(NSModalResponse)) = ^(NSOpenPanel *p, NSWindow *w, void (^end)(NSModalResponse)) {
        printf("file panel on %s\n", w == g_win ? "the window" : "another window");
        fflush(stdout);
        dispatch_async(dispatch_get_main_queue(), ^{ end(g_choice ? NSModalResponseOK : NSModalResponseCancel); });
    };
    swap(NSSavePanel.class, @selector(beginSheetModalForWindow:completionHandler:), chosen);
    swap(NSSavePanel.class, @selector(URL), ^NSURL *(id p) { return g_choice ? [NSURL fileURLWithPath:g_choice] : nil; });
    swap(NSOpenPanel.class, @selector(beginSheetModalForWindow:completionHandler:), chosen);
    swap(NSOpenPanel.class, @selector(beginWithCompletionHandler:), ^(id p, void (^end)(NSModalResponse)) { chosen(p, nil, end); });
    swap(NSOpenPanel.class, @selector(URLs), ^NSArray *(id p) { return g_choice ? @[[NSURL fileURLWithPath:g_choice]] : @[]; });
    swap(NSWindow.class, @selector(makeKeyWindow), ^(NSWindow *w) {});
    swap(NSWindow.class, @selector(isKeyWindow), ^BOOL(NSWindow *w) { return w.isVisible; });
    swap(NSApplication.class, @selector(keyWindow), ^NSWindow *(id a) { return g_front ?: g_win; });
}

/// A picture below the window, so that the glass has something to show.
static void wall(NSString *file) {
    NSWindow *w = g_wall = [[NSWindow alloc] initWithContentRect:NSInsetRect(g_win.frame, -40, -40) styleMask:NSWindowStyleMaskBorderless backing:NSBackingStoreBuffered defer:NO];
    w.contentView = [NSImageView imageViewWithImage:[[NSImage alloc] initWithContentsOfFile:file]];
    ((NSImageView *)w.contentView).imageScaling = NSImageScaleAxesIndependently;
    [w orderBack:nil];
    [w orderWindow:NSWindowBelow relativeTo:g_win.windowNumber];
}

void vein_drive(NSWindow *win, double shown) {
    g_win = win;
    for (int sig = 0; sig < NSIG; sig++) if (sig == SIGSEGV || sig == SIGBUS || sig == SIGTRAP || sig == SIGILL || sig == SIGABRT) signal(sig, crashed_at);
    if (getenv("VEIN_WALL")) wall(@(getenv("VEIN_WALL")));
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
