// Makes a web app from the page of a tab: reads what the site says about itself, asks the user, and writes the bundle that `webapp.m` opens.
#import "vein.h"
#import <ImageIO/ImageIO.h>

static cef_browser_t *g_from; // the page that becomes an app. One at a time.
static cef_registration_t *g_seen;
static NSDictionary *g_manifest;
static NSString *g_name;
static NSURL *g_start, *g_scope;

static id text(id s) { return [s isKindOfClass:NSString.class] && [s length] ? s : nil; }
static bool same_site(NSURL *a, NSURL *b) { return a.host && [a.scheme isEqual:b.scheme] && [a.host isEqual:b.host] && (a.port == b.port || [a.port isEqual:b.port]); }

static void done(void) {
    REL(g_seen); REL(g_from);
    g_seen = NULL; g_from = NULL; g_manifest = nil;
}

static NSString *apps_dir(void) { return [testing() ? @(getenv("VEIN_HOME") ?: "/nowhere") : NSHomeDirectory() stringByAppendingPathComponent:@"Applications/Vein Apps"]; }

/// The site chooses the name, and it becomes a file name.
static NSString *plain(NSString *name) {
    NSMutableCharacterSet *no = [NSMutableCharacterSet characterSetWithCharactersInString:@"/:\\"];
    [no formUnionWithCharacterSet:NSCharacterSet.controlCharacterSet];
    [no formUnionWithCharacterSet:NSCharacterSet.newlineCharacterSet];
    name = [[name componentsSeparatedByCharactersInSet:no] componentsJoinedByString:@" "];
    if (name.length > 60) name = [name substringWithRange:[name rangeOfComposedCharacterSequencesForRange:NSMakeRange(0, 60)]];
    return [name stringByTrimmingCharactersInSet:[NSCharacterSet characterSetWithCharactersInString:@" ."]];
}

/// The icon on the plate of macOS. A picture without clear corners fills the plate, and the others get a white one. Without a picture it is the first letter.
static void draw(CGContextRef c, CGFloat size, CGImageRef art, NSString *name) {
    CGRect plate = CGRectInset(CGRectMake(0, 0, size, size), size * 0.098, size * 0.098);
    uint8_t px[8 * 8 * 4] = {0};
    CGColorSpaceRef rgb = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    CGContextRef small = CGBitmapContextCreate(px, 8, 8, 8, 32, rgb, (CGBitmapInfo)kCGImageAlphaPremultipliedLast);
    if (art) CGContextDrawImage(small, CGRectMake(0, 0, 8, 8), art);
    CGContextRelease(small);
    CGColorSpaceRelease(rgb);
    bool fills = px[3] > 250 && px[31] > 250 && px[227] > 250 && px[255] > 250;
    CGPathRef round = CGPathCreateWithRoundedRect(plate, plate.size.width * 0.225, plate.size.width * 0.225, NULL);
    CGContextAddPath(c, round);
    CGPathRelease(round);
    CGContextClip(c);
    CGContextSetRGBFillColor(c, 1, 1, 1, 1);
    CGContextFillRect(c, plate);
    CGContextSetInterpolationQuality(c, kCGInterpolationHigh);
    if (art) { CGContextDrawImage(c, fills ? plate : CGRectInset(plate, plate.size.width * 0.14, plate.size.width * 0.14), art); return; }
    NSGraphicsContext.currentContext = [NSGraphicsContext graphicsContextWithCGContext:c flipped:NO];
    NSString *letter = [name substringWithRange:[name rangeOfComposedCharacterSequenceAtIndex:0]].uppercaseString;
    NSDictionary *look = @{NSFontAttributeName: [NSFont systemFontOfSize:size * 0.5 weight:NSFontWeightSemibold], NSForegroundColorAttributeName: NSColor.darkGrayColor};
    NSSize s = [letter sizeWithAttributes:look];
    [letter drawAtPoint:NSMakePoint((size - s.width) / 2, (size - s.height) / 2) withAttributes:look];
    NSGraphicsContext.currentContext = nil;
}

