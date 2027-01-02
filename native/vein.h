// Shared by the native files. Every function runs on the main thread.
// CEF hands each callback one reference per object, so each callback releases what it gets.
#import <AppKit/AppKit.h>
#include "include/capi/cef_browser_capi.h"
#include "include/capi/cef_client_capi.h"
#include "include/capi/cef_navigation_entry_capi.h"

#define ADD(p) (p)->base.add_ref(&(p)->base)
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

enum { EV_TITLE = 1, EV_ADDRESS, EV_OPEN, EV_KEY, EV_LOADING, EV_GONE, EV_LOOK, EV_ICON, EV_PROGRESS = 20, EV_LINK, EV_FOUND, EV_ZOOM, EV_SEARCH, EV_ACTION = 40, EV_PICK, EV_URL, EV_CHORD, EV_UPDATE, EV_FULL, EV_SWITCH, EV_FOCUS, EV_HOME, EV_SURE, EV_CHROME, EV_EXT, EV_SERVE, EV_SLEPT, EV_MEMORY, EV_REPORT, EV_LEAVE };
enum { FROM_PRIVATE = 2 }; // EV_OPEN and EV_SEARCH. EV_OPEN also has 1 = in the background, and from bit 2 the CEF identifier of a page that waits for `vein_adopt`.
// EV_LOADING: 1 = loads, 2 = can go back, 4 = can go forward. EV_PROGRESS: 0 to 100. EV_LINK: the address under the mouse.
// EV_FOUND: number of the result on screen, the text is the total. EV_ZOOM: percent. EV_SEARCH: the selected text. EV_UPDATE: the line about an update, 1 = a short notice.
// EV_ADDRESS: 1 = the site did not open, 2 = the certificate proves the site. EV_FULL: the page fills the screen, 1 = it holds the mouse. EV_SWITCH: the user let go of the keys, 1 = pressed Escape. EV_FOCUS: the user went to the page beside the active one. EV_HOME: a profile is ready. EV_SURE: the user said yes to `vein_sure`. EV_CHROME: the file of `vein_import` is ready. EV_EXT: 1 = the profile in place of the tab has a new extension, "id\tname\tpopup page\toptions page". 2 = the user removed the one with this id. 3 = the same as 1 for a new version. 4 = time to look for new versions. 5 = the one with this id is off now. 6 = it stopped its removal, so it goes from all profiles. 7 = it is on now. 8 = its removal starts. 9 = the user pressed a shortcut, "id\tcommand". 0 = the text tells the problem. EV_SLEPT: `vein_rest` closed the page, and the tab stays. EV_MEMORY: memory is short, so pages without use for `flag` seconds can go. EV_REPORT: the server has the report. EV_LEAVE: the user answered about a page of `vein_leave`: 0 = it stays, 1 = its text can go. EV_SERVE: question number `flag` of an extension of the profile in place of the tab, as JSON.

extern __typeof__(&cef_string_userfree_utf16_free) p_free;
// Borrows the characters of `d`, which must live as long as the result.
static inline cef_string_t cstr(NSData *d) { return (cef_string_t){(char16_t *)d.bytes, d.length / 2, NULL}; }
static inline NSData *utf16(NSString *s) { return [s dataUsingEncoding:NSUTF16LittleEndianStringEncoding]; }
static inline NSString *str(const cef_string_t *s) {
    return s && s->str ? [NSString stringWithCharacters:(const unichar *)s->str length:s->length] : @"";
}
/// Frees a string that CEF gave away.
static inline NSString *take(cef_string_userfree_t s) {
    NSString *out = str(s);
    if (s) p_free(s);
    return out;
}
static inline NSString *utf8(const uint8_t *p, size_t n) {
    return [[NSString alloc] initWithBytes:p length:n encoding:NSUTF8StringEncoding] ?: @"";
}

