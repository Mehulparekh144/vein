// Reads the list of CEF builds from stdin. Prints the name of a build that is newer than vendor/cef, or an empty line. `newest beta` takes a beta too.
#import "../native/mac/update.h"

int main(int n, char **arg) {
    @autoreleasepool {
        NSString *name = newer_cef([NSFileHandle.fileHandleWithStandardInput readDataToEndOfFile], n > 1 && !strcmp(arg[1], "beta"), nil);
        if (!name) { fputs("the list of Chromium builds is not readable\n", stderr); return 1; }
        puts(name.UTF8String);
        return 0;
    }
}
