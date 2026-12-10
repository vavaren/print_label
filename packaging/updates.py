"""Perform Velopack operations away from the Tk event loop."""

import velopack

GITHUB_RELEASES = "https://github.com/vavaren/print_label"


def find_update(url, events):
    try:
        source = url or velopack.GithubSource(GITHUB_RELEASES)
        manager = velopack.UpdateManager(source)
        events.put(("update", (manager, manager.check_for_updates())))
    except Exception as error:
        events.put(("error", f"Kunde inte söka efter uppdatering.\n\n{error}"))
        events.put(("idle", "Stoppad"))


def install_update(manager, update, events, restart_args=None):
    try:
        manager.download_updates(update)
        if restart_args is None:
            manager.apply_updates_and_restart(update)
        else:
            manager.apply_updates_and_restart_with_args(update, restart_args)
    except Exception as error:
        events.put(("error", f"Kunde inte installera uppdateringen.\n\n{error}"))
        events.put(("idle", "Stoppad"))