static NSData *icns(CGImageRef art, NSString *name) {
    NSMutableData *out = [NSMutableData new];
    int sizes[] = {1024, 512, 256, 64, 32};
    NSDictionary *sharp = @{(id)kCGImagePropertyDPIWidth: @144, (id)kCGImagePropertyDPIHeight: @144}; // Without it, macOS leaves the largest picture out.
    CGImageDestinationRef to = CGImageDestinationCreateWithData((__bridge CFMutableDataRef)out, CFSTR("com.apple.icns"), 5, NULL);
    CGColorSpaceRef rgb = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
    for (int i = 0; i < 5; i++) {
        CGContextRef c = CGBitmapContextCreate(NULL, sizes[i], sizes[i], 8, 0, rgb, (CGBitmapInfo)kCGImageAlphaPremultipliedLast);
        draw(c, sizes[i], art, name);
        CGImageRef img = CGBitmapContextCreateImage(c);
        CGImageDestinationAddImage(to, img, (__bridge CFDictionaryRef)sharp);
        CGImageRelease(img);
        CGContextRelease(c);
    }
    CGColorSpaceRelease(rgb);
    CGImageDestinationFinalize(to);
    CFRelease(to);
    return out;
}

/// Writes the bundle and gives its path. The same address in the same profile gets its old place, and another app with the same name keeps its own.
static NSString *write_app(NSData *icon, uint64_t home, NSError **bad) {
    NSFileManager *fm = NSFileManager.defaultManager;
    NSString *dir = apps_dir(), *name = g_name, *path;
    NSDictionary *app = @{@"url": g_start.absoluteString, @"scope": g_scope.absoluteString, @"profile": @(home)};
    for (int i = 1; ; i++, name = [NSString stringWithFormat:@"%@ %d", g_name, i]) {
        path = [dir stringByAppendingPathComponent:[name stringByAppendingString:@".app"]];
        NSDictionary *was = [NSDictionary dictionaryWithContentsOfFile:[path stringByAppendingPathComponent:@"Contents/Info.plist"]][@"VeinApp"];
        if (![fm fileExistsAtPath:path] || ([was[@"url"] isEqual:app[@"url"]] && [was[@"profile"] isEqual:app[@"profile"]])) break;
    }
    NSString *new = [dir stringByAppendingPathComponent:[NSString stringWithFormat:@".%@", NSUUID.UUID.UUIDString]], *c = [new stringByAppendingPathComponent:@"Contents"];
    NSDictionary *plist = @{@"CFBundleName": name, @"CFBundleDisplayName": name, @"CFBundleIdentifier": [@"dev.vein.app." stringByAppendingString:NSUUID.UUID.UUIDString], @"CFBundleExecutable": @"open",
        @"CFBundleIconFile": @"app", @"CFBundlePackageType": @"APPL", @"CFBundleShortVersionString": @"1.0", @"LSUIElement": @YES, @"LSRequiresNativeExecution": @YES, @"VeinApp": app};
    NSString *vein = [NSBundle.mainBundle.bundlePath stringByReplacingOccurrencesOfString:@"'" withString:@"'\\''"];
    NSString *run = [NSString stringWithFormat:@"#!/bin/sh\n# Opens this web app in Vein. It is only a start file: the page and its data are in Vein.\napp=$(cd \"$(dirname \"$0\")/../..\" && pwd)\n"
        "/usr/bin/open -a '%@' \"$app\" 2>/dev/null || /usr/bin/open -b dev.vein.browser \"$app\"\n", vein], *start = [c stringByAppendingPathComponent:@"MacOS/open"];
    bool ok = [fm createDirectoryAtPath:[c stringByAppendingPathComponent:@"MacOS"] withIntermediateDirectories:YES attributes:nil error:bad]
        && [fm createDirectoryAtPath:[c stringByAppendingPathComponent:@"Resources"] withIntermediateDirectories:YES attributes:nil error:bad]
        && [plist writeToURL:[NSURL fileURLWithPath:[c stringByAppendingPathComponent:@"Info.plist"]] error:bad]
        && [icon writeToFile:[c stringByAppendingPathComponent:@"Resources/app.icns"] options:0 error:bad]
        && [run writeToFile:start atomically:NO encoding:NSUTF8StringEncoding error:bad]
        && [fm setAttributes:@{NSFilePosixPermissions: @0755} ofItemAtPath:start error:bad]
        && (![fm fileExistsAtPath:path] || [fm removeItemAtPath:path error:bad]) && [fm moveItemAtPath:new toPath:path error:bad];
    if (!ok) [fm removeItemAtPath:new error:nil];
    return ok ? path : nil;
}

