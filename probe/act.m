// Real mouse and key events for the window of Vein on a Mac of GitHub: click X Y | move X Y | key CODE [cmd] | where
#import <Cocoa/Cocoa.h>
static CGRect where(void) {
    NSArray *all = CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly, kCGNullWindowID));
    CGRect best = CGRectNull;
    for (NSDictionary *w in all) if ([w[@"kCGWindowOwnerName"] isEqual:@"Vein"] && [w[@"kCGWindowLayer"] intValue] == 0) { CGRect r; CGRectMakeWithDictionaryRepresentation((CFDictionaryRef)w[@"kCGWindowBounds"], &r); if (r.size.width > 700 && (CGRectIsNull(best) || r.size.width > best.size.width)) best = r; }
    return best;
}
static void post(CGEventType t, CGPoint at, int n) { CGEventRef e = CGEventCreateMouseEvent(NULL, t, at, kCGMouseButtonLeft); CGEventSetIntegerValueField(e, kCGMouseEventClickState, n); CGEventPost(kCGHIDEventTap, e); CFRelease(e); usleep(60000); }
int main(int c, char **v) { @autoreleasepool {
    CGRect r = where();
    if (!strcmp(v[1], "where")) { printf("%.0f %.0f %.0f %.0f\n", r.origin.x, r.origin.y, r.size.width, r.size.height); return 0; }
    if (!strcmp(v[1], "key")) {
        for (int down = 1; down >= 0; down--) { CGEventRef e = CGEventCreateKeyboardEvent(NULL, atoi(v[2]), down); CGEventSetFlags(e, c > 3 ? kCGEventFlagMaskCommand : 0); CGEventPost(kCGHIDEventTap, e); CFRelease(e); usleep(50000); }
        return 0;
    }
    if (!strcmp(v[1], "at")) { CGPoint p = CGPointMake(atof(v[2]), atof(v[3])); post(kCGEventMouseMoved, p, 0); post(kCGEventLeftMouseDown, p, 1); post(kCGEventLeftMouseUp, p, 1); return 0; }
    CGPoint at = CGPointMake(r.origin.x + atof(v[2]), r.origin.y + atof(v[3]));
    post(kCGEventMouseMoved, at, 0); usleep(150000);
    if (!strcmp(v[1], "wheel")) { CGEventRef e = CGEventCreateScrollWheelEvent(NULL, kCGScrollEventUnitPixel, 1, atoi(v[4])); CGEventPost(kCGHIDEventTap, e); CFRelease(e); usleep(30000); }
    if (!strcmp(v[1], "nudge")) { post(kCGEventLeftMouseDown, at, 1); at.x += 2; post(kCGEventLeftMouseDragged, at, 1); at.y += 1; post(kCGEventLeftMouseDragged, at, 1); post(kCGEventLeftMouseUp, at, 1); }
    if (!strcmp(v[1], "click")) { post(kCGEventLeftMouseDown, at, 1); post(kCGEventLeftMouseUp, at, 1); }
} return 0; }
