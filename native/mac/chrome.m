// Takes bookmarks and history from Chrome and browsers with the same files, and writes the tabs of Vein to a file that Chrome can read.
// Vein reads copies and changes nothing of another browser. It does not touch the passwords and the cookies: macOS keeps the key for them.
#import "vein.h"
#include <sqlite3.h>

/// The browsers that keep their files as Chrome does: name and folder in Application Support.
static NSString *const browsers[][2] = {
    {@"Chrome", @"Google/Chrome"}, {@"Arc", @"Arc/User Data"}, {@"Brave", @"BraveSoftware/Brave-Browser"},
    {@"Microsoft Edge", @"Microsoft Edge"}, {@"Vivaldi", @"Vivaldi"}, {@"Chromium", @"Chromium"},
};

static id json_at(NSString *path) {
    NSData *d = [NSData dataWithContentsOfFile:path];
    return d ? [NSJSONSerialization JSONObjectWithData:d options:0 error:nil] : nil;
}

/// The profiles of all browsers: folder, name and browser. The files of another app can have any content.
static NSArray<NSArray<NSString *> *> *profiles(void) {
    NSMutableArray *all = [NSMutableArray new];
    for (size_t i = 0; i < sizeof browsers / sizeof *browsers; i++) {
        NSString *root = [[g_library stringByAppendingPathComponent:@".."] stringByAppendingPathComponent:browsers[i][1]].stringByStandardizingPath;
        NSDictionary *state = json_at([root stringByAppendingPathComponent:@"Local State"]);
        NSDictionary *part = [state isKindOfClass:NSDictionary.class] ? state[@"profile"] : nil, *list = [part isKindOfClass:NSDictionary.class] ? part[@"info_cache"] : nil;
        if (![list isKindOfClass:NSDictionary.class]) continue;
        for (NSString *dir in [list.allKeys sortedArrayUsingSelector:@selector(localizedStandardCompare:)]) {
            NSDictionary *p = list[dir];
            NSString *name = [p isKindOfClass:NSDictionary.class] ? p[@"name"] : nil;
            if ([dir containsString:@"/"] || [dir hasPrefix:@"."]) continue;
            [all addObject:@[[root stringByAppendingPathComponent:dir], [name isKindOfClass:NSString.class] && name.length ? name : dir, browsers[i][0]]];
        }
    }
    return all;
}

/// Only pages of the web come in: no scripts and no files. Without the user name and the password.
NSString *page_url(id url) {
    if (![url isKindOfClass:NSString.class] || [url length] > 2048) return nil;
    return [url hasPrefix:@"https://"] || [url hasPrefix:@"http://"] ? without_user(url) : nil;
}

/// `folder` = "" for a bookmark that is directly in the bookmarks bar.
static void add_links(NSDictionary *node, NSString *folder, NSMutableArray *out) {
    if (![node isKindOfClass:NSDictionary.class]) return;
    NSString *name = [node[@"name"] isKindOfClass:NSString.class] ? node[@"name"] : @"", *url = page_url(node[@"url"]);
    if (url) [out addObject:@{@"folder": folder, @"title": name, @"url": url}];
    if (![node[@"children"] isKindOfClass:NSArray.class]) return;
    for (NSDictionary *x in node[@"children"]) {
        bool dir = [x isKindOfClass:NSDictionary.class] && [x[@"children"] isKindOfClass:NSArray.class] && [x[@"name"] isKindOfClass:NSString.class];
        add_links(x, !dir ? folder : folder.length ? [NSString stringWithFormat:@"%@ / %@", folder, x[@"name"]] : x[@"name"], out);
    }
}

