// The context menu of a page.
#import "vein.h"
#include "include/capi/cef_context_menu_handler_capi.h"
#include "include/capi/cef_image_capi.h"

enum { OPEN_LINK = MENU_ID_USER_FIRST, OPEN_BACKGROUND, COPY_LINK, SAVE_IMAGE, COPY_IMAGE, COPY_IMAGE_ADDRESS, SEARCH, SOURCE, INSPECT, EXTENSION };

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

// ---- The lines of the extensions

static NSMutableArray<NSArray *> *g_shown; // the extension and the line of each number from EXTENSION on

/// `*` in the pattern stands for any text. This takes some sites too many, and then only a line shows that does nothing there.
static bool fits(NSString *pattern, NSString *url) {
    if ([pattern isEqualToString:@"<all_urls>"]) return true;
    NSArray<NSString *> *parts = [[pattern stringByReplacingOccurrencesOfString:@"://*." withString:@"://*"] componentsSeparatedByString:@"*"];
    if (![url hasPrefix:parts[0]] || ![url hasSuffix:parts.lastObject]) return false;
    NSUInteger at = 0;
    for (NSString *s in parts) {
        if (!s.length) continue;
        NSRange r = [url rangeOfString:s options:0 range:NSMakeRange(at, url.length - at)];
        if (!r.length) return false;
        at = NSMaxRange(r);
    }
    return true;
}
static bool any_fits(NSArray<NSString *> *patterns, NSString *url) {
    for (NSString *p in patterns) if (fits(p, url)) return true;
    return !patterns.count;
}

/// Adds the lines below `parent`, or without a parent the first ones. `text` = the selected text.
static void add_lines(cef_menu_model_t *m, NSString *who, NSArray<NSDictionary *> *all, NSString *parent, NSString *text) {
    for (NSDictionary *l in all) {
        // CEF has 2,000 numbers for lines.
        if (![l[@"parent"] isEqual:parent] || g_shown.count > 1500) continue;
        if ([l[@"type"] isEqual:@"separator"]) { line(m); continue; }
        int ident = EXTENSION + (int)g_shown.count;
        [g_shown addObject:@[who, l[@"id"]]];
        NSString *title = [l[@"title"] stringByReplacingOccurrencesOfString:@"%s" withString:text];
        if (title.length > 75) title = [[title substringToIndex:[title rangeOfComposedCharacterSequenceAtIndex:75].location] stringByAppendingString:@"…"];
        if ([[all valueForKey:@"parent"] containsObject:l[@"id"]]) {
            NSData *d = utf16([title stringByReplacingOccurrencesOfString:@"&" withString:@"&&"]);
            cef_string_t t = cstr(d);
            cef_menu_model_t *sub = m->add_sub_menu(m, ident, &t);
            add_lines(sub, who, all, l[@"id"], text);
            REL(sub);
        } else add(m, ident, [l[@"checked"] boolValue] ? [@"✓ " stringByAppendingString:title] : title);
        if ([l[@"off"] boolValue]) m->set_enabled(m, ident, 0);
    }
}