static void propose(NSData *png) {
    cef_browser_t *b = g_from;
    CGImageRef art = png ? [NSBitmapImageRep imageRepWithData:png].CGImage : NULL;
    NSData *icon = icns(art, g_name);
    NSAlert *a = [NSAlert new];
    a.icon = [[NSImage alloc] initWithData:icon];
    a.messageText = [NSString stringWithFormat:@"Install “%@” as an app?", g_name];
    a.informativeText = [NSString stringWithFormat:@"%@ gets its own icon and its own window. It keeps the sign-ins of this tab.\n\nThe app goes to the folder “Vein Apps” in the Applications folder of your home folder. To remove it, move it to the Trash.", g_start.host];
    [a addButtonWithTitle:@"Install"];
    [a addButtonWithTitle:@"Cancel"];
    sheet_show(b, a, ^(bool yes) {
        NSError *bad;
        NSString *path = yes ? write_app(icon, home_of(b), &bad) : nil;
        if (path) webapp_open([NSURL fileURLWithPath:path isDirectory:YES]);
        else if (yes) [[NSAlert alertWithError:bad] beginSheetModalForWindow:g_host.window completionHandler:nil];
        done();
    });
}

static void CEF_CALLBACK on_art(cef_download_image_callback_t *s, const cef_string_t *url, int status, cef_image_t *img) {
    POOL;
    int w, h;
    cef_binary_value_t *png = img ? img->get_as_png(img, 1, 1, &w, &h) : NULL;
    if (g_from) propose(png ? [NSData dataWithBytes:png->get_raw_data(png) length:png->get_size(png)] : nil);
    REL(png); REL(img);
}
static cef_download_image_callback_t g_art = {.base = BASE(cef_download_image_callback_t), .on_download_image_finished = on_art};

/// The largest icon up to 1024 points that is a normal picture. A maskable one has a wide border, so it comes last.
static NSString *best_icon(NSArray *icons, NSURL *base) {
    NSString *best;
    int most = -1;
    for (NSDictionary *i in [icons isKindOfClass:NSArray.class] ? icons : @[]) {
        if (![i isKindOfClass:NSDictionary.class] || !text(i[@"src"]) || [text(i[@"purpose"]) isEqual:@"monochrome"]) continue;
        int size = [text(i[@"sizes"]) isEqual:@"any"] ? 512 : MIN(1024, [text(i[@"sizes"]) ?: @"1" intValue]);
        if (text(i[@"purpose"]) && ![i[@"purpose"] containsString:@"any"]) size = 0;
        if (size > most) { most = size; best = [NSURL URLWithString:i[@"src"] relativeToURL:base].absoluteString; }
    }
    return best;
}

static void ask_page(int ident, NSString *method, NSDictionary *params) {
    cef_browser_host_t *h = g_from->get_host(g_from);
    NSData *d = [NSJSONSerialization dataWithJSONObject:@{@"id": @(ident), @"method": method, @"params": params} options:0 error:nil];
    h->send_dev_tools_message(h, d.bytes, d.length);
    REL(h);
}

