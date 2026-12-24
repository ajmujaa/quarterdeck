#!/usr/bin/env python3
"""stoptree.py <pid>: end a process and everything it started, and print the ids that were running, one per line. For `qtdeck cycle --stop`.

It follows parent to child, not the process group: a cycle started from a terminal or a script shares its group with whoever started it. The
children are frozen first, so none can start a new one between the look and the stop. Then all get TERM, which runs the duties' own clean-up
(worktree, lock). What is still there after 10 seconds is killed, programs first, so a shell that waits for one can still clean up.
"""
import os
import signal
import subprocess
import sys
import time


def table():
    out = {}
    for line in subprocess.run(["ps", "-A", "-o", "pid=,ppid=,stat=,comm="], capture_output=True, text=True).stdout.splitlines():
        pid, ppid, stat, comm = (line.split(None, 3) + [""])[:4]
        if not stat.startswith("Z"):
            out[int(pid)] = (int(ppid), os.path.basename(comm.strip()).lstrip("-"))
    return out


def family(known, t):
    """The known ids that are still running, and all they started."""
    got = {p for p in known if p in t}
    while True:
        more = {p for p, (pp, _) in t.items() if pp in got and p not in got}
        if not more:
            return got
        got |= more


def send(pids, sig):
    for p in pids:
        try:
            os.kill(p, sig)
        except OSError:
            pass


def stop(root, grace=10):
    known, frozen = {root}, set()
    while True:
        known |= family(known, table())
        new = known - frozen - {root}        # not the root: a terminal would report its job as suspended
        if not new:
            break
        send(new, signal.SIGSTOP)
        frozen |= new
    send(known, signal.SIGTERM)
    send(known, signal.SIGCONT)
    end, shells = time.time() + grace, ("bash", "sh")
    while time.time() < end + 5:
        t = table()
        left = family(known, t)
        known |= left
        if not left:
            break
        if time.time() > end:
            send({p for p in left if t[p][1] not in shells} or left, signal.SIGKILL)
        time.sleep(0.1)
    send(family(known, table()), signal.SIGKILL)
    return known


if __name__ == "__main__":
    print("\n".join(map(str, sorted(stop(int(sys.argv[1]))))))