static NSArray *links(NSString *dir) {
    NSMutableArray *out = [NSMutableArray new];
    NSDictionary *all = json_at([dir stringByAppendingPathComponent:@"Bookmarks"]), *roots = [all isKindOfClass:NSDictionary.class] ? all[@"roots"] : nil;
    if (![roots isKindOfClass:NSDictionary.class]) return out;
    add_links(roots[@"bookmark_bar"], @"", out);
    add_links(roots[@"other"], @"Other Bookmarks", out);
    add_links(roots[@"synced"], @"Mobile Bookmarks", out);
    return out;
}

/// The newest 5000 pages. The browser locks its file, so this reads a copy. The journal goes with it: the browser can be in the middle of a change.
static NSArray *visits(NSString *dir) {
    NSMutableArray *out = [NSMutableArray new];
    NSFileManager *fm = NSFileManager.defaultManager;
    NSString *tmp = [NSTemporaryDirectory() stringByAppendingPathComponent:[@"vein-import-" stringByAppendingString:NSUUID.UUID.UUIDString]];
    [fm createDirectoryAtPath:tmp withIntermediateDirectories:NO attributes:@{NSFilePosixPermissions: @0700} error:nil];
    for (NSString *f in @[@"History", @"History-journal", @"History-wal"]) [fm copyItemAtPath:[dir stringByAppendingPathComponent:f] toPath:[tmp stringByAppendingPathComponent:f] error:nil];
    sqlite3 *db = NULL;
    sqlite3_stmt *q = NULL;
    if (sqlite3_open_v2([tmp stringByAppendingPathComponent:@"History"].fileSystemRepresentation, &db, SQLITE_OPEN_READWRITE, NULL) == SQLITE_OK
        && sqlite3_prepare_v2(db, "SELECT url, title, visit_count, last_visit_time FROM urls WHERE hidden = 0 AND url LIKE 'http%' ORDER BY last_visit_time DESC LIMIT 5000", -1, &q, NULL) == SQLITE_OK) {
        while (sqlite3_step(q) == SQLITE_ROW) {
            const char *u = (const char *)sqlite3_column_text(q, 0), *t = (const char *)sqlite3_column_text(q, 1);
            NSString *url = page_url(u ? @(u) : nil);
            // Chrome counts microseconds from the year 1601.
            int64_t at = sqlite3_column_int64(q, 3) - 11644473600000000;
            if (url && at > 0 && at < INT64_MAX / 1000) [out addObject:@{@"url": url, @"title": (t ? @(t) : nil) ?: @"", @"count": @(MAX(sqlite3_column_int(q, 2), 1)), @"last": @(at * 1000)}];
        }
    }
    sqlite3_finalize(q);
    sqlite3_close(db);
    [fm removeItemAtPath:tmp error:nil];
    return out;
}

static NSButton *box(NSString *title) {
    NSButton *b = [NSButton checkboxWithTitle:title target:nil action:nil];
    b.state = NSControlStateValueOn;
    return b;
}

