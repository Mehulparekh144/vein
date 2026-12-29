// Reads the list of CEF builds from stdin. Prints the name of a build that is newer than vendor/cef, or an empty line.
#import "../native/update.h"

int main(void) {
    @autoreleasepool {
        NSString *name = newer_cef([NSFileHandle.fileHandleWithStandardInput readDataToEndOfFile], nil);
        if (!name) { fputs("the list of Chromium builds is not readable\n", stderr); return 1; }
        puts(name.UTF8String);
        return 0;
    }
}
