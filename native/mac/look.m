// How the window looks: light or dark, less motion, the glass panel under the command bar, and site icons.
#import "vein.h"
#import <QuartzCore/QuartzCore.h>
#include "include/capi/cef_image_capi.h"

static NSString *g_icons; // folder of the icon files

@interface Watcher : NSObject
@end
@implementation Watcher
- (void)observeValueForKeyPath:(NSString *)k ofObject:(id)o change:(NSDictionary *)c context:(void *)x { push(EV_LOOK, 0, vein_look(), nil); }
- (void)changed:(NSNotification *)n { push(EV_LOOK, 0, vein_look(), nil); }
@end

/// Bits: 1 = dark, 2 = less motion, 4 = less transparency, 8 = the round windows of macOS 26.
uint32_t vein_look(void) {
    POOL;
    static Watcher *watch;
    NSNotificationCenter *center = NSWorkspace.sharedWorkspace.notificationCenter;
    if (!watch) {
        watch = [Watcher new];
        [NSApp addObserver:watch forKeyPath:@"effectiveAppearance" options:0 context:NULL];
        [center addObserver:watch selector:@selector(changed:) name:NSWorkspaceAccessibilityDisplayOptionsDidChangeNotification object:nil];
    }
    BOOL dark = [[NSApp.effectiveAppearance bestMatchFromAppearancesWithNames:@[NSAppearanceNameAqua, NSAppearanceNameDarkAqua]] isEqualToString:NSAppearanceNameDarkAqua];
    NSWorkspace *w = NSWorkspace.sharedWorkspace;
    return (dark ? 1 : 0) | (w.accessibilityDisplayShouldReduceMotion ? 2 : 0) | (w.accessibilityDisplayShouldReduceTransparency ? 4 : 0) | (page_radius() > 12 ? 8 : 0);
}

/// 0 = as macOS, 1 = light, 2 = dark. Pages follow it too.
void vein_appearance(uint32_t mode) {
    POOL;
    NSApp.appearance = mode == 0 ? nil : [NSAppearance appearanceNamed:mode == 1 ? NSAppearanceNameAqua : NSAppearanceNameDarkAqua];
}

uint64_t vein_when(uint64_t ns, uint8_t *out, size_t n) {
    POOL;
    static NSDateFormatter *day, *time;
    if (!day) {
        day = [NSDateFormatter new];
        day.dateStyle = NSDateFormatterMediumStyle;
        day.doesRelativeDateFormatting = YES;
        time = [NSDateFormatter new];
        time.timeStyle = NSDateFormatterShortStyle;
    }
    NSDate *d = [NSDate dateWithTimeIntervalSince1970:ns / 1e9];
    NSString *text = [([NSCalendar.currentCalendar isDateInToday:d] ? time : day) stringFromDate:d];
    NSUInteger used = 0;
    [text getBytes:out maxLength:n usedLength:&used encoding:NSUTF8StringEncoding options:0 range:NSMakeRange(0, text.length) remainingRange:NULL];
    return used;
}

int32_t vein_picture(const uint8_t *name, size_t len, uint8_t *px, size_t n) {
    POOL;
    NSData *d = [NSData dataWithContentsOfFile:[NSBundle.mainBundle.resourcePath stringByAppendingPathComponent:utf8(name, len)]];
    if (d.length != n) return 0;
    [d getBytes:px length:n];
    return 1;
}

/// Blood draws a wide shadow with a visible step at the corners. This one is smooth. It leaves out the panel, or the glass becomes dark.
static void cast_shadow(CALayer *l, CGRect r, float radius, BOOL dark) {
    CGPathRef path = CGPathCreateWithRoundedRect(r, radius, radius, NULL);
    CGMutablePathRef outside = CGPathCreateMutableCopy(path);
    CGPathAddRect(outside, NULL, CGRectInset(r, -120, -120));
    CAShapeLayer *mask = [CAShapeLayer layer];
    mask.path = outside;
    mask.fillRule = kCAFillRuleEvenOdd;
    l.mask = mask;
    l.shadowPath = path;
    l.shadowRadius = 22;
    l.shadowOffset = CGSizeMake(0, -16);
    l.shadowOpacity = dark ? 0.5 : 0.24;
    CGPathRelease(outside);
    CGPathRelease(path);
}

