// Shared by the native files. Every function runs on the main thread.
// CEF hands each callback one reference per object, so each callback releases what it gets.
#import <AppKit/AppKit.h>
#include "include/capi/cef_browser_capi.h"
#include "include/capi/cef_client_capi.h"

#define REL(p) do { if (p) (p)->base.release(&(p)->base); } while (0)

// The Blood loop has no autorelease pool. Without one here, a closed page never dies.
void *objc_autoreleasePoolPush(void);
void objc_autoreleasePoolPop(void *);
static inline void pool_pop(void **p) { objc_autoreleasePoolPop(*p); }
#define POOL void *pool __attribute__((cleanup(pool_pop), unused)) = objc_autoreleasePoolPush()

// Handlers live for the whole run, so their reference counts do nothing.
static inline void CEF_CALLBACK ref_add(cef_base_ref_counted_t *s) {}
static inline int CEF_CALLBACK ref_no(cef_base_ref_counted_t *s) { return 0; }
static inline int CEF_CALLBACK ref_yes(cef_base_ref_counted_t *s) { return 1; }
#define BASE(T) {sizeof(T), ref_add, ref_no, ref_no, ref_yes}

enum { EV_TITLE = 1, EV_ADDRESS, EV_OPEN, EV_KEY, EV_LOADING, EV_GONE, EV_PICK = 41 };

// Borrows the characters of `d`, which must live as long as the result.
static inline cef_string_t cstr(NSData *d) { return (cef_string_t){(char16_t *)d.bytes, d.length / 2, NULL}; }
static inline NSData *utf16(NSString *s) { return [s dataUsingEncoding:NSUTF16LittleEndianStringEncoding]; }
static inline NSString *str(const cef_string_t *s) {
    return s && s->str ? [NSString stringWithCharacters:(const unichar *)s->str length:s->length] : @"";
}
static inline NSString *utf8(const uint8_t *p, size_t n) {
    return [[NSString alloc] initWithBytes:p length:n encoding:NSUTF8StringEncoding] ?: @"";
}

// app.m
extern NSView *g_host;   // holds the pages
extern CGFloat g_left;   // width of the sidebar
extern bool g_ready;     // Chromium runs
extern __typeof__(&cef_browser_host_create_browser_sync) p_create;
void push(uint32_t kind, uint64_t tab, uint32_t flag, NSString *text);

// page.m
extern int g_live;       // open pages and popups
void layout(void);
void drop_all(void);

// drive.m
void vein_drive(NSWindow *win, double shown);
void vein_background(void);
