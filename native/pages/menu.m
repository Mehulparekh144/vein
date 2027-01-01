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

/// `*` stands for any text.
static bool globs(NSString *pattern, NSString *text) {
    NSArray<NSString *> *parts = [pattern componentsSeparatedByString:@"*"];
    NSString *first = parts[0], *last = parts.lastObject;
    if (parts.count == 1) return [text isEqualToString:pattern];
    // `hasPrefix` says no for an empty text.
    if (text.length < first.length + last.length || (first.length && ![text hasPrefix:first]) || (last.length && ![text hasSuffix:last])) return false;
    NSUInteger at = first.length, end = text.length - last.length;
    for (NSUInteger i = 1; i + 1 < parts.count; i++) {
        if (!parts[i].length) continue;
        NSRange r = [text rangeOfString:parts[i] options:NSLiteralSearch range:NSMakeRange(at, end - at)];
        if (!r.length) return false;
        at = NSMaxRange(r);
    }
    return true;
}
/// The kind, the host and the path of an address or a pattern. nil = it has none of them.
static NSArray<NSString *> *split(NSString *url) {
    NSRange kind = [url rangeOfString:@"://"];
    if (!kind.length) return nil;
    NSString *rest = [url substringFromIndex:NSMaxRange(kind)];
    NSUInteger path = [rest rangeOfString:@"/"].location;
    return path == NSNotFound ? nil : @[[url substringToIndex:kind.location], [rest substringToIndex:path], [rest substringFromIndex:path]];
}
static bool fits(NSString *pattern, NSString *url) {
    if ([pattern isEqualToString:@"<all_urls>"]) return true;
    NSArray<NSString *> *p = split(pattern), *u = split([url componentsSeparatedByString:@"#"][0]);
    if (!p || !u || !([p[0] isEqualToString:@"*"] ? on_web(url) : [p[0] isEqualToString:u[0]]) || !globs(p[2], u[2])) return false;
    // A pattern without a port, or with `:*`, takes each port.
    NSString *site = [p[1] hasSuffix:@":*"] ? [p[1] substringToIndex:p[1].length - 2] : p[1], *host = [site rangeOfString:@":\\d+$" options:NSRegularExpressionSearch].length ? u[1] : [u[1] stringByReplacingOccurrencesOfString:@":\\d+$" withString:@"" options:NSRegularExpressionSearch range:NSMakeRange(0, u[1].length)];
    return [site hasPrefix:@"*."] ? [[@"." stringByAppendingString:host] hasSuffix:[site substringFromIndex:1]] : globs(site, host);
}
static bool any_fits(NSArray<NSString *> *patterns, NSString *url) {
    for (NSString *p in patterns) if (fits(p, url)) return true;
    return !patterns.count;
}
static NSString *one_line(NSString *s) { return [[s componentsSeparatedByCharactersInSet:NSCharacterSet.controlCharacterSet] componentsJoinedByString:@" "]; }

/// Adds the lines below `parent`, or without a parent the first ones. `text` = the selected text. `name` stands before each title.
static void add_lines(cef_menu_model_t *m, NSString *who, NSArray<NSDictionary *> *all, NSString *parent, NSString *text, NSString *name) {
    for (NSDictionary *l in all) {
        // CEF has 2,000 numbers for lines.
        if (![l[@"parentId"] isEqual:parent] || g_shown.count > 1500) continue;
        if ([l[@"type"] isEqual:@"separator"]) { line(m); continue; }
        int ident = EXTENSION + (int)g_shown.count;
        [g_shown addObject:@[who, l[@"id"]]];
        NSString *title = [name stringByAppendingString:cut(one_line([l[@"title"] stringByReplacingOccurrencesOfString:@"%s" withString:text]), 75)];
        if ([[all valueForKey:@"parentId"] containsObject:l[@"id"]]) {
            NSData *d = utf16([title stringByReplacingOccurrencesOfString:@"&" withString:@"&&"]);
            cef_string_t t = cstr(d);
            cef_menu_model_t *sub = m->add_sub_menu(m, ident, &t);
            add_lines(sub, who, all, l[@"id"], text, @"");
            REL(sub);
        } else add(m, ident, [l[@"checked"] boolValue] ? [@"✓ " stringByAppendingString:title] : title);
        if (![l[@"enabled"] boolValue]) m->set_enabled(m, ident, 0);
    }
}