@interface GlassPanel : NSView
@property CALayer *cast; // NSView has a `shadow` of its own
@end
@implementation GlassPanel
@end

/// Puts native glass with a shadow between the page and the Blood overlay. `w` = 0 removes it. Panel 0 is above the others.
void vein_glass(uint32_t ident, float x, float y, float w, float h, float radius, uint32_t dark) {
    POOL;
    static NSMutableDictionary<NSNumber *, GlassPanel *> *panels;
    if (!panels) panels = [NSMutableDictionary new];
    GlassPanel *panel = panels[@(ident)];
    NSView *root = g_host.superview;
    if (!root) return;
    if (w <= 0) {
        NSView *old = panel;
        [panels removeObjectForKey:@(ident)];
        [NSAnimationContext runAnimationGroup:^(NSAnimationContext *c) { c.duration = 0.12; old.animator.alphaValue = 0; }
                            completionHandler:^{ [old removeFromSuperview]; }];
        return;
    }
    NSRect to = NSMakeRect(x, root.bounds.size.height - y - h, w, h);
    if (!panel) {
        panel = panels[@(ident)] = [[GlassPanel alloc] initWithFrame:to];
        panel.wantsLayer = YES;
        [panel.layer addSublayer:panel.cast = [CALayer layer]];
        Class glass = NSClassFromString(@"NSGlassEffectView");
        NSView *g = [[glass ?: NSVisualEffectView.class alloc] initWithFrame:panel.bounds];
        if (glass) {
            [g setValue:@(radius) forKey:@"cornerRadius"];
        } else {
            NSVisualEffectView *v = (NSVisualEffectView *)g;
            v.material = NSVisualEffectMaterialPopover;
            v.blendingMode = NSVisualEffectBlendingModeWithinWindow;
            v.state = NSVisualEffectStateActive;
            v.wantsLayer = YES;
            v.layer.cornerRadius = radius;
            v.layer.masksToBounds = YES;
        }
        g.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
        [panel addSubview:g];
        NSView *below = g_host;
        if (!ident) for (NSView *v in root.subviews) if ([v isKindOfClass:GlassPanel.class]) below = v;
        [root addSubview:panel positioned:NSWindowAbove relativeTo:below];
        // The Blood part comes one frame later. Glass without text looks broken, so it fades in for a moment.
        panel.alphaValue = 0;
        [NSAnimationContext runAnimationGroup:^(NSAnimationContext *c) { c.duration = 0.05; panel.animator.alphaValue = 1; }];
    }
    panel.appearance = [NSAppearance appearanceNamed:dark ? NSAppearanceNameDarkAqua : NSAppearanceNameAqua];
    panel.frame = to;
    [CATransaction begin];
    CATransaction.disableActions = YES;
    cast_shadow(panel.cast, CGRectMake(0, 0, w, h), radius, dark);
    [CATransaction commit];
}

@interface Bars : NSView
@property bool seen;
@property CALayer *all;
@end
@implementation Bars
- (NSView *)hitTest:(NSPoint)p { return nil; }
@end

