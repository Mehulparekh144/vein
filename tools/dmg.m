// Prepares the disk image window. tools/dmg.sh calls it.
//   dmg picture FILE.png SCALE    draws the background
//   dmg layout VOLUME             writes the window layout (.DS_Store) and turns on the volume icon
// The other way to set a layout is a script for Finder. It opens windows and needs a permission.
#import <AppKit/AppKit.h>
#include <sys/xattr.h>
#pragma clang diagnostic ignored "-Wdeprecated-declarations" // Finder wants an old alias record.

enum { W = 640, H = 420, ICON = 128, LEFT = 176, RIGHT = 464, ROW = 190 };

static NSColor *rgb(int h) { return [NSColor colorWithSRGBRed:(h >> 16 & 255) / 255. green:(h >> 8 & 255) / 255. blue:(h & 255) / 255. alpha:1]; }

static void picture(NSString *file, int scale) {
    NSBitmapImageRep *r = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL pixelsWide:W * scale pixelsHigh:H * scale bitsPerSample:8 samplesPerPixel:4
        hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
    r.size = NSMakeSize(W, H);
    NSGraphicsContext.currentContext = [NSGraphicsContext graphicsContextWithBitmapImageRep:r];
    // Finder draws black or white names. Both are readable on this middle rose.
    [[[NSGradient alloc] initWithColorsAndLocations:rgb(0xD48A97), 0.0, rgb(0xB0606F), 0.62, rgb(0x8A3A4B), 1.0, nil] drawInRect:NSMakeRect(0, 0, W, H) angle:-90];
    // An arrow in the style of the mark: round ends, stronger to the right.
    NSBezierPath *way = [NSBezierPath bezierPath];
    CGFloat y = H - ROW;
    [way moveToPoint:NSMakePoint(284, y)];
    [way lineToPoint:NSMakePoint(354, y)];
    [way moveToPoint:NSMakePoint(334, y + 20)];
    [way lineToPoint:NSMakePoint(354, y)];
    [way lineToPoint:NSMakePoint(334, y - 20)];
    way.lineWidth = 8;
    way.lineCapStyle = NSLineCapStyleRound;
    way.lineJoinStyle = NSLineJoinStyleRound;
    [[NSColor colorWithWhite:1 alpha:0.85] setStroke];
    [way stroke];
    [[r representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:file atomically:YES];
}

// ---- .DS_Store: a small database with one page of records, sorted by file name and code

static void u32(NSMutableData *d, uint32_t v) { v = CFSwapInt32HostToBig(v); [d appendBytes:&v length:4]; }
static void record(NSMutableData *d, NSString *file, const char *code, const char *type, NSData *value) {
    u32(d, (uint32_t)file.length);
    [d appendData:[file dataUsingEncoding:NSUTF16BigEndianStringEncoding]];
    [d appendBytes:code length:4];
    [d appendBytes:type length:4];
    if (strcmp(type, "blob") == 0) u32(d, (uint32_t)value.length);
    [d appendData:value];
}
static NSData *place(uint32_t x, uint32_t y) {
    NSMutableData *d = [NSMutableData data];
    u32(d, x); u32(d, y); u32(d, UINT32_MAX); u32(d, 0xFFFF0000);
    return d;
}
static NSData *plist(NSDictionary *d) { return [NSPropertyListSerialization dataWithPropertyList:d format:NSPropertyListBinaryFormat_v1_0 options:0 error:nil]; }

static NSData *store(NSData *records, uint32_t count) {
    enum { INFO = 2048, PAGE = 4096 };
    NSMutableData *f = [NSMutableData data];
    u32(f, 1);
    [f appendBytes:"Bud1" length:4];
    u32(f, INFO); u32(f, 2048); u32(f, INFO);
    f.length = 4 + 32; // The addresses in the file do not count the first 4 bytes.
    u32(f, 2); u32(f, 0); u32(f, count); u32(f, 1); u32(f, PAGE); // The page of records is block 2.
    f.length = 4 + INFO;
    u32(f, 3); u32(f, 0);
    // Address of each block. The low bits are the size as a power of 2.
    u32(f, INFO | 11); u32(f, 32 | 5); u32(f, PAGE | 12);
    f.length = 4 + INFO + 8 + 256 * 4;
    u32(f, 1);
    [f appendBytes:"\4DSDB" length:5];
    u32(f, 1);
    // Free blocks for each size: 64 to 1024 before the info block, and all sizes from 8192 up.
    for (int bits = 0; bits < 32; bits++) {
        bool empty = (bits >= 6 && bits <= 10) || (bits >= 13 && bits <= 30);
        u32(f, empty);
        if (empty) u32(f, 1u << bits);
    }
    f.length = 4 + PAGE;
    u32(f, 0); u32(f, count);
    [f appendData:records];
    f.length = 4 + PAGE * 2;
    return f;
}

static int layout(NSString *volume) {
    NSString *back = [volume stringByAppendingPathComponent:@".background/background.tiff"];
    AliasHandle alias = NULL;
    if (FSNewAliasFromPath(NULL, back.fileSystemRepresentation, 0, &alias, NULL) != noErr) return 1;
    NSData *old = [NSData dataWithBytes:*alias length:GetAliasSize(alias)];
    NSData *mark = [[NSURL fileURLWithPath:back] bookmarkDataWithOptions:NSURLBookmarkCreationWithoutImplicitSecurityScope includingResourceValuesForKeys:nil relativeToURL:nil error:nil];
    if (!mark) return 1;
    NSMutableData *d = [NSMutableData data], *one = [NSMutableData data];
    NSData *icons = [NSData dataWithBytes:"icnv" length:4];
    u32(one, 1);
    record(d, @".", "bwsp", "blob", plist(@{@"WindowBounds": [NSString stringWithFormat:@"{{200, 160}, {%d, %d}}", W, H], @"ShowSidebar": @NO, @"ContainerShowSidebar": @NO,
        @"ShowToolbar": @NO, @"ShowStatusBar": @NO, @"ShowPathbar": @NO, @"ShowTabView": @NO}));
    record(d, @".", "icvl", "type", icons);
    record(d, @".", "icvp", "blob", plist(@{@"viewOptionsVersion": @1, @"backgroundType": @2, @"backgroundImageAlias": old, @"backgroundColorRed": @1.0, @"backgroundColorGreen": @1.0,
        @"backgroundColorBlue": @1.0, @"arrangeBy": @"none", @"iconSize": @((double)ICON), @"textSize": @13.0, @"gridSpacing": @100.0, @"gridOffsetX": @0.0, @"gridOffsetY": @0.0,
        @"labelOnBottom": @YES, @"showIconPreview": @YES, @"showItemInfo": @NO}));
    record(d, @".", "pBBk", "blob", mark);
    record(d, @".", "vSrn", "long", one);
    record(d, @".", "vstl", "type", icons);
    record(d, @"Applications", "Iloc", "blob", place(RIGHT, ROW));
    record(d, @"Vein.app", "Iloc", "blob", place(LEFT, ROW));
    if (d.length > 4096 - 8) return 1;
    if (![store(d, 8) writeToFile:[volume stringByAppendingPathComponent:@".DS_Store"] atomically:NO]) return 1;
    // Finder flag "has a custom icon": the volume shows .VolumeIcon.icns.
    uint8_t info[32] = {[8] = 4};
    return setxattr(volume.fileSystemRepresentation, "com.apple.FinderInfo", info, sizeof info, 0, 0) != 0;
}

int main(int argc, char **argv) {
    @autoreleasepool {
        if (argc == 4 && !strcmp(argv[1], "picture")) { picture(@(argv[2]), atoi(argv[3])); return 0; }
        if (argc == 3 && !strcmp(argv[1], "layout")) return layout(@(argv[2]));
        return 2;
    }
}