// app.m
extern NSView *g_host;   // holds the pages
extern NSString *g_root; // the folder of all profiles. It can be a link to another disk, so nothing else of Vein is beside it.
extern NSString *g_library; // the folder of Vein in the Library
extern CGFloat g_left;   // width of the sidebar
extern bool g_ready;     // Chromium runs
extern __typeof__(&cef_browser_host_create_browser_sync) p_create;
extern __typeof__(&cef_request_context_create_context) p_context;
extern __typeof__(&cef_string_list_value) p_list_value;
extern __typeof__(&cef_string_list_alloc) p_list_new;
extern __typeof__(&cef_string_list_append) p_list_add;
extern __typeof__(&cef_string_list_free) p_list_free;
void push(uint32_t kind, uint64_t tab, uint32_t flag, NSString *text);
void copy_text(NSString *text);
void sure(NSString *text, void (^yes)(void));
bool testing(void);
void quiet_forms(cef_request_context_t *c);
bool chord_asks(NSEvent *e); // true = a shortcut of Vein that the page gets first
void chord_unused(NSEvent *e, bool old);
void drop_homes(void);

// chrome.m and arc.m
NSString *page_url(id url); // nil = not a page of the web
/// The favorites (`space` = "") and the spaces of Arc: `dir` (folder of the profile), `space` and `links`. `root` = the folder of Arc.
NSArray<NSDictionary *> *arc_spaces(NSString *root);

// look.m
/// The corner of the window minus the space around the page, so both corners have the same center. macOS 26 makes a window with a toolbar 26 pt round.
static inline CGFloat page_radius(void) { if (@available(macOS 26, *)) return 18; return 12; }
uint32_t vein_look(void);
uint64_t vein_when(uint64_t ns, uint8_t *out, size_t n); // "Yesterday", or the time when it is today
void icon_dir(NSString *dir);
bool save_icon(CGImageRef in, NSString *path);
void CEF_CALLBACK on_icons(cef_display_handler_t *s, cef_browser_t *b, cef_string_list_t list);

// page.m
extern int g_live;       // open pages and popups
void layout(void);
void slide(float seconds); // `layout` with motion
void place_pages(void);           // gives the pages on screen their size in the container
void sheets_shown(void);          // opens the sheets that waited, if the user does not type at another place
cef_browser_host_t *host_under(NSView *v); // the page that has this view, same rules as `host_of`
void drop_all(void);
uint64_t tab_of(cef_browser_t *b);
bool is_private(cef_browser_t *b); // true for its popups too
bool is_hidden(cef_browser_t *b);
bool is_shown(uint64_t tab); // the active tab, not the one beside it
bool stays_awake(cef_browser_t *b); // The page has changes in a form, so `vein_rest` ends. False = the user closes or leaves the page.
void page_answers(int ident, bool leaves); // the user answered about the page
void page_typed(cef_browser_t *b); // The page has text of the user now.
bool is_leaving(cef_browser_t *b); // a change waits for the page to go
NSWindow *window_of(cef_browser_t *b); // nil when the page closes
void tell_user(cef_browser_t *b, bool mouse); // The page fills the screen, or it holds the mouse. The user must know how that ends.
bool is_gone(cef_browser_t *b);    // The tab is closed. Its page can still wait for a download, and nobody answers its questions.
void vein_drop(uint64_t tab);
void load_page(cef_browser_t *b, NSString *url);
NSString *without_user(NSString *url);
void open_link(cef_browser_t *b, NSString *url, bool back); // in a new tab
void page_unused(int ident); // the address of the page is only a file
void page_again(int ident); // loads the page again
void page_done(int ident); // closes a page that waited for its downloads
cef_browser_host_t *host_of(uint64_t tab); // NULL when the tab has no page. The caller releases it.

bool context_of(uint64_t home, cef_request_context_t **out); // the place for the data of a page: NULL = the first profile. False = not ready.
bool running_home(uint64_t home, cef_request_context_t **out); // as `context_of`, but starts nothing. False = the profile does not run.
int32_t vein_runs(uint64_t home); // 1 = `running_home` is true
uint64_t home_of(cef_browser_t *b);
cef_browser_t *popup_page(NSView *in, NSString *url, uint64_t home); // a page without a tab. NULL = its profile is not ready.