/// The lines of each extension for this place. One line stands in the menu itself, after the name of the extension, so it cannot look like a line of Vein. More lines have a menu with that name.
static void add_extensions(cef_browser_t *b, cef_context_menu_params_t *p, cef_menu_model_t *m) {
    g_shown = [NSMutableArray new];
    NSDictionary *all = tab_of(b) ? ext_lines(home_of(b)) : nil;
    if (!all) return;
    int kind = p->get_type_flags(p), type = p->get_media_type(p);
    NSString *media = type == CM_MEDIATYPE_IMAGE ? @"image" : type == CM_MEDIATYPE_VIDEO ? @"video" : type == CM_MEDIATYPE_AUDIO ? @"audio" : nil;
    NSString *text = kind & CM_TYPEFLAG_SELECTION ? cut(take(p->get_selection_text(p)), 75) : @"", *link = take(p->get_unfiltered_link_url(p)), *source = take(p->get_source_url(p)), *frame = take(p->get_frame_url(p)), *page = frame.length ? frame : take(p->get_page_url(p));
    NSMutableSet *here = [NSMutableSet setWithObject:@"all"];
    if (kind & CM_TYPEFLAG_SELECTION) [here addObject:@"selection"];
    if (kind & CM_TYPEFLAG_EDITABLE) [here addObject:@"editable"];
    if (here.count == 1 && !media && !(kind & CM_TYPEFLAG_LINK)) [here addObject:@"page"];
    if (kind & CM_TYPEFLAG_FRAME) [here addObject:@"frame"];
    for (NSString *who in ext_on()) {
        // As in Chrome, `targetUrlPatterns` counts only for a link, a picture and a sound.
        NSArray *own = [all[who] filteredArrayUsingPredicate:[NSPredicate predicateWithBlock:^BOOL(NSDictionary *l, NSDictionary *x) {
            NSArray *at = l[@"contexts"], *targets = l[@"targetUrlPatterns"];
            return any_fits(l[@"documentUrlPatterns"], page) && ([here intersectsSet:[NSSet setWithArray:at]] || (kind & CM_TYPEFLAG_LINK && [at containsObject:@"link"] && any_fits(targets, link)) || (media && [at containsObject:media] && any_fits(targets, source)));
        }]];
        // One extension must not take the place of the others.
        if (own.count > 300) own = [own subarrayWithRange:NSMakeRange(0, 300)];
        NSUInteger first = [[own valueForKey:@"parentId"] indexesOfObjectsPassingTest:^BOOL(NSString *x, NSUInteger i, BOOL *stop) { return !x.length; }].count;
        NSString *name = first ? ext_menu(who) : nil;
        if (!name) continue;
        name = cut(one_line(name), 75);
        line(m);
        if (first == 1) { add_lines(m, who, own, @"", text, [name stringByAppendingString:@": "]); continue; }
        NSData *d = utf16([name stringByReplacingOccurrencesOfString:@"&" withString:@"&&"]);
        cef_string_t t = cstr(d);
        int ident = EXTENSION + (int)g_shown.count;
        [g_shown addObject:@[who, @""]];
        cef_menu_model_t *sub = m->add_sub_menu(m, ident, &t);
        add_lines(sub, who, own, @"", text, @"");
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
    // Chromium changes the text without a key, so `on_key` does not see it.
    if (ident == MENU_ID_PASTE || ident == MENU_ID_PASTE_MATCH_STYLE || (ident >= MENU_ID_SPELLCHECK_SUGGESTION_0 && ident <= MENU_ID_SPELLCHECK_SUGGESTION_LAST)) page_typed(b);
    if (ident == OPEN_LINK || ident == OPEN_BACKGROUND) open_link(b, take(p->get_link_url(p)), ident == OPEN_BACKGROUND);
    else if (ident == COPY_LINK) copy_text(take(p->get_unfiltered_link_url(p)));
    else if (ident == SAVE_IMAGE) h->start_download(h, &image);
    else if (ident == COPY_IMAGE) h->download_image(h, &image, 0, 0, 0, &g_image);
    else if (ident == COPY_IMAGE_ADDRESS) copy_text(source);
    else if (ident == SEARCH) {
        uint64_t from = asker(b);
        if (from & APART) main_front();
        push(EV_SEARCH, from, mine, take(p->get_selection_text(p)));
    }
    else if (ident == SOURCE) push(EV_OPEN, tab, mine, [@"view-source:" stringByAppendingString:take(p->get_page_url(p))]);
    else if (ident == INSPECT) inspect(h, &at);
    // Chromium would load the page of Vein again, not the address that it stands in for.
    else if (ident == MENU_ID_RELOAD && tab) vein_nav(tab, 2);
    else if (ident >= EXTENSION && ident - EXTENSION < (int)g_shown.count) pick_extension(b, f, p, g_shown[ident - EXTENSION]);
    REL(h); REL(p); REL(f); REL(b);
    // Chromium runs its own commands: back, copy, spelling and so on.
    return ident >= MENU_ID_USER_FIRST || (ident == MENU_ID_RELOAD && tab);
}

static cef_context_menu_handler_t g_menu = {.base = BASE(cef_context_menu_handler_t), .on_before_context_menu = on_menu, .on_context_menu_command = on_command};
cef_context_menu_handler_t *CEF_CALLBACK get_menu(cef_client_t *s) { return &g_menu; }