/// The lines of each extension for this place. One line stands in the menu itself, and more lines have a menu with the name of the extension, as in Chrome.
static void add_extensions(cef_browser_t *b, cef_context_menu_params_t *p, cef_menu_model_t *m) {
    g_shown = [NSMutableArray new];
    NSDictionary *all = tab_of(b) ? ext_lines(home_of(b)) : nil;
    if (!all) return;
    int kind = p->get_type_flags(p), media = p->get_media_type(p);
    NSString *text = kind & CM_TYPEFLAG_SELECTION ? take(p->get_selection_text(p)) : @"", *link = take(p->get_unfiltered_link_url(p)), *source = take(p->get_source_url(p)), *page = take(p->get_page_url(p));
    NSMutableSet *here = [NSMutableSet setWithObject:@"all"];
    if (kind & CM_TYPEFLAG_LINK) [here addObject:@"link"];
    if (kind & CM_TYPEFLAG_SELECTION) [here addObject:@"selection"];
    if (kind & CM_TYPEFLAG_EDITABLE) [here addObject:@"editable"];
    if (media == CM_MEDIATYPE_IMAGE) [here addObject:@"image"];
    if (media == CM_MEDIATYPE_VIDEO) [here addObject:@"video"];
    if (media == CM_MEDIATYPE_AUDIO) [here addObject:@"audio"];
    if (here.count == 1) [here addObject:@"page"];
    if (kind & CM_TYPEFLAG_FRAME) [here addObject:@"frame"];
    for (NSString *who in ext_on()) {
        NSArray *own = [all[who] filteredArrayUsingPredicate:[NSPredicate predicateWithBlock:^BOOL(NSDictionary *l, NSDictionary *x) {
            return [here intersectsSet:[NSSet setWithArray:l[@"contexts"]]] && any_fits(l[@"sites"], page) && any_fits(l[@"targets"], link.length ? link : source);
        }]];
        NSUInteger first = [[own valueForKey:@"parent"] indexesOfObjectsPassingTest:^BOOL(NSString *x, NSUInteger i, BOOL *stop) { return !x.length; }].count;
        if (!first) continue;
        line(m);
        if (first == 1) { add_lines(m, who, own, @"", text); continue; }
        NSData *d = utf16([ext_name(who) stringByReplacingOccurrencesOfString:@"&" withString:@"&&"]);
        cef_string_t t = cstr(d);
        int ident = EXTENSION + (int)g_shown.count;
        [g_shown addObject:@[who, @""]];
        cef_menu_model_t *sub = m->add_sub_menu(m, ident, &t);
        add_lines(sub, who, own, @"", text);
        REL(sub);
    }
}

static void pick_extension(cef_browser_t *b, cef_frame_t *f, cef_context_menu_params_t *p, NSArray *line) {
    int kind = p->get_type_flags(p), media = p->get_media_type(p);
    NSMutableDictionary *info = [@{@"pageUrl": take(p->get_page_url(p)), @"editable": kind & CM_TYPEFLAG_EDITABLE ? @YES : @NO} mutableCopy];
    if (f->is_main(f)) info[@"frameId"] = @0; else info[@"frameUrl"] = take(p->get_frame_url(p));
    if (kind & CM_TYPEFLAG_LINK) info[@"linkUrl"] = take(p->get_unfiltered_link_url(p));
    if (kind & CM_TYPEFLAG_SELECTION) info[@"selectionText"] = take(p->get_selection_text(p));
    if (media == CM_MEDIATYPE_IMAGE || media == CM_MEDIATYPE_VIDEO || media == CM_MEDIATYPE_AUDIO) {
        info[@"mediaType"] = media == CM_MEDIATYPE_IMAGE ? @"image" : media == CM_MEDIATYPE_VIDEO ? @"video" : @"audio";
        info[@"srcUrl"] = take(p->get_source_url(p));
    }
    ext_picked(home_of(b), @[line[0], line[1], @(tab_of(b)), info]);
}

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
    add_extensions(b, p, m);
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
    if (ident == OPEN_LINK || ident == OPEN_BACKGROUND) open_link(b, take(p->get_link_url(p)), ident == OPEN_BACKGROUND);
    else if (ident == COPY_LINK) copy_text(take(p->get_unfiltered_link_url(p)));
    else if (ident == SAVE_IMAGE) h->start_download(h, &image);
    else if (ident == COPY_IMAGE) h->download_image(h, &image, 0, 0, 0, &g_image);
    else if (ident == COPY_IMAGE_ADDRESS) copy_text(source);
    else if (ident == SEARCH) push(EV_SEARCH, asker(b), mine, take(p->get_selection_text(p)));
    else if (ident == SOURCE) push(EV_OPEN, tab, mine, [@"view-source:" stringByAppendingString:take(p->get_page_url(p))]);
    else if (ident == INSPECT) inspect(h, &at);
    else if (ident >= EXTENSION && ident - EXTENSION < (int)g_shown.count) pick_extension(b, f, p, g_shown[ident - EXTENSION]);
    REL(h); REL(p); REL(f); REL(b);
    // Chromium runs its own commands: back, copy, spelling and so on.
    return ident >= MENU_ID_USER_FIRST;
}

static cef_context_menu_handler_t g_menu = {.base = BASE(cef_context_menu_handler_t), .on_before_context_menu = on_menu, .on_context_menu_command = on_command};
cef_context_menu_handler_t *CEF_CALLBACK get_menu(cef_client_t *s) { return &g_menu; }
