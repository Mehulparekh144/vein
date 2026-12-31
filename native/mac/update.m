// Updates. A release of Vein comes from GitHub and installs itself. A copy that was built from source also tells when a newer Chromium is ready, and starts tools/update.sh.
#import "vein.h"
#import "update.h"
#import <CommonCrypto/CommonDigest.h>

/// The release that waits in `part(@"Vein")`, the newer Chromium, and the folder of Vein in the Library. `g_root` can lead to another disk, where a folder `Update` is not ours.
static NSString *g_next, *g_chromium, *g_library;
static bool g_looks;

static NSString *part(NSString *name) { return [[g_library stringByAppendingPathComponent:@"Update"] stringByAppendingPathComponent:name]; }
static NSString *mine(void) { return NSBundle.mainBundle.infoDictionary[@"CFBundleShortVersionString"]; }
static bool newer(NSString *version) { return [version compare:mine() options:NSNumericSearch] == NSOrderedDescending; }
/// The folder with the source, in a copy that was built there.
static NSString *source(void) { return NSBundle.mainBundle.infoDictionary[@"VeinSource"]; }

/// The line in the sidebar, or with `say` a short notice.
static void line(NSString *text, bool say) { dispatch_async(dispatch_get_main_queue(), ^{ push(EV_UPDATE, 0, say, text); }); }

static bool run(NSString *program, NSArray *arguments) {
    NSTask *t = [NSTask new];
    t.executableURL = [NSURL fileURLWithPath:program];
    t.arguments = arguments;
    t.standardError = t.standardOutput = NSFileHandle.fileHandleWithNullDevice;
    if (![t launchAndReturnError:nil]) return false;
    [t waitUntilExit];
    return t.terminationStatus == 0;
}

/// True = a whole Vein with this version, which this Mac can run.
static bool whole(NSString *app, NSString *version) {
    NSDictionary *i = [NSDictionary dictionaryWithContentsOfFile:[app stringByAppendingPathComponent:@"Contents/Info.plist"]];
    NSOperatingSystemVersion os = NSProcessInfo.processInfo.operatingSystemVersion;
    NSString *here = [NSString stringWithFormat:@"%ld.%ld", os.majorVersion, os.minorVersion];
    if (![i[@"CFBundleIdentifier"] isEqual:NSBundle.mainBundle.bundleIdentifier] || ![i[@"CFBundleShortVersionString"] isEqual:version]) return false;
    if ([[i[@"LSMinimumSystemVersion"] description] compare:here options:NSNumericSearch] == NSOrderedDescending) return false;
    SecStaticCodeRef code = NULL;
    bool ok = SecStaticCodeCreateWithPath((__bridge CFURLRef)[NSURL fileURLWithPath:app], kSecCSDefaultFlags, &code) == errSecSuccess
        && SecStaticCodeCheckValidity(code, kSecCSCheckNestedCode | kSecCSStrictValidate, NULL) == errSecSuccess;
    if (code) CFRelease(code);
    return ok;
}

/// The disk of a file. Between two disks, a move is a long copy, and a power cut in it would leave no Vein.
static id disk_of(NSString *path) { return [NSFileManager.defaultManager attributesOfItemAtPath:path error:nil][NSFileSystemNumber]; }

/// False = Vein runs from the disk image or on another disk, belongs to another user, or this version failed before. The next version gets a new try.
static bool can_swap(NSString *version) {
    NSFileManager *fm = NSFileManager.defaultManager;
    NSString *app = NSBundle.mainBundle.bundlePath;
    return [fm isWritableFileAtPath:app] && [fm isWritableFileAtPath:app.stringByDeletingLastPathComponent] && [disk_of(app) isEqual:disk_of(g_library)] && ![[NSString stringWithContentsOfFile:part(@"tried") encoding:NSUTF8StringEncoding error:nil] isEqual:version];
}

/// From now on, the user gets this version from the website.
static void tried(NSString *version) { [NSFileManager.defaultManager createFileAtPath:part(@"tried") contents:[version dataUsingEncoding:NSUTF8StringEncoding] attributes:nil]; }

/// Removes what a download left. When Vein ended in the middle, the disk image is still open.
static void clear(void) {
    NSString *disk = part(@"New/disk");
    if ([NSFileManager.defaultManager fileExistsAtPath:disk]) run(@"/usr/bin/hdiutil", @[@"detach", @"-force", disk]);
    [NSFileManager.defaultManager removeItemAtPath:part(@"New") error:nil];
}

