// Development on this Mac: the servers that run now, their own certificates, and a page that waits for its server.
#import "vein.h"
#include <arpa/inet.h>
#include <libproc.h>

/// Only programs of this Mac answer this name.
bool is_local(NSString *host) {
    struct in_addr a;
    return [@[@"localhost", @"::1"] containsObject:host] || [host hasSuffix:@".localhost"] || (inet_pton(AF_INET, host.UTF8String ?: "", &a) == 1 && ntohl(a.s_addr) >> 24 == 127);
}

/// A development server makes its own certificate. A warning helps nobody there, because nothing leaves this Mac.
int CEF_CALLBACK on_certificate(cef_request_handler_t *s, cef_browser_t *b, cef_errorcode_t code, const cef_string_t *url, cef_sslinfo_t *info, cef_callback_t *cb) {
    bool mine = is_local([NSURL URLWithString:str(url)].host);
    if (mine) cb->cont(cb);
    REL(cb); REL(info); REL(b);
    return mine; // 0 = the warning of Chromium
}

/// The servers of this user that run in a project folder, one "port\tfolder" line for each. It needs about 2 ms.
/// A program that belongs to macOS or to an app runs in `/` or in a system folder. Port 9229 is the debugger of Node.
size_t vein_servers(uint8_t *out, size_t cap) {
    POOL;
    static pid_t pids[8192];
    static struct proc_fdinfo fds[4096];
    NSString *only = testing() ? @(realpath(getenv("VEIN_HOME") ?: "/", NULL) ?: "/") : @"/"; // A test must not show the servers of the user.
    NSMutableDictionary<NSNumber *, NSString *> *all = [NSMutableDictionary new];
    int n = proc_listpids(PROC_UID_ONLY, getuid(), pids, sizeof pids) / (int)sizeof *pids;
    for (int i = 0; i < n; i++) {
        struct proc_vnodepathinfo at;
        if (pids[i] == getpid() || proc_pidinfo(pids[i], PROC_PIDVNODEPATHINFO, 0, &at, sizeof at) != sizeof at) continue;
        NSString *dir = @(at.pvi_cdir.vip_path) ?: @"/";
        bool system = dir.length < 2 || ![dir hasPrefix:only];
        for (NSString *x in @[@"/System", @"/Library", @"/Applications", @"/usr", @"/opt", @"/private/var", [NSHomeDirectory() stringByAppendingString:@"/Library"]])
            system |= [dir hasPrefix:x] && !testing();
        if (system) continue;
        int m = proc_pidinfo(pids[i], PROC_PIDLISTFDS, 0, fds, sizeof fds) / (int)PROC_PIDLISTFD_SIZE;
        for (int k = 0; k < m; k++) {
            struct socket_fdinfo f;
            if (fds[k].proc_fdtype != PROX_FDTYPE_SOCKET || proc_pidfdinfo(pids[i], fds[k].proc_fd, PROC_PIDFDSOCKETINFO, &f, sizeof f) != sizeof f) continue;
            if (f.psi.soi_kind != SOCKINFO_TCP || f.psi.soi_proto.pri_tcp.tcpsi_state != TSI_S_LISTEN) continue;
            int port = ntohs((uint16_t)f.psi.soi_proto.pri_tcp.tcpsi_ini.insi_lport);
            // macOS gives a port from 49152 on to a program that did not ask for a number.
            if (port != 9229 && (port < 49152 || testing())) all[@(port)] = dir.lastPathComponent;
        }
    }
    NSMutableString *text = [NSMutableString new];
    for (NSNumber *port in [all.allKeys sortedArrayUsingSelector:@selector(compare:)]) [text appendFormat:@"%@\t%@\n", port, [all[port] stringByReplacingOccurrencesOfString:@"\n" withString:@" "]];
    NSData *d = [text dataUsingEncoding:NSUTF8StringEncoding];
    if (d.length > cap) return 0;
    memcpy(out, d.bytes, d.length);
    return d.length;
}

// ---- A page of a server that does not run yet

static NSMutableDictionary<NSNumber *, NSURL *> *g_wait; // by CEF identifier

static bool answers(NSURL *url) {
    int s = socket(AF_INET, SOCK_STREAM, 0), t = socket(AF_INET6, SOCK_STREAM, 0);
    in_port_t port = htons(url.port ? url.port.intValue : [url.scheme isEqual:@"https"] ? 443 : 80);
    struct sockaddr_in four = {.sin_family = AF_INET, .sin_port = port, .sin_addr.s_addr = htonl(INADDR_LOOPBACK)};
    struct sockaddr_in6 six = {.sin6_family = AF_INET6, .sin6_port = port, .sin6_addr = in6addr_loopback};
    bool yes = !connect(s, (struct sockaddr *)&four, sizeof four) || !connect(t, (struct sockaddr *)&six, sizeof six);
    close(s); close(t);
    return yes;
}

static void knock(int ident, NSURL *url) {
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC), dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
        bool yes = answers(url);
        dispatch_async(dispatch_get_main_queue(), ^{
            if (g_wait[@(ident)] != url) return; // The tab went to another page, or it closed.
            if (yes) page_again(ident); else knock(ident, url);
        });
    });
}

/// The tab shows that nothing answers at this address. The page opens when the server starts.
void local_wait(int ident, NSURL *url) {
    if (!g_wait) g_wait = [NSMutableDictionary new];
    g_wait[@(ident)] = url;
    knock(ident, url);
}
void local_forget(int ident) { [g_wait removeObjectForKey:@(ident)]; }
