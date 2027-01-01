// Takes the spaces, folders, pinned tabs and favorites of Arc. Arc keeps them in `StorableSidebar.json`, see docs/RESEARCH.md.
// The file is from another app and can have any content, so each type has a check. Vein only reads it.
#import "vein.h"

static NSDictionary *dict(id x) { return [x isKindOfClass:NSDictionary.class] ? x : nil; }
static NSArray *list(id x) { return [x isKindOfClass:NSArray.class] ? x : nil; }
static NSString *text(id x) { return [x isKindOfClass:NSString.class] && [x length] ? x : nil; }

/// The folder of a profile. nil = an unknown form.
static NSString *profile_dir(id profile) {
    if (dict(profile)[@"default"]) return @"Default";
    return text(dict(dict(dict(profile)[@"custom"])[@"_0"])[@"directoryBasename"]);
}

/// Adds the tabs at and below the item `uid`. `seen` stops loops, and `depth` stops a very deep tree.
static void walk(id uid, NSDictionary *items, NSString *folder, int depth, NSMutableSet *seen, NSMutableArray *out) {
    if (!text(uid) || depth > 32 || [seen containsObject:uid]) return;
    [seen addObject:uid];
    NSDictionary *item = items[uid], *data = dict(item[@"data"]), *tab = dict(data[@"tab"]);
    NSString *title = text(item[@"title"]), *url = page_url(tab[@"savedURL"]);
    if (url) [out addObject:@{@"folder": folder, @"title": title ?: text(tab[@"savedTitle"]) ?: @"", @"url": url}];
    if (data[@"list"] && title) folder = folder.length ? [NSString stringWithFormat:@"%@ / %@", folder, title] : title;
    for (id child in list(item[@"childrenIds"])) walk(child, items, folder, depth + 1, seen, out);
}

/// The item of the section "pinned" or "unpinned". A key is the name, or an object with the name as its key.
static id section(NSDictionary *space, NSString *name) {
    NSArray *ids = list(space[@"containerIDs"]) ?: list(space[@"newContainerIDs"]);
    for (NSUInteger i = 0; i + 1 < ids.count; i += 2)
        if ([name isEqual:ids[i]] || dict(ids[i])[name]) return ids[i + 1];
    return nil;
}

NSArray<NSDictionary *> *arc_spaces(NSString *root) {
    NSMutableArray *out = [NSMutableArray new];
    NSData *d = [NSData dataWithContentsOfFile:[root stringByAppendingPathComponent:@"StorableSidebar.json"]];
    NSArray *containers = d ? list(dict(dict([NSJSONSerialization JSONObjectWithData:d options:0 error:nil])[@"sidebar"])[@"containers"]) : nil;
    // The sidebar comes after `{"global":{}}`. A window of Little Arc also has spaces, and it can be first.
    NSDictionary *bar = nil;
    for (NSUInteger i = 0; !bar && i + 1 < containers.count; i++)
        if (dict(containers[i])[@"global"]) bar = dict(containers[i + 1]);
    // Arc writes a dictionary as one list: key, value, key, value.
    NSMutableDictionary *items = [NSMutableDictionary new];
    NSArray *flat = list(bar[@"items"]);
    for (NSUInteger i = 0; i + 1 < flat.count; i += 2)
        if (text(flat[i]) && dict(flat[i + 1])) items[flat[i]] = flat[i + 1];
    NSMutableSet *seen = [NSMutableSet new];
    // Favorites belong to a profile and not to a space.
    NSArray *tops = list(bar[@"topAppsContainerIDs"]);
    for (NSUInteger i = 0; i + 1 < tops.count; i += 2) {
        NSString *dir = profile_dir(tops[i]);
        NSMutableArray *links = [NSMutableArray new];
        walk(tops[i + 1], items, @"", 0, seen, links);
        if (dir && links.count) [out addObject:@{@"dir": dir, @"space": @"", @"links": links}];
    }
    NSArray *spaces = list(bar[@"spaces"]);
    for (NSUInteger i = 0; i + 1 < spaces.count; i += 2) {
        NSDictionary *space = dict(spaces[i + 1]);
        NSString *dir = profile_dir(space[@"profile"]);
        NSMutableArray *links = [NSMutableArray new];
        walk(section(space, @"pinned"), items, @"", 0, seen, links);
        // Open tabs come in without a folder.
        NSMutableArray *open = [NSMutableArray new];
        walk(section(space, @"unpinned"), items, @"", 0, seen, open);
        for (NSDictionary *l in open) [links addObject:@{@"folder": @"", @"title": l[@"title"], @"url": l[@"url"]}];
        NSString *name = text(space[@"title"]) ?: ([@"thebrowser.company.defaultPersonalSpaceID" isEqual:space[@"id"]] ? @"Personal" : @"Arc");
        if (dir && links.count) [out addObject:@{@"dir": dir, @"space": name, @"links": links}];
    }
    return out;
}