/// 70 = the manifest of the site, 71 = the title and the icon of the page. The site wrote all of it, so nothing here can leave the site.
static void CEF_CALLBACK on_facts(cef_dev_tools_message_observer_t *s, cef_browser_t *b, int ident, int ok, const void *p, size_t n) {
    POOL;
    NSDictionary *r = [NSJSONSerialization JSONObjectWithData:[NSData dataWithBytes:p length:n] options:0 error:nil];
    REL(b);
    if (!g_from || (ident != 70 && ident != 71)) return;
    if (ident == 70) {
        g_manifest = ok ? r : nil;
        ask_page(71, @"Runtime.evaluate", @{@"returnByValue": @YES, @"expression": @"[document.querySelector('meta[name=application-name],meta[name=apple-mobile-web-app-title]')?.content ?? '', document.title, document.querySelector('link[rel~=apple-touch-icon]')?.href ?? '']"});
        return;
    }
    cef_frame_t *f = g_from->get_main_frame(g_from);
    NSURL *page = f ? [NSURL URLWithString:without_user(take(f->get_url(f)))] : nil;
    REL(f);
    if (!page.host) { done(); return; }
    NSArray *own = r[@"result"][@"value"];
    if (![own isKindOfClass:NSArray.class] || own.count != 3) own = @[@"", @"", @""];
    NSURL *base = [NSURL URLWithString:text(g_manifest[@"url"]) ?: @""];
    NSDictionary *m = [NSJSONSerialization JSONObjectWithData:[text(g_manifest[@"data"]) ?: @"" dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil];
    if (![m isKindOfClass:NSDictionary.class]) m = nil;
    g_start = text(m[@"start_url"]) ? [NSURL URLWithString:without_user([NSURL URLWithString:m[@"start_url"] relativeToURL:base].absoluteString ?: @"")] : nil;
    if (!same_site(g_start, page)) g_start = page;
    g_scope = [NSURL URLWithString:text(m[@"scope"]) ?: (m ? @"." : @"/") relativeToURL:text(m[@"scope"]) ? base : g_start].absoluteURL;
    // Without a path, `https://a.b` would also be the start of `https://a.b.evil.example`.
    if (!g_scope.path.length || !same_site(g_scope, g_start) || ![g_start.absoluteString hasPrefix:g_scope.absoluteString]) g_scope = [NSURL URLWithString:@"/" relativeToURL:g_start].absoluteURL;
    g_name = @"";
    for (id x in @[m[@"name"] ?: @"", m[@"short_name"] ?: @"", own[0], own[1], page.host]) if (!g_name.length) g_name = plain(text(x) ?: @"");
    NSString *icon = best_icon(m[@"icons"], base) ?: text(own[2]);
    if (![icon hasPrefix:@"http"] && ![icon hasPrefix:@"data:"]) { propose(nil); return; }
    cef_browser_host_t *h = g_from->get_host(g_from);
    NSData *d = utf16(icon);
    cef_string_t at = cstr(d);
    h->download_image(h, &at, 0, 1024, 0, &g_art);
    REL(h);
}
static cef_dev_tools_message_observer_t g_observer = {.base = BASE(cef_dev_tools_message_observer_t), .on_dev_tools_method_result = on_facts};

/// The page went away before the question.
void install_forget(int ident) { if (g_from && g_from->get_identifier(g_from) == ident) done(); }

/// Asks to install the page of a tab as an app.
void vein_install(uint64_t tab) {
    POOL;
    cef_browser_host_t *h = host_of(tab);
    if (!h || g_from) { REL(h); return; }
    g_from = h->get_browser(h);
    g_seen = h->add_dev_tools_message_observer(h, &g_observer);
    REL(h);
    ask_page(70, @"Page.getAppManifest", @{});
}
