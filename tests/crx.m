// Runs the code of native/extensions/crx.m for tests/crx.mjs: crx FILE ID FOLDER. It prints the name, the words for the user and the manifest as JSON.
#import "../native/vein.h"
__typeof__(&cef_string_userfree_utf16_free) p_free;

int main(int n, char **a) {
    @autoreleasepool {
        NSData *key, *zip = crx_archive([NSData dataWithContentsOfFile:@(a[1])], @(a[2]), &key);
        if (!zip) { printf("not signed"); return 0; }
        NSString *dir = @(a[3]);
        NSDictionary *m = ext_unpack(zip, key, dir);
        if (!m) { printf("not usable"); return 0; }
        NSData *out = [NSJSONSerialization dataWithJSONObject:@{@"name": ext_text(dir, m, @"name"), @"can": ext_powers(m), @"keys": ext_keys(m), @"manifest": m} options:0 error:nil];
        fwrite(out.bytes, 1, out.length, stdout);
    }
}