// crx.m
NSData *crx_archive(NSData *file, NSString *ident, NSData **key);
NSString *id_of(NSData *key);
NSDictionary *ext_unpack(NSData *zip, NSData *key, NSString *dir);
NSString *ext_text(NSString *dir, NSDictionary *m, NSString *what);
NSArray<NSString *> *ext_powers(NSDictionary *m);
NSDictionary<NSString *, NSString *> *ext_keys(NSDictionary *m);

// A page outside the tabs, in place of a tab. With APART: the CEF identifier of a page in the window of a web app. In EV_OPEN and EV_SEARCH: the profile of the page that asked.
#define APART (1ull << 63)
uint64_t asker(cef_browser_t *b); // for EV_OPEN and EV_SEARCH
uint64_t webapp_of(cef_browser_t *b); // 0 = not in the window of a web app
uint64_t webapp_in(NSWindow *w);      // the same for the page in this window
NSWindow *webapp_window(NSString *bundle); // of the app that is open, or nil
NSWindow *webapp_page(NSString *url, NSString *scope, NSString *bundle, uint64_t home); // nil = its profile is not ready
void vein_nav(uint64_t tab, uint32_t what);

// webapp.m
void webapps_go(void);
bool webapp_open(NSURL *bundle);
bool webapp_run(NSWindow *w, NSString *action, bool only_ask);

// install.m
void install_forget(int ident);

// ext.m
void ext_hook(cef_browser_t *b);
void ext_end(void);
void ext_off(uint64_t home); // all of this profile
NSImage *ext_icon(NSString *ident); // 16 points, for a menu
void ext_start(void);
NSString *ext_command(NSString *chord);
NSArray<NSString *> *ext_on(void);
NSString *ext_menu(NSString *ident);
int CEF_CALLBACK on_console(cef_display_handler_t *s, cef_browser_t *b, cef_log_severity_t level, const cef_string_t *text, const cef_string_t *source, int line);

// serve.m
#define HELPER @"hdfkocfkpnncbooajhgojbklmmocjice" // the id of the extension in assets/helper
NSString *helper_dir(void);
void tabs_file(NSString *dir);
bool serve(cef_browser_t *b, NSString *text);
void serve_forget(cef_browser_t *b);
bool serve_again(cef_browser_t *b);
bool serve_moves(cef_browser_t *b, NSString *url); // true = the helper must not go there
void stir(void);
NSDictionary<NSString *, NSArray<NSDictionary *> *> *ext_lines(uint64_t home);
void ext_picked(uint64_t home, NSArray *what);
void ext_forget(uint64_t home, NSString *ident);

// popup.m
int CEF_CALLBACK on_size(cef_display_handler_t *s, cef_browser_t *b, const cef_size_t *to);
void popup_gone(int ident);
void popup_drop(void);
bool popup_open(void);
bool popup_ends(NSEvent *e);
void popup_opens(int ident);
void popup_asks(NSString *name);
int32_t vein_typing(void); // 1 = a tab has the keyboard, 2 = the popup of an extension, 0 = the Blood UI

// tools.m
enum { EV_MUTE = 28 }; // 1 = the page has no sound
cef_find_handler_t *CEF_CALLBACK get_find(cef_client_t *s);
void vein_zoom(uint64_t tab, uint32_t what);
void vein_print(uint64_t tab);
void vein_devtools(uint64_t tab);
void vein_mute(uint64_t tab);
void vein_pip(uint64_t tab);
void inspect(cef_browser_host_t *h, const cef_point_t *at); // opens DevTools, `at` can be NULL

// sound.m
enum { EV_SOUND = 30 }; // 1 = the page plays sound, 0 = it stopped
cef_audio_handler_t *CEF_CALLBACK get_sound(cef_client_t *s);

// download.m
// The id of the download in place of the tab. 0 = runs, 1 = paused, 2 = done, 3 = cancelled, 4 = failed. "received\ttotal\tpath", and "\t1" for a private page.
enum { EV_DOWNLOAD = 25 };
cef_download_handler_t *CEF_CALLBACK get_down(cef_client_t *s);
bool downloads_run(int page); // page 0 = any page

