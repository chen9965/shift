// SPDX-License-Identifier: MIT
// An unprivileged, write-only Landlock policy for Shift's isolated tools.
// This is not a VM. Reads, network and metadata-only operations are not confined.
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <linux/landlock.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/prctl.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <unistd.h>

#ifndef LANDLOCK_ACCESS_FS_TRUNCATE
#error Requires Linux UAPI headers with Landlock ABI 3 or newer
#endif

static _Noreturn void deny(const char *why) {
    fprintf(stderr, "Shift write guard: %s. Command not started.\n", why);
    exit(125);
}

static int directory(const char *name, bool private_dir) {
    int fd = open(name, O_PATH | O_DIRECTORY | O_CLOEXEC | O_NOFOLLOW);
    struct stat st;
    if (fd < 0 || fstat(fd, &st) || !S_ISDIR(st.st_mode))
        deny("unavailable directory");
    if (private_dir && (st.st_uid != geteuid() || (st.st_mode & 077) != 0))
        deny("scratch directory is not private");
    return fd;
}

static void allow(int policy, int fd, uint64_t rights) {
    const struct landlock_path_beneath_attr rule = {
        .allowed_access = rights, .parent_fd = fd
    };
    if (syscall(SYS_landlock_add_rule, policy, LANDLOCK_RULE_PATH_BENEATH, &rule, 0))
        deny("cannot register path");
    close(fd);
}

static bool inside(const char *base, const char *child) {
    size_t n = strlen(base);
    return !strcmp(base, "/") ||
        (!strncmp(base, child, n) && (!child[n] || child[n] == '/'));
}

int main(int argc, char **argv) {
    // MODE, original directory, private scratch directory, --, unchanged program and arguments
    if (argc < 6 || strcmp(argv[4], "--") || !argv[5][0] ||
        (strcmp(argv[1], "isolated") && strcmp(argv[1], "verify")))
        deny("invalid arguments");
    const bool writing = !strcmp(argv[1], "isolated");
    char *origin = realpath(argv[2], NULL);
    char *scratch = realpath(argv[3], NULL);
    char *cwd = getcwd(NULL, 0);
    if (!origin || !scratch || !cwd || strcmp(origin, argv[2]) || strcmp(scratch, argv[3]) ||
        (writing && inside(cwd, origin)) || inside(origin, scratch) ||
        inside(scratch, origin) || inside(scratch, cwd) || inside(cwd, scratch))
        deny("overlapping or noncanonical directories");

    if (syscall(SYS_landlock_create_ruleset, NULL, 0, LANDLOCK_CREATE_RULESET_VERSION) < 3)
        deny("Landlock ABI 3 or newer is required");
    const uint64_t file = LANDLOCK_ACCESS_FS_WRITE_FILE | LANDLOCK_ACCESS_FS_TRUNCATE;
    const uint64_t tree = file | LANDLOCK_ACCESS_FS_REMOVE_DIR | LANDLOCK_ACCESS_FS_REMOVE_FILE |
        LANDLOCK_ACCESS_FS_MAKE_DIR | LANDLOCK_ACCESS_FS_MAKE_REG | LANDLOCK_ACCESS_FS_MAKE_SYM |
        LANDLOCK_ACCESS_FS_MAKE_SOCK | LANDLOCK_ACCESS_FS_MAKE_FIFO | LANDLOCK_ACCESS_FS_REFER;
    const struct landlock_ruleset_attr attr = {
        .handled_access_fs = tree | LANDLOCK_ACCESS_FS_MAKE_CHAR | LANDLOCK_ACCESS_FS_MAKE_BLOCK
    };
    int policy = (int)syscall(SYS_landlock_create_ruleset, &attr, sizeof(attr), 0);
    if (policy < 0) deny("cannot create ruleset");
    if (writing) allow(policy, directory(".", false), tree);
    allow(policy, directory(scratch, true), tree);
    int nullfd = open("/dev/null", O_PATH | O_NOFOLLOW | O_CLOEXEC);
    struct stat device;
    if (nullfd < 0 || fstat(nullfd, &device) || !S_ISCHR(device.st_mode))
        deny("cannot open null device");
    allow(policy, nullfd, file);
    free(origin);
    free(scratch);
    free(cwd);
    if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) ||
        syscall(SYS_landlock_restrict_self, policy, 0))
        deny("cannot enforce ruleset");
    close(policy);
    execvp(argv[5], argv+5);
    int status = errno == ENOENT ? 127 : 126;
    fputs("Shift write guard: cannot start requested executable.\n", stderr);
    return status;
}