static void ready(NSString *version) {
    line([NSString stringWithFormat:can_swap(version) ? @"Update to Vein %@. Vein restarts, and your tabs stay." : @"Vein %@ is here. Click to download it.", version], false);
    dispatch_async(dispatch_get_main_queue(), ^{ g_next = version; });
}

/// Takes the app out of the disk image. The signature has no name, so the hash from GitHub is what proves the file. False = it is another file.
static bool unpack(NSURL *file, NSString *sum, NSString *version) {
    NSData *d = [NSData dataWithContentsOfURL:file options:NSDataReadingMappedIfSafe error:nil];
    uint8_t h[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(d.bytes, (CC_LONG)d.length, h);
    NSMutableString *hex = [NSMutableString new];
    for (int i = 0; i < CC_SHA256_DIGEST_LENGTH; i++) [hex appendFormat:@"%02x", h[i]];
    if (!d.length || ![sum isEqual:[@"sha256:" stringByAppendingString:hex]]) return false;
    NSFileManager *fm = NSFileManager.defaultManager;
    NSString *image = part(@"New/Vein.dmg"), *disk = part(@"New/disk"), *app = part(@"New/Vein");
    clear();
    [fm createDirectoryAtPath:disk withIntermediateDirectories:YES attributes:nil error:nil];
    bool ok = [fm moveItemAtURL:file toURL:[NSURL fileURLWithPath:image] error:nil]
        && run(@"/usr/bin/hdiutil", @[@"attach", @"-readonly", @"-nobrowse", @"-noautoopen", @"-mountpoint", disk, image])
        && run(@"/usr/bin/ditto", @[@"--hfsCompression", [disk stringByAppendingPathComponent:@"Vein.app"], app]) && whole(app, version);
    // The user can click the line for an older version at each moment, so a part of an app is never at its place.
    if (ok) {
        [fm moveItemAtPath:part(@"Vein") toPath:part(@"New/Old") error:nil];
        ok = [fm moveItemAtPath:app toPath:part(@"Vein") error:nil];
    }
    clear();
    // Tomorrow it would fail again, after the same 100 MB.
    if (!ok) tried(version);
    return true;
}

/// Looks for a newer release and gets it. `asked` = the user wants an answer also when there is none.
static void look(bool asked) {
    const char *from = testing() ? getenv("VEIN_TEST_RELEASE") : "https://api.github.com/repos/Mehulparekh144/vein/releases/latest";
    if (g_looks && asked) line(@"Vein looks for a new version now", true);
    if (!from || g_looks) return;
    g_looks = true;
    NSURLSessionConfiguration *how = NSURLSessionConfiguration.ephemeralSessionConfiguration;
    how.HTTPAdditionalHeaders = @{@"User-Agent": @"Vein"};
    how.allowsExpensiveNetworkAccess = how.allowsConstrainedNetworkAccess = asked; // A phone pays for 100 MB.
    NSURLSession *web = [NSURLSession sessionWithConfiguration:how];
    void (^end)(NSString *) = ^(NSString *text) {
        dispatch_async(dispatch_get_main_queue(), ^{ g_looks = false; });
        if (asked && text) line(text, true);
        [web finishTasksAndInvalidate];
    };
    [[web dataTaskWithURL:[NSURL URLWithString:@(from)] completionHandler:^(NSData *d, NSURLResponse *r, NSError *no) {
        NSDictionary *all = d ? [NSJSONSerialization JSONObjectWithData:d options:0 error:nil] : nil, *file = nil;
        NSString *tag = [all isKindOfClass:NSDictionary.class] ? [all[@"tag_name"] description] : @"";
        if (![tag rangeOfString:@"^v[0-9]+\\.[0-9]+\\.[0-9]+$" options:NSRegularExpressionSearch].length) { end(@"GitHub did not answer. Try again later."); return; }
        NSString *version = [tag substringFromIndex:1];
        if (!newer(version)) { end([NSString stringWithFormat:@"Vein %@ is the newest version", mine()]); return; }
        if (!can_swap(version) || whole(part(@"Vein"), version)) { ready(version); end(nil); return; }
        if ([all[@"assets"] isKindOfClass:NSArray.class]) for (NSDictionary *a in all[@"assets"]) if ([a isKindOfClass:NSDictionary.class] && [a[@"name"] isEqual:@"Vein.dmg"]) file = a;
        NSURL *url = [NSURL URLWithString:[file[@"browser_download_url"] description] ?: @""];
        NSString *sum = [file[@"digest"] description];
        if (!file || !url) { end(@"The new version is not complete. Try again later."); return; }
        if (asked) line([NSString stringWithFormat:@"Downloading Vein %@", version], true);
        [[web downloadTaskWithURL:url completionHandler:^(NSURL *got, NSURLResponse *r, NSError *no) {
            bool ok = got && unpack(got, sum, version);
            if (ok) ready(version);
            end(ok ? nil : [NSString stringWithFormat:@"Vein %@ did not download. Try again later.", version]);
        }] resume];
    }] resume];
}

static void look_chromium(void) {
    const char *from = testing() ? getenv("VEIN_TEST_UPDATES") : "https://cef-builds.spotifycdn.com/index.json";
    if (!from || !source()) return;
    [[NSURLSession.sharedSession dataTaskWithURL:[NSURL URLWithString:@(from)] completionHandler:^(NSData *list, NSURLResponse *r, NSError *no) {
        NSString *version, *name = newer_cef(list, false, &version);
        if (!name.length) return;
        dispatch_async(dispatch_get_main_queue(), ^{ g_chromium = version; if (!g_next) line([@"Update to Chromium " stringByAppendingString:version], false); });
    }] resume];
}

/// Looks a minute after the start and then each day. The requests have no cookies and no name of the user.
void watch_updates(NSString *library) {
    g_library = library.stringByResolvingSymlinksInPath; // The disk of a link is not the disk of its folder.
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
        clear();
        [NSFileManager.defaultManager removeItemAtPath:part(@"Old") error:nil]; // Vein runs from its place, so nobody needs the one before.
        NSString *version = [NSDictionary dictionaryWithContentsOfFile:part(@"Vein/Contents/Info.plist")][@"CFBundleShortVersionString"];
        NSString *failed = [NSString stringWithContentsOfFile:part(@"tried") encoding:NSUTF8StringEncoding error:nil];
        if (version && newer(version) && whole(part(@"Vein"), version)) ready(version);
        else if (!failed || !newer(failed)) [NSFileManager.defaultManager removeItemAtPath:part(@"") error:nil]; // the release that runs now
        dispatch_async(dispatch_get_main_queue(), ^{
            void (^all)(NSTimer *) = ^(NSTimer *t) { look(false); look_chromium(); };
            [NSTimer scheduledTimerWithTimeInterval:24 * 3600 repeats:YES block:all];
            [NSTimer scheduledTimerWithTimeInterval:testing() ? 0.1 : 60 repeats:NO block:all];
        });
    });
}

