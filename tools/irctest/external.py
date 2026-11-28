"""pytest plugin loaded by run.sh for running irctest against a long-lived external server.

1. With pytest-xdist, give each worker its own server. irctest's tests reuse nicks and
   channel names (foo, bar, #chan), so two workers on one server collide.
   IRCTEST_SERVER_PORTS=p1,p2,... maps worker gwN to port N mod len.

2. Disconnect clients a test left behind. When a TestCase's setUp raises (including
   SkipTest after connectClient), unittest never calls tearDown, so its sockets stay open.
   irctest normally starts a fresh server per test so it never notices; on an external
   server the nick stays taken and the next test using it waits for 001 until timeout.
"""

import os


def pytest_configure(config):
    ports = [p for p in os.environ.get("IRCTEST_SERVER_PORTS", "").split(",") if p]
    worker = os.environ.get("PYTEST_XDIST_WORKER", "")
    if worker.startswith("gw") and ports:
        os.environ["IRCTEST_SERVER_PORT"] = ports[int(worker[2:]) % len(ports)]


def pytest_runtest_teardown(item, nextitem):
    case = getattr(item, "instance", None)
    clients = getattr(case, "clients", None)
    if not isinstance(clients, dict):
        return
    for client in list(clients.values()):
        try:
            client.disconnect()
        except OSError:
            pass
    clients.clear()
