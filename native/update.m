// Tells when a newer Chromium is ready, and starts tools/update.sh.
#import "vein.h"
#import "update.h"

/// Reads the list of the CEF project a minute after the start and then each day. The request has no cookies and no name of the user.
void watch_updates(void) {
    const char *test = getenv("VEIN_TEST"), *from = test ? getenv("VEIN_TEST_UPDATES") : "https://cef-builds.spotifycdn.com/index.json";
    if (!from) return;
    NSURL *url = [NSURL URLWithString:@(from)];
    NSURLSession *web = [NSURLSession sessionWithConfiguration:NSURLSessionConfiguration.ephemeralSessionConfiguration];
    void (^look)(NSTimer *) = ^(NSTimer *t) {
        [[web dataTaskWithURL:url completionHandler:^(NSData *list, NSURLResponse *r, NSError *no) {
            NSString *version, *name = newer_cef(list, false, &version);
            if (name.length) dispatch_async(dispatch_get_main_queue(), ^{ push(EV_UPDATE, 0, 0, version); });
        }] resume];
    };
    [NSTimer scheduledTimerWithTimeInterval:24 * 3600 repeats:YES block:look];
    [NSTimer scheduledTimerWithTimeInterval:test ? 0.1 : 60 repeats:NO block:look];
}

/// Runs the update in the Terminal, where the user sees each step. 0 = this copy does not know the folder with its source.
int32_t vein_update(void) {
    POOL;
    NSString *tool = [NSBundle.mainBundle.infoDictionary[@"VeinSource"] stringByAppendingPathComponent:@"tools/update.sh"];
    NSURL *app = [NSWorkspace.sharedWorkspace URLForApplicationWithBundleIdentifier:@"com.apple.Terminal"];
    if (!app || !tool || ![NSFileManager.defaultManager isExecutableFileAtPath:tool]) return 0;
    [NSWorkspace.sharedWorkspace openURLs:@[[NSURL fileURLWithPath:tool]] withApplicationAtURL:app configuration:[NSWorkspaceOpenConfiguration configuration] completionHandler:nil];
    return 1;
}