/// Waits until Vein is gone, because a page of a running Vein starts its helper from the app. When the change does not work, the old Vein comes back.
// shortcut: a power cut between the two `mv` (milliseconds, one disk) leaves the old Vein in `Update/Old` only, `renamex_np` with RENAME_SWAP when somebody sees it.
static NSString *const SWAP = @"while kill -0 \"$1\" 2>/dev/null; do sleep 0.1; done\n"
    "mv \"$2\" \"$4\" && { mv \"$3\" \"$2\" || { rm -rf \"$2\"; mv \"$4\" \"$2\"; }; }\nopen \"$2\"";

/// Does what the line in the sidebar says, or looks for a new version. 1 = the Terminal runs the update, 2 = the user must download it.
int32_t vein_update(void) {
    POOL;
    NSString *app = NSBundle.mainBundle.bundlePath;
    NSFileManager *fm = NSFileManager.defaultManager;
    if (g_next) {
        if (!can_swap(g_next)) return 2;
        tried(g_next);
        NSTask *t = [NSTask new];
        t.executableURL = [NSURL fileURLWithPath:@"/bin/sh"];
        t.arguments = @[@"-c", SWAP, @"sh", @(getpid()).stringValue, app, part(@"Vein"), part(@"Old")];
        t.standardInput = t.standardError = t.standardOutput = NSFileHandle.fileHandleWithNullDevice;
        if (![t launchAndReturnError:nil]) return 2;
        dispatch_async(dispatch_get_main_queue(), ^{ [NSApp terminate:nil]; });
        return 0;
    }
    if (!g_chromium) { look(true); return 0; }
    NSString *tool = [source() stringByAppendingPathComponent:@"tools/update.sh"];
    NSURL *terminal = [NSWorkspace.sharedWorkspace URLForApplicationWithBundleIdentifier:@"com.apple.Terminal"];
    if (!terminal || ![fm isExecutableFileAtPath:tool]) return 2;
    [NSWorkspace.sharedWorkspace openURLs:@[[NSURL fileURLWithPath:tool]] withApplicationAtURL:terminal configuration:[NSWorkspaceOpenConfiguration configuration] completionHandler:nil];
    return 1;
}
