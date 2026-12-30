// Which pages play sound. Chromium tells CEF when a page starts, but not when it ends. It also asks macOS to stay awake for each page with sound, and the end of that is the end of the sound.
#import "vein.h"
#import <IOKit/pwr_mgt/IOPMLib.h>
#include "include/capi/cef_audio_handler_capi.h"

@interface Loud : NSObject
@property int ident;
@property uint64_t tab;
@property NSNumber *wake; // the request to macOS, nil = not found yet
@property int age;
@property bool again; // it started again after the last look
@end
@implementation Loud
@end
static NSMutableArray<Loud *> *g_loud;

/// The requests of Vein to macOS to stay awake for sound, the oldest one first.
static NSArray<NSNumber *> *wakes(void) {
    CFDictionaryRef all = NULL;
    if (IOPMCopyAssertionsByProcess(&all) != kIOReturnSuccess || !all) return @[];
    NSArray<NSDictionary *> *own = CFBridgingRelease(all)[@(getpid())];
    own = [own filteredArrayUsingPredicate:[NSPredicate predicateWithFormat:@"AssertName == 'Playing audio'"]];
    return [[own sortedArrayUsingDescriptors:@[[NSSortDescriptor sortDescriptorWithKey:@"AssertStartWhen" ascending:YES]]] valueForKey:@"AssertionId"];
}

/// Looks once each second while a page plays.
// shortcut: two pages that start in the same second can change places, use the media events of the pages when users see that.
static void look(NSTimer *timer) {
    POOL;
    NSArray *now = wakes();
    NSMutableArray *new = [now mutableCopy];
    [new removeObjectsInArray:[g_loud valueForKey:@"wake"]];
    for (Loud *l in g_loud.copy) {
        if (l.wake && ![now containsObject:l.wake] && l.again) l.wake = nil;
        l.again = false;
        if (!l.wake && new.count) { l.wake = new[0]; [new removeObjectAtIndex:0]; }
        // Chromium can need a moment for its request.
        if (l.wake ? [now containsObject:l.wake] : l.age++ < 2) continue;
        [g_loud removeObject:l];
        push(EV_SOUND, l.tab, 0, nil);
    }
    if (!g_loud.count) [timer invalidate];
}

/// 0 = Vein does not take the sound, so the page plays as usual.
static int CEF_CALLBACK on_sound(cef_audio_handler_t *s, cef_browser_t *b, cef_audio_parameters_t *p) {
    POOL;
    int ident = b->get_identifier(b);
    NSUInteger i = [g_loud indexOfObjectPassingTest:^BOOL(Loud *l, NSUInteger k, BOOL *stop) { return l.ident == ident; }];
    if (g_loud.count && i != NSNotFound) { g_loud[i].again = true; g_loud[i].age = 0; REL(b); return 0; }
    if (!g_loud) g_loud = [NSMutableArray new];
    if (!g_loud.count) [NSTimer scheduledTimerWithTimeInterval:1 repeats:YES block:^(NSTimer *t) { look(t); }].tolerance = 0.2;
    Loud *l = [Loud new];
    l.ident = ident;
    l.tab = tab_of(b);
    [g_loud addObject:l];
    push(EV_SOUND, l.tab, 1, nil);
    REL(b);
    return 0;
}
static cef_audio_handler_t g_sound = {.base = BASE(cef_audio_handler_t), .get_audio_parameters = on_sound};
cef_audio_handler_t *CEF_CALLBACK get_sound(cef_client_t *s) { return &g_sound; }