// fail.m
void CEF_CALLBACK on_error(cef_load_handler_t *s, cef_browser_t *b, cef_frame_t *f, cef_errorcode_t code, const cef_string_t *text, const cef_string_t *url);
void CEF_CALLBACK on_crash(cef_request_handler_t *s, cef_browser_t *b, cef_termination_status_t status, int code, const cef_string_t *text);
void fail_fill(cef_browser_t *b);
NSString *stopped_page(NSString *name, NSString *url); // the address of the page for a tab that `vein_hold` keeps closed
NSString *stands_for(NSString *page); // the address that this page of Vein stands in for, or nil when it is another page

// local.m
bool is_local(NSString *host);
int CEF_CALLBACK on_certificate(cef_request_handler_t *s, cef_browser_t *b, cef_errorcode_t code, const cef_string_t *url, cef_sslinfo_t *info, cef_callback_t *cb);
void local_wait(int ident, NSURL *url);
void local_forget(int ident);

// sheet.m
NSString *cut(NSString *s, NSUInteger n);
int CEF_CALLBACK on_sign_in(cef_request_handler_t *s, cef_browser_t *b, const cef_string_t *origin, int proxy, const cef_string_t *host, int port,
                            const cef_string_t *realm, const cef_string_t *scheme, cef_auth_callback_t *cb);
cef_jsdialog_handler_t *CEF_CALLBACK get_dialog(cef_client_t *s);
void wake(NSButton *b); // enables the button after half a second without a click
void sheet_show(cef_browser_t *b, NSAlert *a, void (^done)(bool ok)); // `done` gets false when the page goes away
void leave_ask(cef_browser_t *b, bool reload, void (^done)(bool ok)); // "Leave this page?"
void sheet_drop(int page);
void sheet_forget(int page);
void sheet_shown(int page); // its tab is on the screen now
void keys_cut(void);  // a page closed the place where the user types
bool keys_rest(void); // The user types in the popup of an extension, or did a moment ago in a place that is gone. No page gets the keyboard or a sheet.
bool sheet_waits(int page); // its dialog waits until its tab is on the screen
bool ask_app(cef_browser_t *b, NSString *address, bool click); // true = the address is for another app

// block.m
enum { EV_BLOCKED = 29 }; // how many requests of the page Vein stopped
enum { STOPPED, PAGE_ASKED, PAGE_HERE };
void page_blocked(int ident, int what); // in page.m
struct _cef_resource_request_handler_t *CEF_CALLBACK on_request(cef_request_handler_t *s, cef_browser_t *b, cef_frame_t *f, cef_request_t *r,
        int navigation, int download, const cef_string_t *from, int *stop);

// ask.m
// The number of the question is the flag. EV_ASK: "kind\torigin". EV_ASK_GONE: the page went away before the answer.
enum { EV_ASK = 26, EV_ASK_GONE };
cef_permission_handler_t *CEF_CALLBACK get_ask(cef_client_t *s);
void asks_drop(int page);

// pointer.m
void pointer_page(cef_frame_t *f);
bool pointer_ask(cef_browser_t *b, NSString *text);
bool pointer_moves(NSEvent *e);
bool pointer_escape(void);
void pointer_check(void); // frees the mouse when its page is not in front
void pointer_forget(int page);

// menu.m
cef_context_menu_handler_t *CEF_CALLBACK get_menu(cef_client_t *s);

// shell.m
void main_front(void); // A link opens a tab: the main window can be hidden, in the Dock or behind other windows.
void menu_bar(void);
bool menu_has(NSString *chord);
void window_rules(NSWindow *win, NSString *file);

// update.m
void watch_updates(void);

// report.m
void report_crash(void);
NSData *picture_of(NSArray<NSWindow *> *windows, bool small);

// drive.m
void vein_drive(NSWindow *win, double shown);
void vein_background(void);
