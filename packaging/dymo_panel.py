"""Printer routing controls and asynchronous DYMO diagnostics."""

import json
import ssl
import subprocess
import sys
import xml.etree.ElementTree as ET
from concurrent.futures import Future
from threading import Thread
from tkinter import StringVar, Toplevel, messagebox, ttk
from tkinter.scrolledtext import ScrolledText
from urllib.parse import urlsplit
from urllib.request import urlopen


def _probe(endpoint):
    address = urlsplit(endpoint)
    if address.scheme not in {"http", "https"} or not address.hostname:
        raise ValueError("Ange en DYMO-adress med http:// eller https://.")
    context = ssl._create_unverified_context()  # DYMO Connect uses a self-signed certificate.
    checks, printers = [], {}
    for operation in ("StatusConnected", "GetPrinters"):
        try:
            with urlopen(f"{endpoint.rstrip('/')}/DYMO/DLS/Printing/{operation}", timeout=3,
                         context=context) as response:
                body = response.read(1024 * 1024)
            if operation == "StatusConnected":
                status = body.decode().strip()
                checks.append(f"DYMO-tjänstens status: {status[:100] or 'tomt svar'}")
            else:
                root = ET.fromstring(body)
                printers = {
                    item.findtext("Name", "").strip(): item.findtext("IsConnected", "").strip().lower() == "true"
                    for item in root.iter("LabelWriterPrinter") if item.findtext("Name", "").strip()
                }
                checks.append(f"Skrivarlista: {len(printers)} hittade, {sum(printers.values())} anslutna.")
        except (OSError, ValueError, ET.ParseError) as error:
            checks.append(f"{operation} misslyckades: {error}")
    return checks, printers


