"""Windows-first desktop controls for the packaged print server."""

import shutil
import subprocess
import sys
import time
import webbrowser
from pathlib import Path
from queue import Empty, SimpleQueue
from threading import Thread
from tempfile import TemporaryDirectory
from tkinter import BooleanVar, StringVar, Tk, filedialog, messagebox, ttk

from dymo_panel import DymoPanel
from server_process import ServerProcess, is_listening
from settings import parse_port, read_settings, write_settings
from storage import data_directory
from updates import find_update, install_update

if sys.platform == "win32":
    from windows_integration import (
        create_chrome_shortcut, find_print_label_listener, is_autostart_enabled, set_autostart,
    )


class PrintLabelDesktop:
    def __init__(self, root, resources):
        self.root = root
        self.resources = resources
        self.directory = data_directory()
        self.directory.mkdir(parents=True, exist_ok=True)
        self.environment_file = self.directory / ".env"
        self.events = SimpleQueue()
        self.server = ServerProcess(resources, self.environment_file, self.directory / "server.log")
        self.values = {}
        self.controls = []
        self.state = "idle"
        self.existing_listener = ""
        self.listen_address = None
        self._build_view()
        self._load_settings()
        root.protocol("WM_DELETE_WINDOW", self.close)
        root.after(200, self._poll)

    def _build_view(self):
        self.root.title("Print Label")
        self.root.geometry("740x650")
        main = ttk.Frame(self.root, padding=20)
        main.pack(fill="both", expand=True)
        heading = ttk.Frame(main)
        heading.pack(fill="x")
        ttk.Label(heading, text="Print Label", font=("TkDefaultFont", 20, "bold")).pack(side="left")
        self.update_button = ttk.Button(heading, text="Sök efter uppdatering", command=self.check_for_update)
        self.update_button.pack(side="right")
        self.status = StringVar(value="Stoppad")
        ttk.Label(main, textvariable=self.status).pack(anchor="w", pady=(3, 10))
        buttons = ttk.Frame(main)
        buttons.pack(fill="x", pady=(0, 12))
        self.start_button = ttk.Button(buttons, text="Starta server", command=self.start)
        self.stop_button = ttk.Button(buttons, text="Stoppa server", command=self.stop)
        self.browser_button = ttk.Button(buttons, text="Öppna i webbläsaren", command=self.open_browser)
        for button in (self.start_button, self.stop_button, self.browser_button):
            button.pack(side="left", padx=(0, 6))
        settings = ttk.LabelFrame(main, text="Inställningar", padding=12)
        settings.pack(fill="x")
        fields = (
            ("HOST", "Lyssningsadress"), ("PORT", "HTTP-port"),
        )
        for row, (key, label) in enumerate(fields):
            self._add_field(settings, row, key, label)
        self._add_field(settings, len(fields), "PRODUCT_LIST_PATH", "Produktlista")
        browse = ttk.Button(settings, text="Bläddra…", command=self.choose_product_list)
        browse.grid(row=len(fields), column=2, padx=(8, 0))
        self.controls.append(browse)
        settings.columnconfigure(1, weight=1)
        self.dymo = DymoPanel(main, self.resources)
        self.dymo.pack(fill="x", pady=(12, 0))
        if sys.platform == "win32":
            windows = ttk.LabelFrame(main, text="Windows", padding=8)
            windows.pack(fill="x", pady=(10, 0))
            self.autostart = BooleanVar(value=is_autostart_enabled())
            ttk.Checkbutton(windows, text="Starta servern vid inloggning", variable=self.autostart,
                            command=self.toggle_autostart).pack(side="left")
            ttk.Button(windows, text="Skapa Chrome-genväg", command=self.make_shortcut).pack(side="right")
        actions = ttk.Frame(main)
        actions.pack(fill="x", pady=(10, 0))
        self.save_button = ttk.Button(actions, text="Spara inställningar", command=self.save)
        self.save_button.pack(side="left")
        self.controls.append(self.save_button)
        ttk.Button(actions, text="Öppna datamapp", command=self.open_data_directory).pack(side="left", padx=6)
        self.root.update_idletasks()
        self.root.minsize(main.winfo_reqwidth(), main.winfo_reqheight())
        self._show_state("idle", "Stoppad")

    def _add_field(self, parent, row, key, label):
        variable = self.values[key] = StringVar()
        ttk.Label(parent, text=label).grid(row=row, column=0, sticky="w", padx=(0, 12), pady=4)
        entry = ttk.Entry(parent, textvariable=variable)
        entry.grid(row=row, column=1, sticky="ew", pady=4)
        self.controls.append(entry)

    def _load_settings(self):
        settings = read_settings(self.environment_file)
        for key, variable in self.values.items():
            variable.set(settings[key])
        self.dymo.load(settings)

    def save(self):
        try:
            settings = read_settings(self.environment_file)
            settings.update({key: value.get().strip() for key, value in self.values.items()})
            settings.update(self.dymo.settings())
            write_settings(self.environment_file, settings)
        except (OSError, ValueError) as error:
            messagebox.showerror("Inställningar", str(error), parent=self.root)
            return False
        self.status.set("Sparat. Gäller nästa gång servern startas.")
        return True

    def choose_product_list(self):
        source = filedialog.askopenfilename(
            parent=self.root, title="Välj produktlista", filetypes=[("Excel-arbetsbok", "*.xlsx"), ("Alla filer", "*")]
        )
        if not source:
            return
        destination = self.directory / "product-list.xlsx"
        try:
            if Path(source).suffix.lower() != ".xlsx":
                raise ValueError("Välj en Excel-arbetsbok (.xlsx).")
            with TemporaryDirectory(dir=self.directory) as temporary:
                candidate = Path(temporary) / "product-list.xlsx"
                shutil.copyfile(source, candidate)
                node = self.resources / ("node.exe" if sys.platform == "win32" else "node")
                result = subprocess.run(
                    [str(node), str(self.resources / "scripts" / "validate-product-list.js"), str(candidate)],
                    capture_output=True, encoding="utf-8", errors="replace", timeout=15,
                    creationflags=subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0,
                )
                if result.returncode:
                    raise ValueError(result.stderr.strip() or "Excel-filen kunde inte läsas.")
                row_count = int(result.stdout.strip())
                candidate.replace(destination)
        except (OSError, ValueError, subprocess.TimeoutExpired) as error:
            messagebox.showerror("Produktlista", str(error), parent=self.root)
            return
        self.values["PRODUCT_LIST_PATH"].set(str(destination))
        messagebox.showinfo("Produktlista", f"Produktlistan är godkänd. {row_count} datarader.", parent=self.root)

    def start(self):
        if not self.save():
            return
        self.listen_address = (self.values["HOST"].get().strip(), self.values["PORT"].get().strip())
        if self._check_existing_server():
            return
        try:
            self.server.start()
        except OSError as error:
            messagebox.showerror("Kunde inte starta", str(error), parent=self.root)
            return
        self.start_deadline = time.monotonic() + 10
        self._show_state("starting", f"Startar servern (PID {self.server.pid}) …")

    def _check_existing_server(self):
        address = (self.values["HOST"].get().strip(), self.values["PORT"].get().strip())
        try:
            parse_port(address[1])
            if not is_listening(*address):
                return False
            identity = find_print_label_listener(self.resources, *address) if sys.platform == "win32" else ""
        except ValueError:
            return False
        except (OSError, subprocess.TimeoutExpired) as error:
            messagebox.showwarning("Porten används", str(error), parent=self.root)
            return True
        if not identity:
            self._show_state("idle", f"Port {address[1]} används redan.")
            messagebox.showwarning("Porten används",
                                   f"En process lyssnar redan på port {address[1]}. "
                                   "Appen kunde inte identifiera den som Print Label.",
                                   parent=self.root)
            return True
        self.listen_address = address
        self.existing_listener = identity
        pid = identity.split("/", 1)[0]
        self._show_state("running", f"Kör på {self.url} (PID {pid})")
        if messagebox.askyesno("Servern är redan igång",
                               f"En Print Label-server lyssnar på port {address[1]} (PID {pid}). "
                               "Vill du stoppa den?", parent=self.root):
            self.stop()
        return True

    def stop(self):
        self._show_state("stopping", "Stoppar …")
        Thread(target=self._stop_server, daemon=True).start()

    def _stop_server(self):
        try:
            if self.existing_listener:
                stopped = find_print_label_listener(
                    self.resources, *self.listen_address, stop_identity=self.existing_listener,
                )
                if not stopped and is_listening(*self.listen_address):
                    raise OSError("Den ursprungliga serverprocessen kunde inte längre verifieras.")
                self.existing_listener = ""
            else:
                self.server.stop()
        except (OSError, subprocess.TimeoutExpired) as error:
            self.events.put(("error", str(error)))
            self.events.put(("running", "Servern kunde inte stoppas."))
        else:
            self.events.put(("idle", "Stoppad"))

    @property
    def url(self):
        host = self.values["HOST"].get().strip()
        if host == "0.0.0.0":
            host = "127.0.0.1"
        return f"http://{host}:{self.values['PORT'].get().strip()}"

    def open_browser(self):
        webbrowser.open(self.url)

    def toggle_autostart(self):
        enabled = self.autostart.get()
        try:
            if enabled and not self.save():
                self.autostart.set(False)
                return
            set_autostart(enabled)
        except OSError as error:
            self.autostart.set(not enabled)
            messagebox.showerror("Autostart", str(error), parent=self.root)

    def make_shortcut(self):
        if not self.save():
            return
        try:
            create_chrome_shortcut(self.url)
        except (OSError, subprocess.TimeoutExpired) as error:
            messagebox.showerror("Chrome-genväg", str(error), parent=self.root)
            return
        messagebox.showinfo("Chrome-genväg", "Print Label har lagts på skrivbordet.", parent=self.root)

    def open_data_directory(self):
        if sys.platform == "win32":
            subprocess.Popen(["explorer", str(self.directory)])
        else:
            subprocess.Popen(["open", str(self.directory)])

    def check_for_update(self):
        if self.server.is_running:
            messagebox.showinfo("Uppdatering", "Stoppa servern innan du uppdaterar.", parent=self.root)
            return
        settings = read_settings(self.environment_file)
        self._show_state("updating", "Söker efter uppdatering …")
        Thread(target=find_update, args=(settings["UPDATE_URL"], self.events), daemon=True).start()

    def _confirm_update(self, manager, update):
        if update is None:
            self._show_state("idle", "Ingen ny uppdatering")
            return
        if not messagebox.askyesno("Uppdatering", "Installera uppdateringen och starta om?", parent=self.root):
            self._show_state("idle", "Stoppad")
            return
        self._show_state("updating", "Laddar ner uppdatering …")
        Thread(target=install_update, args=(manager, update, self.events), daemon=True).start()

    def _poll(self):
        try:
            while True:
                event, value = self.events.get_nowait()
                if event == "update":
                    self._confirm_update(*value)
                elif event == "error":
                    messagebox.showerror("Print Label", value, parent=self.root)
                else:
                    self._show_state(event, value)
        except Empty:
            pass
        if self.state == "starting":
            if not self.server.is_running or time.monotonic() >= self.start_deadline:
                self.server.stop()
                self._show_state("idle", "Servern startade inte. Se server.log i datamappen.")
                self._check_existing_server()
            elif is_listening(*self.listen_address):
                self._show_state("running", f"Kör på {self.url} (PID {self.server.pid})")
        elif self.state == "running" and self.existing_listener:
            if not is_listening(*self.listen_address):
                self.existing_listener = ""
                self._show_state("idle", "Servern har stoppats.")
        elif self.state == "running" and not self.server.is_running:
            self._show_state("idle", "Servern avslutades. Se server.log i datamappen.")
        self.root.after(200, self._poll)

    def _show_state(self, state, status):
        self.state = state
        self.status.set(status)
        self.start_button.config(state="normal" if state == "idle" else "disabled")
        self.stop_button.config(state="normal" if state == "running" else "disabled")
        self.browser_button.config(state="normal" if state == "running" else "disabled")
        self.update_button.config(state="normal" if state == "idle" else "disabled")
        for control in self.controls:
            control.config(state="normal" if state == "idle" else "disabled")

    def close(self):
        if self.server.is_running:
            self.server.stop()
        self.root.destroy()


