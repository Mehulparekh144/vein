// Downloads: they go to the Downloads folder with a free name and without a dialog.
#import "vein.h"

@interface Download : NSObject
@property NSString *path, *last;
@property int page;  // the CEF identifier of its page
@property bool over; // done, cancelled or failed
@property cef_download_item_callback_t *control;
@end
@implementation Download
@end

static NSMutableDictionary<NSNumber *, Download *> *g_downloads;

bool downloads_run(int page) {
    for (Download *d in g_downloads.allValues) if (!d.over && (!page || d.page == page)) return true;
    return false;
}

static NSUInteger bytes(NSString *s) { return [s lengthOfBytesUsingEncoding:NSUTF8StringEncoding]; }

static NSString *free_path(NSString *name) {
    const char *home = getenv("VEIN_HOME");
    NSString *dir = home ? [@(home) stringByAppendingPathComponent:@"Downloads"]
                         : NSSearchPathForDirectoriesInDomains(NSDownloadsDirectory, NSUserDomainMask, YES).firstObject;
    NSFileManager *files = NSFileManager.defaultManager;
    [files createDirectoryAtPath:dir withIntermediateDirectories:YES attributes:nil error:nil];
    // The site chooses the name. It must stay in the folder.
    name = [name.lastPathComponent stringByReplacingOccurrencesOfString:@"/" withString:@""];
    if (!name.length || [name isEqualToString:@".."] || [name isEqualToString:@"."]) name = @"download";
    NSString *end = name.pathExtension.length && bytes(name.pathExtension) < 20 ? [@"." stringByAppendingString:name.pathExtension] : @"";
    NSString *base = [name substringToIndex:name.length - end.length];
    // The disk takes 255 bytes, and Chromium adds ".crdownload" while the file is not complete.
    while (bytes(base) > 200) base = [base substringToIndex:[base rangeOfComposedCharacterSequenceAtIndex:base.length - 1].location];
    NSMutableSet *taken = [NSMutableSet new];
    for (Download *d in g_downloads.allValues) if (!d.over) [taken addObject:d.path];
    NSString *path = [dir stringByAppendingPathComponent:[base stringByAppendingString:end]];
    for (int n = 2; [files fileExistsAtPath:path] || [taken containsObject:path]; n++)
        path = [dir stringByAppendingPathComponent:[NSString stringWithFormat:@"%@ %d%@", base, n, end]];
    return path;
}

static int CEF_CALLBACK can_download(cef_download_handler_t *s, cef_browser_t *b, const cef_string_t *u, const cef_string_t *m) { REL(b); return 1; }

static int CEF_CALLBACK on_download(cef_download_handler_t *s, cef_browser_t *b, cef_download_item_t *i, const cef_string_t *name, cef_before_download_callback_t *cb) {
    if (!g_downloads) g_downloads = [NSMutableDictionary new];
    Download *d = [Download new];
    d.page = b->get_identifier(b);
    d.path = free_path(str(name));
    g_downloads[@(i->get_id(i))] = d;
    NSData *w = utf16(d.path);
    cef_string_t path = cstr(w);
    cb->cont(cb, &path, 0);
    // A link that opened a new tab only for this file leaves that tab empty.
    int page = d.page;
    if (!b->has_document(b)) dispatch_async(dispatch_get_main_queue(), ^{ page_unused(page); });
    REL(cb); REL(i); REL(b);
    return 1;
}

static void CEF_CALLBACK on_updated(cef_download_handler_t *s, cef_browser_t *b, cef_download_item_t *i, cef_download_item_callback_t *cb) {
    NSNumber *ident = @(i->get_id(i));
    Download *d = g_downloads[ident];
    if (d) {
        REL(d.control);
        d.control = cb;
        int state = i->is_complete(i) ? 2 : i->is_canceled(i) ? 3 : i->is_interrupted(i) ? 4 : i->is_paused(i) ? 1 : 0;
        NSString *text = [NSString stringWithFormat:@"%lld\t%lld\t%@%s", i->get_received_bytes(i), MAX(i->get_total_bytes(i), 0), d.path, is_private(b) ? "\t1" : ""];
        NSString *now = [NSString stringWithFormat:@"%d%@", state, text];
        if (![now isEqualToString:d.last]) push(EV_DOWNLOAD, ident.unsignedLongLongValue, state, text);
        d.last = now;
        if (state >= 2 && !d.over) {
            d.over = true;
            // The notice has a button, so the user needs the pointer.
            if (state == 2) pointer_escape();
            int page = d.page;
            dispatch_async(dispatch_get_main_queue(), ^{ page_done(page); });
        }
    } else REL(cb);
    REL(i); REL(b);
}

static cef_download_handler_t g_down = {.base = BASE(cef_download_handler_t), .can_download = can_download, .on_before_download = on_download, .on_download_updated = on_updated};
cef_download_handler_t *CEF_CALLBACK get_down(cef_client_t *s) { return &g_down; }

/// 0 = pause, 1 = resume, 2 = cancel, 3 = open the file, 4 = show it in Finder.
void vein_download(uint64_t ident, uint32_t what) {
    POOL;
    Download *d = g_downloads[@(ident)];
    if (!d) return;
    if (what < 3) {
        cef_download_item_callback_t *c = d.control;
        if (!c || d.over) return;
        if (what == 0) c->pause(c); else if (what == 1) c->resume(c); else c->cancel(c);
        return;
    }
    NSURL *file = [NSURL fileURLWithPath:d.path];
    if (!d.over || ![file checkResourceIsReachableAndReturnError:nil]) return;
    if (what == 3) [NSWorkspace.sharedWorkspace openURL:file];
    else [NSWorkspace.sharedWorkspace activateFileViewerSelectingURLs:@[file]];
}
