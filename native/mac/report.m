// Reports of problems: the log of a crash, the words of the user and a picture. Nothing leaves this Mac before a click on Send. The server is in reports/, see docs/REPORTS.md.
#import "vein.h"
#include <dlfcn.h>
#include <fnmatch.h>
#include <sys/sysctl.h>
#include "include/cef_version.h"

/// True = the crash is from this copy of Vein. macOS writes "*" and "USER" for the parts of a path that are private.
static bool is_mine(NSString *path) {
    NSRange app = [path rangeOfString:@".app/"];
    if (!app.length) return false;
    path = [[path substringToIndex:app.location + 4] stringByReplacingOccurrencesOfString:@"/Users/USER" withString:NSHomeDirectory()];
    return fnmatch(path.fileSystemRepresentation, NSBundle.mainBundle.bundlePath.fileSystemRepresentation, 0) == 0;
}

/// The newest crash after `since`. macOS writes one file for each: a line about the file, then the crash as JSON. `pages` = the process of a page counts too.
static NSDictionary *crash_after(NSDate *since, bool pages) {
    NSString *library = g_root.stringByDeletingLastPathComponent.stringByDeletingLastPathComponent.stringByDeletingLastPathComponent;
    NSURL *dir = [NSURL fileURLWithPath:[library stringByAppendingPathComponent:@"Logs/DiagnosticReports"]];
    NSDictionary *found;
    for (NSURL *f in [NSFileManager.defaultManager contentsOfDirectoryAtURL:dir includingPropertiesForKeys:@[NSURLCreationDateKey] options:0 error:nil]) {
        // macOS changes the file again days later, so only the date of its creation counts.
        NSDate *at;
        [f getResourceValue:&at forKey:NSURLCreationDateKey error:nil];
        if (![f.lastPathComponent hasPrefix:pages ? @"Vein" : @"Vein-"] || ![f.pathExtension isEqual:@"ips"] || !at || [at compare:since] != NSOrderedDescending) continue;
        NSString *text = [NSString stringWithContentsOfURL:f encoding:NSUTF8StringEncoding error:nil];
        NSRange line = text ? [text rangeOfString:@"\n"] : NSMakeRange(0, 0);
        if (!line.length) continue;
        NSDictionary *d = [NSJSONSerialization JSONObjectWithData:[[text substringFromIndex:line.location] dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil];
        if (![d isKindOfClass:NSDictionary.class] || ![d[@"procPath"] isKindOfClass:NSString.class] || !is_mine(d[@"procPath"])) continue;
        found = d;
        since = at;
    }
    return found;
}

/// The part of the crash that helps to find its cause. The file of macOS also has numbers that name this Mac: they stay here.
static NSString *log_of(NSDictionary *d) {
    NSMutableArray<NSString *> *out = [NSMutableArray new];
    // A future macOS can write another form. That must not end Vein at each start.
    @try {
        NSDictionary *e = d[@"exception"], *t = d[@"termination"];
        [out addObject:[NSString stringWithFormat:@"%@ %@, %@", d[@"procName"], d[@"bundleInfo"][@"CFBundleShortVersionString"], [d[@"captureTime"] substringToIndex:16]]];
        [out addObject:[NSString stringWithFormat:@"%@ %@, %@ %@ %@", e[@"type"], e[@"signal"], t[@"namespace"], t[@"code"], e[@"subtype"] ?: @""]];
        for (NSString *s in t[@"details"]) [out addObject:cut(s, 400)];
        for (NSArray *lines in [d[@"asi"] allValues]) for (NSString *s in lines) [out addObject:cut(s, 400)];
        NSArray *frames = d[@"lastExceptionBacktrace"] ?: d[@"threads"][[d[@"faultingThread"] unsignedIntValue]][@"frames"];
        for (NSUInteger i = 0; i < MIN(frames.count, 14); i++) {
            NSDictionary *f = frames[i], *image = d[@"usedImages"][[f[@"imageIndex"] unsignedIntValue]];
            [out addObject:cut([NSString stringWithFormat:@"%lu %@ 0x%llx %@", i, image[@"name"], [f[@"imageOffset"] unsignedLongLongValue], f[@"symbol"] ?: @""], 120)];
        }
    } @catch (NSException *no) { [out addObject:@"Vein cannot read the rest of the crash file."]; }
    NSString *text = cut([out componentsJoinedByString:@"\n"], 3000);
    // The name of the user and the addresses of pages do not belong in a report.
    text = [text stringByReplacingOccurrencesOfString:@"[A-Za-z][A-Za-z0-9+.-]*://\\S+" withString:@"(address)" options:NSRegularExpressionSearch range:NSMakeRange(0, text.length)];
    return [text stringByReplacingOccurrencesOfString:@"/Users/[^/\\s]+" withString:@"~" options:NSRegularExpressionSearch range:NSMakeRange(0, text.length)];
}

/// A picture of these windows of Vein: a PNG with each pixel, or a small JPEG for a report. macOS asks for no permission for the app's own windows.
/// shortcut: macOS 15 took this function out of its headers. ScreenCaptureKit is the next one, but it needs a permission of the user. Change it when the picture is empty.
NSData *picture_of(NSArray<NSWindow *> *windows, bool small) {
    CGImageRef (*grab)(CGRect, CFArrayRef, uint32_t) = dlsym(RTLD_DEFAULT, "CGWindowListCreateImageFromArray");
    const void *ids[8];
    CFIndex n = 0;
    for (NSWindow *w in windows) if (n < 8) ids[n++] = (void *)w.windowNumber;
    CFArrayRef list = CFArrayCreate(NULL, ids, n, NULL);
    // 1 = without the shadow, 16 = one pixel for each point.
    CGImageRef img = grab ? grab(CGRectNull, list, small ? 17u : 1u) : NULL;
    CFRelease(list);
    if (!img) return nil;
    NSBitmapImageRep *all = [[NSBitmapImageRep alloc] initWithCGImage:img];
    CGImageRelease(img);
    if (!small) return [all representationUsingType:NSBitmapImageFileTypePNG properties:@{}];
    NSData *jpeg = [all representationUsingType:NSBitmapImageFileTypeJPEG properties:@{NSImageCompressionFactor: @0.6}];
    // The server takes 1.5 MB, and base64 makes a picture one third longer.
    return jpeg.length < 1000000 ? jpeg : [all representationUsingType:NSBitmapImageFileTypeJPEG properties:@{NSImageCompressionFactor: @0.2}];
}

static void send_report(NSDictionary *report, void (^done)(bool ok)) {
    const char *to = testing() ? getenv("VEIN_TEST_REPORT") ?: "" : "https://vein-reports.mehulparekh144.workers.dev";
    NSMutableURLRequest *q = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:@(to)]];
    q.HTTPMethod = @"POST";
    q.HTTPBody = [NSJSONSerialization dataWithJSONObject:report options:0 error:nil];
    q.timeoutInterval = 20;
    NSURLSession *web = [NSURLSession sessionWithConfiguration:NSURLSessionConfiguration.ephemeralSessionConfiguration];
    [[web dataTaskWithRequest:q completionHandler:^(NSData *d, NSURLResponse *r, NSError *no) {
        bool ok = !no && ((NSHTTPURLResponse *)r).statusCode == 201;
        dispatch_async(dispatch_get_main_queue(), ^{ done(ok); });
    }] resume];
    [web finishTasksAndInvalidate];
}