/// Three bars that move while tab `tab` plays, in the 12 x 12 points at (x, y). They show only between `top` and `bottom`. Core Animation moves them, so Vein draws no frame.
/// Bits of `how`: 1 = they stand still, 2 = above the pages. Call it for each tab, then with tab 0: that removes the bars that got no call.
void vein_bars(uint64_t tab, float x, float y, float top, float bottom, float r, float g, float b, uint32_t how) {
    POOL;
    static NSMutableDictionary<NSNumber *, Bars *> *shown;
    if (!shown) shown = [NSMutableDictionary new];
    if (!tab) {
        for (NSNumber *k in shown.allKeys) {
            if (!shown[k].seen) { [shown[k] removeFromSuperview]; shown[k] = nil; } else shown[k].seen = false;
        }
        return;
    }
    // Blood draws the sidebar above the pages in a view of its own, and puts that view on top again with each frame.
    NSView *root = g_host.superview, *over = nil;
    for (NSView *view in root.subviews) if ([view isKindOfClass:NSClassFromString(@"UiOverlayMetalView")]) over = view;
    if (how & 2) root = over;
    if (!root) return;
    // A change of `how` needs other layers.
    NSNumber *key = @(tab << 2 | how);
    Bars *v = shown[key];
    [CATransaction begin];
    CATransaction.disableActions = YES;
    if (!v) {
        v = shown[key] = [Bars new];
        v.wantsLayer = YES;
        v.layer.masksToBounds = YES;
        [v.layer addSublayer:v.all = [CALayer layer]];
        NSArray *tall = @[@5, @9.5, @6.5, @12, @4.5, @10.5, @7.5, @11.5];
        for (int i = 0; i < 3; i++) {
            NSMutableArray *way = [NSMutableArray new];
            for (int k = 0; k <= 8; k++) [way addObject:tall[(k * (int[]){3, 5, 1}[i] + i * 2) % 8]];
            CALayer *one = [CALayer layer];
            one.frame = CGRectMake(0.4 + 4.4 * i, 6 - [way[0] doubleValue] / 2, 2.4, [way[0] doubleValue]);
            one.cornerRadius = 1.2;
            [v.all addSublayer:one];
            if (how & 1) continue;
            CAKeyframeAnimation *move = [CAKeyframeAnimation animationWithKeyPath:@"bounds.size.height"];
            move.values = way;
            move.calculationMode = kCAAnimationCubic; // It keeps its speed through each height, so a bar never stops.
            move.duration = (double[]){2.1, 2.6, 1.8}[i];
            move.repeatCount = HUGE_VALF;
            move.removedOnCompletion = NO;
            [one addAnimation:move forKey:nil];
        }
        CABasicAnimation *come = [CABasicAnimation animationWithKeyPath:@"opacity"];
        come.fromValue = @0;
        come.duration = 0.2;
        [v.layer addAnimation:come forKey:nil];
    }
    if (v.superview != root) [root addSubview:v positioned:NSWindowBelow relativeTo:how & 2 ? nil : g_host];
    v.seen = true;
    // The rows count from the top, also while the user changes the height of the window.
    v.autoresizingMask = root.isFlipped ? NSViewMaxYMargin : NSViewMinYMargin;
    NSRect at = NSMakeRect(x, y, 12, 12), in = NSIntersectionRect(at, NSMakeRect(x, top, 12, fmaxf(bottom - top, 0)));
    if (!root.isFlipped) { at.origin.y = root.bounds.size.height - NSMaxY(at); in.origin.y = root.bounds.size.height - NSMaxY(in); }
    v.hidden = NSIsEmptyRect(in);
    v.frame = in;
    v.all.position = [v convertRect:at fromView:root].origin;
    CGColorSpaceRef linear = CGColorSpaceCreateWithName(kCGColorSpaceLinearSRGB);
    CGColorRef ink = CGColorCreate(linear, (CGFloat[]){r, g, b, 1});
    for (CALayer *one in v.all.sublayers) one.backgroundColor = ink;
    CGColorRelease(ink);
    CGColorSpaceRelease(linear);
    [CATransaction commit];
}

// ---- Site icons. Each one is a file with 64 x 64 RGBA pixels, named by the host.