def launch(resources, *, autostart=False):
    root = Tk()
    desktop = PrintLabelDesktop(root, resources)
    if autostart:
        root.after_idle(desktop.start)
    elif sys.platform == "win32":
        root.after_idle(desktop._check_existing_server)
    root.mainloop()


def verify_update(resources, report_path, installed_version_path):
    """Exercise the visible update button on an isolated CI installation."""
    root = Tk()
    desktop = PrintLabelDesktop(root, resources)
    root.update()
    button = desktop.update_button
    fits = (button.winfo_ismapped() and str(button["state"]) == "normal"
            and button.winfo_rootx() + button.winfo_width() <= root.winfo_rootx() + root.winfo_width()
            and button.winfo_rooty() + button.winfo_height() <= root.winfo_rooty() + root.winfo_height())
    if not fits:
        report_path.write_text("Update button is hidden, clipped or disabled.", encoding="utf-8")
        root.destroy()
        raise SystemExit(1)

    def confirm(manager, update):
        if update is None:
            fail("Velopack did not find the new version.")
            return
        report_path.write_text(f"Applying from {manager.get_current_version()}", encoding="utf-8")
        feed = read_settings(desktop.environment_file)["UPDATE_URL"]
        restart = ["--verify-installed-version", str(installed_version_path), feed]
        Thread(target=install_update, args=(manager, update, desktop.events, restart), daemon=True).start()

    def fail(message):
        report_path.write_text(message, encoding="utf-8")
        root.destroy()

    desktop._confirm_update = confirm
    original_showerror = messagebox.showerror
    try:
        messagebox.showerror = lambda _title, message, **_options: fail(message)
        root.after(100_000, lambda: fail("Update timed out."))
        button.invoke()
        root.mainloop()
    finally:
        messagebox.showerror = original_showerror