/// Shows all text of the report, and sends it after a click on Send. When that does not work, it shows the same again, with the words of the user.
static void show_report(NSString *title, NSString *log, NSString *did, bool with_picture) {
    NSAlert *a = [NSAlert new];
    a.messageText = title;
    a.informativeText = @"Send puts this on GitHub, where everybody can read it. You need no account.";
    [a addButtonWithTitle:@"Send"];
    [a addButtonWithTitle:@"Cancel"];
    NSTextField *words = [NSTextField wrappingLabelWithString:did];
    words.editable = words.selectable = words.bezeled = words.drawsBackground = YES;
    words.placeholderString = @"What did you do before the problem?";
    words.frame = NSMakeRect(0, 168, 420, 54);
    NSScrollView *box = [NSTextView scrollableTextView];
    NSTextView *text = box.documentView;
    text.string = log;
    text.editable = NO;
    text.font = [NSFont monospacedSystemFontOfSize:11 weight:NSFontWeightRegular];
    text.textContainerInset = NSMakeSize(4, 6);
    text.accessibilityLabel = @"Log";
    box.frame = NSMakeRect(0, 30, 420, 128);
    box.borderType = NSBezelBorder;
    NSButton *picture = [NSButton checkboxWithTitle:@"Add a picture of this window" target:nil action:nil];
    picture.frame = NSMakeRect(0, 0, 420, 20);
    picture.state = with_picture;
    a.accessoryView = [[NSView alloc] initWithFrame:NSMakeRect(0, 0, 420, 222)];
    a.accessoryView.subviews = @[words, box, picture];
    a.window.initialFirstResponder = words;
    [a beginSheetModalForWindow:g_host.window completionHandler:^(NSModalResponse r) {
        if (r != NSAlertFirstButtonReturn) return;
        NSString *said = cut(words.stringValue, 4000);
        bool with = picture.state;
        // The window is dark below the question, and it needs a moment to get light again.
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (with ? 600 : 0) * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{
            NSString *jpeg = with ? [picture_of(@[g_host.window], true) base64EncodedStringWithOptions:0] : nil;
            send_report(@{@"did": said, @"log": log, @"picture": jpeg ?: @""}, ^(bool ok) {
                if (ok) push(EV_REPORT, 0, 0, nil);
                else show_report(@"The report was not sent", log, said, with);
            });
        });
    }];
}

static void report(NSDictionary *crash, NSString *title) {
    NSOperatingSystemVersion os = NSProcessInfo.processInfo.operatingSystemVersion;
    char model[64] = "";
    size_t n = sizeof model - 1;
    sysctlbyname("hw.model", model, &n, NULL, 0);
    show_report(title, [NSString stringWithFormat:@"Vein %@, macOS %ld.%ld.%ld, Chromium %d.%d.%d.%d, %s\n\n%@", NSBundle.mainBundle.infoDictionary[@"CFBundleShortVersionString"], os.majorVersion, os.minorVersion, os.patchVersion,
        CHROME_VERSION_MAJOR, CHROME_VERSION_MINOR, CHROME_VERSION_BUILD, CHROME_VERSION_PATCH, model, crash ? log_of(crash) : @"No crash in the last 24 hours."], @"", false);
}

void vein_report(void) { POOL; report(crash_after([NSDate dateWithTimeIntervalSinceNow:-24 * 3600], true), @"Report a problem"); }

/// Asks one time about a crash that is newer than the last start. The date of an empty file tells when that was.
void report_crash(void) {
    // macOS needs some seconds for its file, and the window comes first.
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC), dispatch_get_main_queue(), ^{
        NSString *mark = [g_root.stringByDeletingLastPathComponent stringByAppendingPathComponent:@"last-start"];
        NSDate *last = [NSFileManager.defaultManager attributesOfItemAtPath:mark error:nil].fileModificationDate;
        NSDictionary *crash = last ? crash_after(last, false) : nil;
        [NSData.data writeToFile:mark atomically:YES];
        if (crash) report(crash, @"Vein stopped last time");
    });
}