/// Asks what to take, then writes it to `file` and sends EV_CHROME. 1 = no other browser has a profile on this Mac.
int32_t vein_import(const uint8_t *file, size_t n) {
    POOL;
    NSString *to = utf8(file, n);
    NSArray<NSArray<NSString *> *> *all = profiles();
    if (!all.count) return 1;
    NSAlert *a = [NSAlert new];
    a.messageText = @"Import from Another Browser";
    a.informativeText = @"Bookmarks become tabs in a new space, and folders become groups. Vein reads copies and changes nothing in the other browser. Passwords and cookies stay there.";
    bool arc = false;
    for (NSArray *p in all) arc |= [p[2] isEqualToString:@"Arc"];
    NSButton *marks = box(arc ? @"Bookmarks and tabs" : @"Bookmarks"), *past = box(@"History");
    NSMutableArray<NSButton *> *who = [NSMutableArray new];
    bool several = ![all.firstObject[2] isEqualToString:all.lastObject[2]];
    for (NSArray *p in all) [who addObject:box(several ? [NSString stringWithFormat:@"%@: %@", p[2], p[1]] : all.count == 1 ? p[1] : [NSString stringWithFormat:@"Profile “%@”", p[1]])];
    NSStackView *rows = [NSStackView stackViewWithViews:all.count == 1 ? @[marks, past] : [who arrayByAddingObjectsFromArray:@[marks, past]]];
    rows.orientation = NSUserInterfaceLayoutOrientationVertical;
    rows.alignment = NSLayoutAttributeLeading;
    if (all.count > 1) [rows setCustomSpacing:16 afterView:who.lastObject];
    rows.frame = NSMakeRect(0, 0, MAX(214, rows.fittingSize.width), rows.fittingSize.height); // as wide as the text above it
    a.accessoryView = rows;
    [a addButtonWithTitle:@"Import"];
    [a addButtonWithTitle:@"Cancel"];
    [a beginSheetModalForWindow:g_host.window completionHandler:^(NSModalResponse r) {
        if (r != NSAlertFirstButtonReturn) return;
        NSMutableArray *out = [NSMutableArray new];
        NSMutableDictionary<NSString *, NSDictionary *> *arcs = [NSMutableDictionary new]; // the selected profiles of Arc, by folder
        NSString *arc_root = nil;
        NSMutableSet<NSString *> *known = [NSMutableSet new]; // all profiles of Arc in Local State
        for (NSUInteger i = 0; i < all.count; i++) {
            NSString *dir = all[i][0], *profile = all[i][1], *browser = all[i][2];
            if ([browser isEqualToString:@"Arc"]) [known addObject:dir.lastPathComponent];
            if (!who[i].state) continue;
            bool first = !i || ![all[i - 1][2] isEqualToString:browser];
            // Chrome keeps the names of its profiles. Another browser says where they come from.
            NSString *name = [browser isEqualToString:@"Chrome"] ? profile : first ? browser : [NSString stringWithFormat:@"%@ %@", browser, profile];
            [out addObject:@{@"name": name, @"first": @(first), @"links": marks.state ? links(dir) : @[], @"visits": past.state ? visits(dir) : @[]}];
            if (marks.state && [browser isEqualToString:@"Arc"]) {
                arcs[dir.lastPathComponent] = @{@"name": name, @"first": @(first)};
                arc_root = dir.stringByDeletingLastPathComponent.stringByDeletingLastPathComponent;
            }
        }
        for (NSDictionary *s in arc_root ? arc_spaces(arc_root) : @[]) {
            // A space can have a profile that Local State does not have. It comes in too.
            NSDictionary *p = arcs[s[@"dir"]] ?: ([known containsObject:s[@"dir"]] ? nil : @{@"name": [@"Arc " stringByAppendingString:s[@"dir"]], @"first": @NO});
            if (p) [out addObject:@{@"name": p[@"name"], @"first": p[@"first"], @"space": s[@"space"], @"links": s[@"links"], @"visits": @[]}];
        }
        [[NSJSONSerialization dataWithJSONObject:out options:0 error:nil] writeToFile:to options:NSDataWritingAtomic error:nil];
        push(EV_CHROME, 0, 0, nil);
    }];
    return 0;
}

/// Asks where to save a page of links. Chrome, and each other browser, reads such a file.
void vein_export(const uint8_t *p, size_t n) {
    POOL;
    NSString *text = utf8(p, n);
    NSSavePanel *s = [NSSavePanel savePanel];
    s.nameFieldStringValue = @"Vein Tabs.html";
    s.message = @"Then open chrome://settings/importData in Chrome, choose “Bookmarks HTML File”, and select this file.";
    [s beginSheetModalForWindow:g_host.window completionHandler:^(NSModalResponse r) {
        NSError *bad = nil;
        if (r == NSModalResponseOK && ![text writeToURL:s.URL atomically:YES encoding:NSUTF8StringEncoding error:&bad]) [[NSAlert alertWithError:bad] beginSheetModalForWindow:g_host.window completionHandler:nil];
    }];
}
