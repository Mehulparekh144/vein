// The newest Chromium build, for the app and for tools/newest.m.
#import <Foundation/Foundation.h>
#include "include/cef_version.h"

/// Reads the list of all CEF builds. The answer is the file name of the newest stable build, or also of a beta,
/// "" when this Vein has it, and nil when this is not the list. The list also has new builds of an old Chromium, so the date says nothing.
static inline NSString *newer_cef(NSData *list, bool beta, NSString **version) {
    NSDictionary *all = list ? [NSJSONSerialization JSONObjectWithData:list options:0 error:nil] : nil;
    NSArray *builds = [all isKindOfClass:NSDictionary.class] && [all[@"macosarm64"] isKindOfClass:NSDictionary.class] ? all[@"macosarm64"][@"versions"] : nil;
    if (![builds isKindOfClass:NSArray.class] || !builds.count) return nil;
    NSString *best = [NSString stringWithFormat:@"%d.%d.%d.%d", CHROME_VERSION_MAJOR, CHROME_VERSION_MINOR, CHROME_VERSION_BUILD, CHROME_VERSION_PATCH], *name = @"";
    // The name goes into a shell script.
    NSRegularExpression *good = [NSRegularExpression regularExpressionWithPattern:@"^cef_binary_[0-9.]+\\+g[0-9a-f]+\\+chromium-([0-9]+(?:\\.[0-9]+){3})_macosarm64(?:_beta)?_minimal\\.tar\\.(?:bz2|xz)$" options:0 error:nil];
    for (NSDictionary *b in builds) {
        if (![b isKindOfClass:NSDictionary.class] || !([b[@"channel"] isEqual:@"stable"] || (beta && [b[@"channel"] isEqual:@"beta"])) || ![b[@"files"] isKindOfClass:NSArray.class]) continue;
        for (NSDictionary *f in b[@"files"]) {
            NSString *file = [f isKindOfClass:NSDictionary.class] && [f[@"name"] isKindOfClass:NSString.class] ? f[@"name"] : @"";
            NSTextCheckingResult *m = [good firstMatchInString:file options:0 range:NSMakeRange(0, file.length)];
            NSString *v = m ? [file substringWithRange:[m rangeAtIndex:1]] : best;
            if ([v compare:best options:NSNumericSearch] != NSOrderedDescending) continue;
            best = v;
            name = file;
        }
    }
    if (version) *version = best;
    return name;
}
