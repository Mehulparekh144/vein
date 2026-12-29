// The context menu of a page.
#import "vein.h"
#include "include/capi/cef_context_menu_handler_capi.h"
#include "include/capi/cef_image_capi.h"

enum { OPEN_LINK = MENU_ID_USER_FIRST, OPEN_BACKGROUND, COPY_LINK, SAVE_IMAGE, COPY_IMAGE, COPY_IMAGE_ADDRESS, SEARCH, SOURCE, INSPECT };

static void add(cef_menu_model_t *m, int ident, NSString *title) {
    // A single "&" marks a shortcut letter.
    NSData *d = utf16([title stringByReplacingOccurrencesOfString:@"&" withString:@"&&"]);
    cef_string_t t = cstr(d);
    m->add_item(m, ident, &t);
}
static void line(cef_menu_model_t *m) {
    size_t n = m->get_count(m);
    if (n && m->get_type_at(m, n - 1) != MENUITEMTYPE_SEPARATOR) m->add_separator(m);
}
static bool on_web(NSString *url) { return [url hasPrefix:@"http://"] || [url hasPrefix:@"https://"]; }

static void fill(cef_browser_t *b, cef_context_menu_params_t *p, cef_menu_model_t *m) {
    int kind = p->get_type_flags(p), can = p->get_edit_state_flags(p);
    NSMutableArray *words = [NSMutableArray new];
    for (size_t i = 0; i < m->get_count(m); i++)
        if (m->get_command_id_at(m, i) >= MENU_ID_SPELLCHECK_SUGGESTION_0 && m->get_command_id_at(m, i) <= MENU_ID_SPELLCHECK_SUGGESTION_LAST)
            [words addObject:take(m->get_label_at(m, i))];
    m->clear(m);

    if (kind & CM_TYPEFLAG_LINK) {
        if (on_web(take(p->get_link_url(p)))) { add(m, OPEN_LINK, @"Open Link in New Tab"); add(m, OPEN_BACKGROUND, @"Open Link in Background"); }
        add(m, COPY_LINK, @"Copy Link");
        line(m);
    }
    if (p->get_media_type(p) == CM_MEDIATYPE_IMAGE) {
        add(m, SAVE_IMAGE, @"Save Image");
        if (p->has_image_contents(p)) add(m, COPY_IMAGE, @"Copy Image");
        add(m, COPY_IMAGE_ADDRESS, @"Copy Image Address");
        line(m);
    }
    if (kind & CM_TYPEFLAG_EDITABLE) {
        for (NSUInteger i = 0; i < words.count; i++) add(m, MENU_ID_SPELLCHECK_SUGGESTION_0 + (int)i, words[i]);
        if (words.count) add(m, MENU_ID_ADD_TO_DICTIONARY, @"Learn Spelling");
        line(m);
        if (can & CM_EDITFLAG_CAN_UNDO) add(m, MENU_ID_UNDO, @"Undo");
        if (can & CM_EDITFLAG_CAN_REDO) add(m, MENU_ID_REDO, @"Redo");
        line(m);
        if (can & CM_EDITFLAG_CAN_CUT) add(m, MENU_ID_CUT, @"Cut");
    }
    if (can & CM_EDITFLAG_CAN_COPY && kind & (CM_TYPEFLAG_SELECTION | CM_TYPEFLAG_EDITABLE)) add(m, MENU_ID_COPY, @"Copy");
    if (kind & CM_TYPEFLAG_EDITABLE) {
        if (can & CM_EDITFLAG_CAN_PASTE) add(m, MENU_ID_PASTE, @"Paste");
        if (can & CM_EDITFLAG_CAN_PASTE && can & CM_EDITFLAG_CAN_EDIT_RICHLY) add(m, MENU_ID_PASTE_MATCH_STYLE, @"Paste and Match Style");
        if (can & CM_EDITFLAG_CAN_SELECT_ALL) add(m, MENU_ID_SELECT_ALL, @"Select All");
    }
    if (kind & CM_TYPEFLAG_SELECTION) {
        NSString *t = [take(p->get_selection_text(p)) stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
        if (t.length > 24) t = [[t substringToIndex:[t rangeOfComposedCharacterSequenceAtIndex:24].location] stringByAppendingString:@"…"];
        if (t.length) add(m, SEARCH, [NSString stringWithFormat:@"Search for “%@”", [t stringByReplacingOccurrencesOfString:@"\n" withString:@" "]]);
    }
    if (m->get_count(m) == 0) {
        if (b->can_go_back(b)) add(m, MENU_ID_BACK, @"Back");
        if (b->can_go_forward(b)) add(m, MENU_ID_FORWARD, @"Forward");
        add(m, MENU_ID_RELOAD, @"Reload Page");
        line(m);
        if (tab_of(b)) add(m, SOURCE, @"View Page Source");
    }
    line(m);
    add(m, INSPECT, @"Inspect Element");
}
static void CEF_CALLBACK on_menu(cef_context_menu_handler_t *s, cef_browser_t *b, cef_frame_t *f, cef_context_menu_params_t *p, cef_menu_model_t *m) {
    // DevTools makes its own menu.
    if (!p->is_custom_menu(p)) fill(b, p, m);
    REL(m); REL(p); REL(f); REL(b);
}

static void CEF_CALLBACK on_image(cef_download_image_callback_t *s, const cef_string_t *url, int status, cef_image_t *img) {
    int w, h;
    cef_binary_value_t *png = img ? img->get_as_png(img, 1, 1, &w, &h) : NULL;
    NSImage *out = png ? [[NSImage alloc] initWithData:[NSData dataWithBytes:png->get_raw_data(png) length:png->get_size(png)]] : nil;
    if (out) { [NSPasteboard.generalPasteboard clearContents]; [NSPasteboard.generalPasteboard writeObjects:@[out]]; }
    REL(png); REL(img);
}
static cef_download_image_callback_t g_image = {.base = BASE(cef_download_image_callback_t), .on_download_image_finished = on_image};

static int CEF_CALLBACK on_command(cef_context_menu_handler_t *s, cef_browser_t *b, cef_frame_t *f, cef_context_menu_params_t *p, int ident, cef_event_flags_t mods) {
    cef_browser_host_t *h = b->get_host(b);
    uint64_t tab = tab_of(b);
    uint32_t mine = is_private(b) ? FROM_PRIVATE : 0;
    NSString *source = take(p->get_source_url(p));
    NSData *d = utf16(source);
    cef_string_t image = cstr(d);
    cef_point_t at = {p->get_xcoord(p), p->get_ycoord(p)};
    if (ident == OPEN_LINK || ident == OPEN_BACKGROUND) push(EV_OPEN, tab, mine | (ident == OPEN_BACKGROUND), take(p->get_link_url(p)));
    else if (ident == COPY_LINK) copy_text(take(p->get_unfiltered_link_url(p)));
    else if (ident == SAVE_IMAGE) h->start_download(h, &image);
    else if (ident == COPY_IMAGE) h->download_image(h, &image, 0, 0, 0, &g_image);
    else if (ident == COPY_IMAGE_ADDRESS) copy_text(source);
    else if (ident == SEARCH) push(EV_SEARCH, tab, mine, take(p->get_selection_text(p)));
    else if (ident == SOURCE) push(EV_OPEN, tab, mine, [@"view-source:" stringByAppendingString:take(p->get_page_url(p))]);
    else if (ident == INSPECT) inspect(h, &at);
    REL(h); REL(p); REL(f); REL(b);
    // Chromium runs its own commands: back, copy, spelling and so on.
    return ident >= MENU_ID_USER_FIRST;
}

static cef_context_menu_handler_t g_menu = {.base = BASE(cef_context_menu_handler_t), .on_before_context_menu = on_menu, .on_context_menu_command = on_command};
cef_context_menu_handler_t *CEF_CALLBACK get_menu(cef_client_t *s) { return &g_menu; }