typedef struct { cef_download_image_callback_t cb; _Atomic int refs; void *host; } IconJob;
static void CEF_CALLBACK job_add(cef_base_ref_counted_t *s) { ((IconJob *)s)->refs++; }
static int CEF_CALLBACK job_release(cef_base_ref_counted_t *s) {
    IconJob *j = (IconJob *)s;
    if (--j->refs) return 0;
    CFRelease(j->host);
    free(j);
    return 1;
}
static int CEF_CALLBACK job_one(cef_base_ref_counted_t *s) { return ((IconJob *)s)->refs == 1; }
static int CEF_CALLBACK job_any(cef_base_ref_counted_t *s) { return ((IconJob *)s)->refs > 0; }

/// Writes a picture as a site icon.
bool save_icon(CGImageRef in, NSString *path) {
    NSBitmapImageRep *rep = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL pixelsWide:64 pixelsHigh:64 bitsPerSample:8 samplesPerPixel:4
        hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bitmapFormat:0 bytesPerRow:256 bitsPerPixel:32];
    if (!in || !rep) return false;
    CGContextRef c = [NSGraphicsContext graphicsContextWithBitmapImageRep:rep].CGContext;
    // 16 and 32 pixel icons grow by a whole number, so they stay sharp at 16 points.
    CGContextSetInterpolationQuality(c, 64 % CGImageGetWidth(in) == 0 ? kCGInterpolationNone : kCGInterpolationHigh);
    CGContextDrawImage(c, CGRectMake(0, 0, 64, 64), in);
    NSMutableData *px = [NSMutableData dataWithBytes:rep.bitmapData length:64 * 64 * 4];
    uint8_t *p = px.mutableBytes;
    for (int i = 0; i < 64 * 64 * 4; i += 4) if (p[i + 3]) for (int k = 0; k < 3; k++) p[i + k] = MIN(255, p[i + k] * 255 / p[i + 3]);
    return [px writeToFile:path atomically:YES];
}

static void CEF_CALLBACK on_icon(cef_download_image_callback_t *s, const cef_string_t *url, int status, cef_image_t *image) {
    POOL;
    if (!image) return;
    NSString *host = (__bridge NSString *)((IconJob *)s)->host;
    int w = 0, h = 0;
    cef_binary_value_t *png = image->get_as_png(image, 2, 1, &w, &h);
    REL(image);
    if (!png) return;
    NSMutableData *data = [NSMutableData dataWithLength:png->get_size(png)];
    png->get_data(png, data.mutableBytes, data.length, 0);
    REL(png);
    [NSFileManager.defaultManager createDirectoryAtPath:g_icons withIntermediateDirectories:YES attributes:nil error:nil];
    if (save_icon([NSBitmapImageRep imageRepWithData:data].CGImage, [g_icons stringByAppendingPathComponent:host])) push(EV_ICON, 0, 0, host);
}

void icon_dir(NSString *dir) { g_icons = dir; }

/// Chromium found the icon addresses of a page.
void CEF_CALLBACK on_icons(cef_display_handler_t *s, cef_browser_t *b, cef_string_list_t list) {
    POOL;
    if (is_private(b)) { REL(b); return; } // An icon file would tell that the site was open.
    cef_frame_t *f = b->get_main_frame(b);
    NSURL *page = [NSURL URLWithString:f ? take(f->get_url(f)) : @""];
    REL(f);
    NSString *host = page.host.lowercaseString;
    if (host.length && [page.scheme hasPrefix:@"http"]) {
        if ([host hasPrefix:@"www."]) host = [host substringFromIndex:4];
        if (page.port) host = [host stringByAppendingFormat:@":%@", page.port];
        cef_string_t first = {0};
        if (p_list_value(list, 0, &first)) {
            IconJob *j = calloc(1, sizeof *j);
            j->cb = (cef_download_image_callback_t){.base = {sizeof j->cb, job_add, job_release, job_one, job_any}, .on_download_image_finished = on_icon};
            j->refs = 1;
            j->host = (void *)CFBridgingRetain(host);
            cef_browser_host_t *h = b->get_host(b);
            h->download_image(h, &first, 1, 64, 0, &j->cb);
            REL(h);
        }
        if (first.dtor) first.dtor(first.str);
    }
    REL(b);
}
