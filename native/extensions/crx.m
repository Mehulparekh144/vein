// The files of an extension: checks who signed the file of the Chrome Web Store, and makes a folder that Chromium loads.
#import "vein.h"
#include <fts.h>
#include <sys/stat.h>
#import <CommonCrypto/CommonDigest.h>
#import <Security/Security.h>

/// Reads one field of a Protocol Buffers message. All fields of a CRX header have a length. False at the end, and for a bad message.
static bool field(NSData *d, NSUInteger *at, uint64_t *what, NSData **value) {
    uint64_t v[2] = {0, 0}; // number and kind, length
    for (int i = 0; i < 2; i++) for (int shift = 0;; shift += 7) {
        if (*at >= d.length || shift > 56) return false;
        uint8_t c = ((const uint8_t *)d.bytes)[(*at)++];
        v[i] |= (uint64_t)(c & 127) << shift;
        if (c < 128) break;
    }
    if ((v[0] & 7) != 2 || v[1] > d.length - *at) return false;
    *what = v[0] >> 3;
    *value = [d subdataWithRange:NSMakeRange(*at, v[1])];
    *at += v[1];
    return true;
}

/// The id of an extension is the start of the hash of its key, with the letters a to p.
NSString *id_of(NSData *key) {
    uint8_t h[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(key.bytes, (CC_LONG)key.length, h);
    char s[33] = "";
    for (int i = 0; i < 32; i++) s[i] = 'a' + (i % 2 ? h[i / 2] & 15 : h[i / 2] >> 4);
    return @(s);
}

static bool signed_by(NSData *key, NSData *text, NSData *mark, bool rsa) {
    SecExternalFormat form = kSecFormatOpenSSL;
    SecExternalItemType kind = kSecItemTypePublicKey;
    CFArrayRef got = NULL;
    if (SecItemImport((__bridge CFDataRef)key, NULL, &form, &kind, 0, NULL, NULL, &got) != errSecSuccess) return false;
    NSArray *keys = CFBridgingRelease(got);
    return keys.count && SecKeyVerifySignature((__bridge SecKeyRef)keys[0], rsa ? kSecKeyAlgorithmRSASignatureMessagePKCS1v15SHA256 : kSecKeyAlgorithmECDSASignatureMessageX962SHA256,
                                               (__bridge CFDataRef)text, (__bridge CFDataRef)mark, NULL);
}

/// The ZIP archive in a CRX3 file, or nil when the owner of the extension did not sign it. The id is the hash of the key, so nobody else can make a file for it.
NSData *crx_archive(NSData *file, NSString *ident, NSData **key) {
    uint32_t head[3] = {0}; // "Cr24", version, length of the header
    if (file.length > sizeof head) memcpy(head, file.bytes, sizeof head);
    if (memcmp(head, "Cr24", 4) || head[1] != 3 || head[2] > file.length - sizeof head) return nil;
    NSData *header = [file subdataWithRange:NSMakeRange(sizeof head, head[2])], *zip = [file subdataWithRange:NSMakeRange(sizeof head + head[2], file.length - sizeof head - head[2])], *v, *w;
    NSMutableData *text = [NSMutableData dataWithBytes:"CRX3 SignedData" length:16];
    uint64_t what;
    for (NSUInteger at = 0; field(header, &at, &what, &v);) if (what == 10000) {
        uint32_t n = (uint32_t)v.length;
        [text appendBytes:&n length:4];
        [text appendData:v];
    }
    [text appendData:zip];
    // 2 = RSA, 3 = ECDSA. Each one has 1 = the key and 2 = the signature.
    for (NSUInteger at = 0; field(header, &at, &what, &v);) {
        if (what != 2 && what != 3) continue;
        NSData *part[3] = {nil, nil, nil};
        uint64_t k;
        for (NSUInteger in = 0; field(v, &in, &k, &w);) if (k < 3) part[k] = w;
        if (part[1] && part[2] && [id_of(part[1]) isEqualToString:ident] && signed_by(part[1], text, part[2], what == 2)) { *key = part[1]; return zip; }
    }
    return nil;
}

static id json_in(NSString *path) {
    NSData *d = [NSData dataWithContentsOfFile:path];
    // The files of extensions can have comments.
    return d ? [NSJSONSerialization JSONObjectWithData:d options:NSJSONReadingJSON5Allowed error:nil] : nil;
}

/// A text of the manifest. `__MSG_name__` stands for a text in the language files.
static NSString *raw_text(NSString *dir, NSDictionary *m, NSString *what) {
    NSString *s = [m[what] isKindOfClass:NSString.class] ? m[what] : @"";
    if (![s hasPrefix:@"__MSG_"] || s.length < 9) return s;
    NSString *name = [s substringWithRange:NSMakeRange(6, s.length - 8)];
    for (NSString *lang in @[@"en", @"en_US", [m[@"default_locale"] description] ?: @"en"]) {
        NSDictionary *all = json_in([dir stringByAppendingFormat:@"/_locales/%@/messages.json", lang]);
        if ([all isKindOfClass:NSDictionary.class]) for (NSString *k in all) if ([k caseInsensitiveCompare:name] == NSOrderedSame) return [all[k] isKindOfClass:NSDictionary.class] ? [all[k][@"message"] description] ?: s : s;
    }
    return s;
}

/// The text on one line. In a menu of Vein, a line break starts a new row, a tab a new column, and `>` or `-` at the start has a meaning too.
NSString *ext_text(NSString *dir, NSDictionary *m, NSString *what) {
    NSMutableCharacterSet *no = [NSCharacterSet.controlCharacterSet mutableCopy];
    [no formUnionWithCharacterSet:NSCharacterSet.newlineCharacterSet];
    NSString *s = [[raw_text(dir, m, what) componentsSeparatedByCharactersInSet:no] componentsJoinedByString:@" "];
    return [s stringByTrimmingCharactersInSet:[NSCharacterSet characterSetWithCharactersInString:@" >-"]];
}

/// The texts in a list. A manifest can have any content.
static NSArray<NSString *> *texts(id list) { return [list isKindOfClass:NSArray.class] ? [list filteredArrayUsingPredicate:[NSPredicate predicateWithBlock:^BOOL(id x, NSDictionary *b) { return [x isKindOfClass:NSString.class]; }]] : @[]; }

/// What the extension can do, in words for the user. An optional permission counts: the extension can ask Chromium for it later, and Vein does not see that.
NSArray<NSString *> *ext_powers(NSDictionary *m) {
    NSMutableOrderedSet *sites = [NSMutableOrderedSet orderedSetWithArray:[texts(m[@"host_permissions"]) arrayByAddingObjectsFromArray:texts(m[@"optional_host_permissions"])]], *out = [NSMutableOrderedSet new];
    if ([m[@"content_scripts"] isKindOfClass:NSArray.class]) for (NSDictionary *c in m[@"content_scripts"]) if ([c isKindOfClass:NSDictionary.class]) [sites addObjectsFromArray:texts(c[@"matches"])];
    bool all = false;
    NSMutableOrderedSet *hosts = [NSMutableOrderedSet new];
    for (NSString *p in sites) {
        NSArray *part = [p componentsSeparatedByString:@"/"];
        // `*:*` has all sites too, and `*.com` almost all.
        NSString *host = part.count > 2 ? [part[2] stringByReplacingOccurrencesOfString:@":[0-9*]*$" withString:@"" options:NSRegularExpressionSearch range:NSMakeRange(0, [part[2] length])] : @"*";
        bool below = [host hasPrefix:@"*."];
        // The author can write other text here, and the question must not show it. Chromium can read it as any site, so it counts as all: with a word of its own, an update could change the site without a question.
        bool plain = [host rangeOfString:@"^[A-Za-z0-9.:*_\\[\\]-]{1,253}$" options:NSRegularExpressionSearch].length;
        if (!plain || [host isEqualToString:@"*"] || (below && [host componentsSeparatedByString:@"."].count < 3)) all = true;
        // An update from one site to all sites below it must show.
        else [hosts addObject:below ? [NSString stringWithFormat:@"all %@ sites", [host substringFromIndex:2]] : host];
    }
    if (all) [out addObject:@"Read and change all your data on all sites"];
    else if (hosts.count) [out addObject:[@"Read and change your data on " stringByAppendingString:[hosts.array componentsJoinedByString:@", "]]];
    // Not "all sites": then a later version could get them without a question.
    if (m[@"devtools_page"]) [out addObject:@"Read and change each page that you inspect"];
    NSDictionary *words = @{@"history": @"Read and change your history", @"tabs": @"See your tabs", @"webNavigation": @"See your tabs", @"downloads": @"Manage your downloads", @"nativeMessaging": @"Talk to other apps on this Mac",
        @"management": @"Manage your extensions", @"privacy": @"Change your privacy settings", @"proxy": @"Read and change all your network data", @"debugger": @"Read and change everything in the browser", @"clipboardRead": @"Read what you copy", @"geolocation": @"Know where you are",
        @"declarativeNetRequest": @"Block content on pages", @"contentSettings": @"Change what sites may do", @"desktopCapture": @"Record your screen", @"tabCapture": @"Record your tabs", @"webAuthenticationProxy": @"Answer for your passkeys", @"bookmarks": @"See your bookmarks", @"notifications": @"Show notifications",
        @"pageCapture": @"Read all your pages", @"topSites": @"See the sites that you visit most", @"identity.email": @"Know your email address", @"clipboardWrite": @"Change what you copy", @"system.storage": @"See your disks", @"browsingData": @"Delete your browsing data"};
    // Chrome shows no warning for these. Vein tells the user about all others, also the ones that it does not know.
    NSArray *quiet = @[@"activeTab", @"alarms", @"background", @"contextMenus", @"cookies", @"declarativeContent", @"declarativeNetRequestWithHostAccess", @"fontSettings", @"gcm", @"identity", @"idle", @"offscreen", @"power",
        @"scripting", @"search", @"sidePanel", @"storage", @"system.cpu", @"system.display", @"system.memory", @"tts", @"unlimitedStorage", @"webRequest", @"webRequestAuthProvider"];
    // Chromium knows no permission with other characters, and the question must not show a text of the extension.
    NSPredicate *known = [NSPredicate predicateWithFormat:@"SELF MATCHES '[A-Za-z0-9.]{1,40}'"];
    for (NSString *p in [texts(m[@"permissions"]) arrayByAddingObjectsFromArray:texts(m[@"optional_permissions"])]) if (![quiet containsObject:p] && [known evaluateWithObject:p]) [out addObject:words[p] ?: [NSString stringWithFormat:@"Use the function “%@”", p]];
    return out.array;
}

/// The shortcuts of the extension: its command by the name that Vein has for the keys, for example "cmd+shift+l". "Ctrl" in a manifest is Command on a Mac.
NSDictionary<NSString *, NSString *> *ext_keys(NSDictionary *m) {
    NSDictionary *names = @{@"Ctrl": @"cmd", @"Command": @"cmd", @"MacCtrl": @"ctrl", @"Alt": @"alt", @"Option": @"alt", @"Shift": @"shift", @"Comma": @",", @"Period": @"."}, *all = m[@"commands"];
    NSMutableDictionary *out = [NSMutableDictionary new];
    if ([all isKindOfClass:NSDictionary.class]) for (NSString *command in all) {
        id keys = [all[command] isKindOfClass:NSDictionary.class] ? all[command][@"suggested_key"] : nil;
        if ([keys isKindOfClass:NSDictionary.class]) keys = keys[@"mac"] ?: keys[@"default"];
        // Delete in a manifest is another key than Delete in Vein.
        if (![keys isKindOfClass:NSString.class] || [keys hasSuffix:@"+Delete"]) continue;
        NSMutableArray *parts = [NSMutableArray new];
        for (NSString *p in [keys componentsSeparatedByString:@"+"]) [parts addObject:names[p] ?: p.lowercaseString];
        NSMutableString *chord = [NSMutableString new];
        for (NSString *p in @[@"cmd", @"ctrl", @"alt", @"shift"]) if ([parts containsObject:p]) [chord appendFormat:@"%@+", p];
        out[[chord stringByAppendingString:parts.lastObject]] = command;
    }
    return out;
}

/// Puts `vein-tabs.js` before the code of the extension: in each page and in the service worker.
static void add_tabs(NSString *dir, NSMutableDictionary *m) {
    NSFileManager *fm = NSFileManager.defaultManager;
    for (NSString *f in [fm enumeratorAtPath:dir].allObjects) {
        if (![@[@"html", @"htm"] containsObject:f.pathExtension.lowercaseString]) continue;
        NSString *p = [dir stringByAppendingPathComponent:f];
        // This encoding keeps each byte as it is.
        NSMutableString *s = [[NSMutableString alloc] initWithContentsOfFile:p encoding:NSISOLatin1StringEncoding error:nil];
        NSRange at = [s rangeOfString:@"<head(\\s[^>]*)?>" options:NSRegularExpressionSearch | NSCaseInsensitiveSearch];
        if (!at.length) at = [s rangeOfString:@"^\\W*<!doctype[^>]*>" options:NSRegularExpressionSearch | NSCaseInsensitiveSearch];
        [s insertString:@"<script src=\"/vein-tabs.js\"></script>" atIndex:at.length ? NSMaxRange(at) : 0];
        [s writeToFile:p atomically:YES encoding:NSISOLatin1StringEncoding error:nil];
    }
    NSMutableDictionary *back = [m[@"background"] isKindOfClass:NSDictionary.class] ? [m[@"background"] mutableCopy] : nil;
    NSString *worker = [back[@"service_worker"] isKindOfClass:NSString.class] ? back[@"service_worker"] : nil, *file = [dir stringByAppendingPathComponent:worker ?: @""].stringByStandardizingPath;
    if (!worker || ![file hasPrefix:[dir.stringByStandardizingPath stringByAppendingString:@"/"]] || ![fm fileExistsAtPath:file]) return;
    // The new worker is in the same folder, because the old one finds its files from there.
    NSString *name = [worker.lastPathComponent stringByAddingPercentEncodingWithAllowedCharacters:NSCharacterSet.URLPathAllowedCharacterSet];
    NSString *code = [NSString stringWithFormat:[back[@"type"] isEqual:@"module"] ? @"import \"/vein-tabs.js\";\nimport \"./%@\";\n" : @"importScripts(\"/vein-tabs.js\", \"./%@\");\n", name];
    [code writeToFile:[file.stringByDeletingLastPathComponent stringByAppendingPathComponent:@"vein-worker.js"] atomically:YES encoding:NSUTF8StringEncoding error:nil];
    back[@"service_worker"] = [worker.stringByDeletingLastPathComponent stringByAppendingPathComponent:@"vein-worker.js"];
    m[@"background"] = back;
}

/// Removes all that is not a file or a folder: a link could give the extension a file of the user. The author chooses the rights of the folders, so Vein opens each one first. False = something stays that Vein cannot see or remove.
static bool only_files(NSString *dir) {
    FTS *all = fts_open((char *[]){(char *)dir.fileSystemRepresentation, NULL}, FTS_PHYSICAL | FTS_NOCHDIR, NULL);
    bool ok = all;
    for (FTSENT *f; ok && (f = fts_read(all));) {
        if (f->fts_info == FTS_D) ok = !chmod(f->fts_accpath, 0755);
        else if (f->fts_info != FTS_F && f->fts_info != FTS_DP) ok = f->fts_info != FTS_DNR && f->fts_info != FTS_ERR && f->fts_info != FTS_NS && !unlink(f->fts_accpath);
    }
    if (all) fts_close(all);
    return ok;
}

/// The patterns without the files of the Mac: `<all_urls>` has them too. Chromium lets an extension from a folder read them until Vein takes that right away.
static NSArray<NSString *> *sites(id list) {
    NSMutableArray *out = [NSMutableArray new];
    for (NSString *p in texts(list)) if (![p.lowercaseString hasPrefix:@"file:"]) [out addObject:[p isEqualToString:@"<all_urls>"] ? @"*://*/*" : p];
    return out;
}

/// Unpacks the archive to `dir` and changes the manifest, so that Chromium loads the folder with the id of the store. No archive = the files are there already. nil = Vein cannot use this extension.
NSDictionary *ext_unpack(NSData *zip, NSData *key, NSString *dir) {
    NSFileManager *fm = NSFileManager.defaultManager;
    NSString *file = [dir stringByAppendingString:@".zip"], *at = [dir stringByAppendingPathComponent:@"manifest.json"];
    [fm createDirectoryAtPath:dir withIntermediateDirectories:YES attributes:nil error:nil];
    if (zip) {
        [zip writeToFile:file atomically:NO];
        NSTask *t = [NSTask new];
        t.executableURL = [NSURL fileURLWithPath:@"/usr/bin/unzip"]; // It keeps all files in the folder.
        t.arguments = @[@"-qq", @"-o", file, @"-d", dir];
        t.standardError = t.standardOutput = NSFileHandle.fileHandleWithNullDevice;
        if ([t launchAndReturnError:nil]) [t waitUntilExit];
        [fm removeItemAtPath:file error:nil];
    }
    if (!only_files(dir)) return nil;
    // The signatures of the store are for its own form of the folder.
    [fm removeItemAtPath:[dir stringByAppendingPathComponent:@"_metadata"] error:nil];
    NSMutableDictionary *m = [json_in(at) mutableCopy];
    if (![m isKindOfClass:NSDictionary.class] || ![m[@"manifest_version"] isEqual:@3]) return nil;
    m[@"key"] = [key base64EncodedStringWithOptions:0];
    [m removeObjectForKey:@"update_url"];
    // Chrome gives such an extension one site at the moment of a click. Vein cannot do that, so it asks for all sites, and the user sees that before the yes.
    if ([texts(m[@"permissions"]) containsObject:@"activeTab"]) m[@"host_permissions"] = [texts(m[@"host_permissions"]) arrayByAddingObject:@"<all_urls>"];
    for (NSString *k in @[@"host_permissions", @"optional_host_permissions"]) if (m[k]) m[k] = sites(m[k]);
    if ([m[@"content_scripts"] isKindOfClass:NSArray.class]) {
        NSMutableArray *code = [NSMutableArray new];
        for (NSDictionary *c in m[@"content_scripts"]) {
            NSMutableDictionary *d = [c isKindOfClass:NSDictionary.class] ? [c mutableCopy] : nil;
            d[@"matches"] = sites(d[@"matches"]);
            if ([d[@"matches"] count]) [code addObject:d];
        }
        m[@"content_scripts"] = code;
    }
    add_tabs(dir, m);
    // The events for tabs come from the helper extension. Without this list, all extensions can send messages.
    if ([m[@"externally_connectable"] isKindOfClass:NSDictionary.class]) { NSMutableDictionary *d = [m[@"externally_connectable"] mutableCopy]; d[@"ids"] = [texts(d[@"ids"]) arrayByAddingObject:HELPER]; m[@"externally_connectable"] = d; }
    return [[NSJSONSerialization dataWithJSONObject:m options:0 error:nil] writeToFile:at atomically:YES] ? m : nil;
}