class DymoPanel(ttk.LabelFrame):
    def __init__(self, parent, resources):
        super().__init__(parent, text="DYMO", padding=12)
        self.resources = resources
        self.endpoint = StringVar()
        ttk.Label(self, text="DYMO-adress").grid(row=0, column=0, sticky="w")
        ttk.Entry(self, textvariable=self.endpoint).grid(row=0, column=1, sticky="ew")
        self.columnconfigure(1, weight=1)
        self.table = ttk.Treeview(self, columns=("alias", "printer", "size"), show="headings", height=4)
        for column, title, width in (("alias", "Alias", 120), ("printer", "Skrivarnamn", 270),
                                      ("size", "Etikettmall", 100)):
            self.table.heading(column, text=title)
            self.table.column(column, width=width)
        self.table.grid(row=1, column=0, columnspan=2, sticky="ew", pady=(8, 0))
        scroll = ttk.Scrollbar(self, orient="vertical", command=self.table.yview)
        scroll.grid(row=1, column=2, sticky="ns", pady=(8, 0))
        self.table.configure(yscrollcommand=scroll.set)
        buttons = ttk.Frame(self)
        buttons.grid(row=2, column=0, columnspan=3, sticky="w", pady=(8, 0))
        for title, action in (
            ("+ Lägg till", self.edit), ("Ändra", self.edit_selected), ("Ta bort", self.remove),
            ("Sök skrivare", lambda: self.probe(True)), ("Diagnostik", lambda: self.probe(False)),
        ):
            ttk.Button(buttons, text=title, command=action).pack(side="left", padx=(0, 5))

    def load(self, settings):
        self.endpoint.set(settings["DYMO_ENDPOINT"])
        routes = json.loads(settings["DYMO_ROUTES"]) if settings["DYMO_ROUTES"] else [
            {"alias": "stor", "printer": settings["DYMO_PRINTER_LARGE"], "size": "stor"},
            {"alias": "liten", "printer": settings["DYMO_PRINTER_SMALL"], "size": "liten"},
        ]
        for route in routes:
            self.table.insert("", "end", values=(route["alias"], route["printer"], route["size"]))

    def settings(self):
        return {"DYMO_ENDPOINT": self.endpoint.get().strip(),
                "DYMO_ROUTES": json.dumps(self.routes(), ensure_ascii=False)}

    def routes(self):
        return [dict(zip(("alias", "printer", "size"), self.table.item(row, "values")))
                for row in self.table.get_children()]

    def edit_selected(self):
        selected = self.table.selection()
        if selected:
            self.edit(row=selected[0])

    def remove(self):
        selected = self.table.selection()
        if selected:
            self.table.delete(*selected)

    def edit(self, printer="", row=None):
        existing = self.table.item(row, "values") if row else ("", printer, "liten")
        dialog = Toplevel(self)
        dialog.title("Skrivare")
        dialog.transient(self.winfo_toplevel())
        dialog.grab_set()
        alias, name, size = [StringVar(dialog, value) for value in existing]
        for index, (label, variable) in enumerate((("Alias", alias), ("Skrivarnamn", name), ("Etikettmall", size))):
            ttk.Label(dialog, text=label).grid(row=index, column=0, padx=10, pady=5, sticky="w")
            field = (ttk.Combobox(dialog, textvariable=variable, values=("liten", "stor"), state="readonly")
                     if variable is size else ttk.Entry(dialog, textvariable=variable, width=32))
            field.grid(row=index, column=1, padx=10, pady=5, sticky="ew")

        def save():
            key, printer_name = alias.get().strip(), name.get().strip()
            aliases = {self.table.item(item, "values")[0].casefold()
                       for item in self.table.get_children() if item != row}
            if not key or not printer_name or key.casefold() in aliases:
                messagebox.showerror("Skrivare", "Ange ett unikt alias och ett skrivarnamn.", parent=dialog)
                return
            values = (key, printer_name, size.get())
            if row:
                self.table.item(row, values=values)
            else:
                self.table.insert("", "end", values=values)
            dialog.destroy()

        ttk.Button(dialog, text="Spara", command=save).grid(row=3, column=1, sticky="e", padx=10, pady=8)

    def probe(self, discover):
        dialog = Toplevel(self)
        dialog.title("Sök skrivare" if discover else "DYMO-diagnostik")
        dialog.transient(self.winfo_toplevel())
        summary = StringVar(dialog, "Frågar DYMO Connect efter skrivare, inklusive USB-anslutna …")
        ttk.Label(dialog, textvariable=summary, justify="left", wraplength=560, padding=12).pack(anchor="w")
        if not discover:
            report = ScrolledText(dialog, width=76, height=20, wrap="word", state="disabled")
            report.pack(fill="both", expand=True, padx=12, pady=(0, 12))
        endpoint = self.endpoint.get().strip()
        routes = self.routes()
        result = Future()

        def run():
            try:
                checks, printers = _probe(endpoint)
                if not discover and routes:
                    node = self.resources / ("node.exe" if sys.platform == "win32" else "node")
                    process = subprocess.run(
                        [str(node), str(self.resources / "server.js"), "--diagnose-labels"],
                        input=json.dumps({"endpoint": endpoint, "routes": routes}),
                        capture_output=True, encoding="utf-8", errors="replace",
                        timeout=8 + 13 * len(routes),
                        creationflags=subprocess.CREATE_NO_WINDOW if sys.platform == "win32" else 0,
                    )
                    checks.extend(process.stdout.splitlines())
                    if process.returncode:
                        checks.append(process.stderr.strip() or "Malltestet kunde inte köras.")
                result.set_result((checks, printers))
            except Exception as error:
                result.set_result(([str(error)], {}))

        def show():
            if not result.done():
                dialog.after(100, show)
                return
            checks, printers = result.result()
            if not discover:
                for route in routes:
                    name = route["printer"]
                    status = "ansluten" if printers.get(name) else "frånkopplad" if name in printers else "hittades inte"
                    checks.append(f"{route['alias']} → {name}: {status}")
            if not discover:
                summary.set("Testar etikettmallar med DYMO:s förhandsvisning. Ingen etikett skrivs ut.")
                report.configure(state="normal")
                report.insert("end", "\n".join(checks))
                report.configure(state="disabled")
            else:
                summary.set("\n".join(checks))
            if discover and printers:
                selected = StringVar(dialog, next(iter(printers)))
                ttk.Combobox(dialog, textvariable=selected, values=list(printers), state="readonly").pack(padx=12)
                ttk.Button(dialog, text="Lägg till vald", command=lambda: self.edit(selected.get())).pack(pady=8)

        Thread(target=run, daemon=True).start()
        dialog.after(100, show)
