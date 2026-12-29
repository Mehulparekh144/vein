// The Chromium child process (renderer, GPU, network). The sandbox starts before the framework loads.
#include <dlfcn.h>
#include <libgen.h>
#include <mach-o/dyld.h>
#include <stdio.h>
#include "include/capi/cef_app_capi.h"
#include "include/cef_api_hash.h"
#include "include/cef_sandbox_mac.h"

#define FW "%s/../../../Chromium Embedded Framework.framework/"

int main(int argc, char **argv) {
    char exe[4096], path[8192];
    uint32_t n = sizeof exe;
    if (_NSGetExecutablePath(exe, &n) != 0) return 1;
    char *dir = dirname(exe);
    snprintf(path, sizeof path, FW "Libraries/libcef_sandbox.dylib", dir);
    void *box = dlopen(path, RTLD_LAZY | RTLD_LOCAL | RTLD_FIRST);
    __typeof__(&cef_sandbox_initialize) start = box ? dlsym(box, "cef_sandbox_initialize") : NULL;
    // Without a sandbox a bad page can reach the user's files, so stop here.
    if (!start || !start(argc, argv)) { fprintf(stderr, "vein helper: no sandbox\n"); return 1; }
    snprintf(path, sizeof path, FW "Chromium Embedded Framework", dir);
    void *lib = dlopen(path, RTLD_LAZY | RTLD_LOCAL | RTLD_FIRST);
    __typeof__(&cef_api_hash) hash = lib ? dlsym(lib, "cef_api_hash") : NULL;
    __typeof__(&cef_execute_process) run = lib ? dlsym(lib, "cef_execute_process") : NULL;
    if (!hash || !run) { fprintf(stderr, "vein helper: %s\n", dlerror()); return 1; }
    hash(CEF_API_VERSION, 0);
    cef_main_args_t args = {argc, argv};
    return run(&args, NULL, NULL);
}
