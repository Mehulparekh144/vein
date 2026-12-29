// The parts of a Mac app around the window: native menus.
#import "vein.h"

@interface MenuPick : NSObject
@end
@implementation MenuPick
- (void)pick:(NSMenuItem *)item { push(EV_PICK, [item.representedObject unsignedLongLongValue], (uint32_t)item.tag, nil); }
@end

/// Shows a menu. One line for each row: title, SF Symbol name and flags, with a tab character between them.
/// Line `-` = separator. A line that starts with `>` goes in the submenu of the row above it.
/// Flags: d = disabled, c = checked. x and y are points from the top left of the window. x below 0 = at the mouse.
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
        bool sub = [line hasPrefix:@">"];
        NSMenu *in = menu;
        if (sub && menu.numberOfItems) {
            NSMenuItem *parent = menu.itemArray.lastObject;
            if (!parent.submenu) { parent.submenu = [NSMenu new]; parent.submenu.autoenablesItems = NO; }
            in = parent.submenu;
        }
        NSArray<NSString *> *f = [sub ? [line substringFromIndex:1] : line componentsSeparatedByString:@"\t"];
        if ([f[0] isEqualToString:@"-"]) { [in addItem:NSMenuItem.separatorItem]; continue; }
        NSMenuItem *item = [in addItemWithTitle:f[0] action:@selector(pick:) keyEquivalent:@""];
        item.target = pick;
        item.tag = ix;
        item.representedObject = @(id);
        if (f.count > 1 && f[1].length) item.image = [NSImage imageWithSystemSymbolName:f[1] accessibilityDescription:nil];
        if (f.count > 2) { item.enabled = ![f[2] containsString:@"d"]; item.state = [f[2] containsString:@"c"]; }
    }
    // A run loop block, not the main queue: Chromium works on the main queue and must go on while the menu is open.
    [NSRunLoop.mainRunLoop performBlock:^{
        NSView *v = x < 0 ? nil : g_host.window.contentView;
        NSPoint at = v ? NSMakePoint(x, v.bounds.size.height - y) : NSEvent.mouseLocation;
        if (![menu popUpMenuPositioningItem:nil atLocation:at inView:v]) push(EV_PICK, id, UINT32_MAX, nil);
    }];
}
