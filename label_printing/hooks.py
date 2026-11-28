app_name = "label_printing"
app_title = "Label Printing"
app_publisher = "Sundaram Technologies"
app_description = "ERPNext Zebra ZPL-II label printing"
app_email = ""
app_license = "GPL-3.0"
required_apps = ["frappe", "erpnext"]

# Shows the app on the Apps screen (/apps) and in the app-switcher dropdown.
app_logo_url = "/assets/label_printing/images/label-printing-logo.svg"
app_home = "/desk/label-printing-home"  # Frappe v16 desk route
add_to_apps_screen = [
    {
        "name": app_name,
        "logo": app_logo_url,
        "title": app_title,
        "route": app_home,
        "has_permission": "label_printing.api.has_app_permission",
    }
]
# Only the three scripts every desk page needs are loaded globally: they add
# the Labels buttons to other DocTypes' forms and list views. The app's own
# forms, list views and pages get their scripts through Frappe's DocType /
# Page mechanism instead (see doctype/*/*.js and page/*/*.js).
#
# /assets files are cached by browsers for a long time, so each URL carries
# the newest modification time of the app's scripts: after an update (and
# clear-cache / restart) the URL changes and the browser must fetch it again.
import os as _os


def _script_version():
    folder = _os.path.join(_os.path.dirname(__file__), "public", "js")
    try:
        return str(int(max(_os.path.getmtime(_os.path.join(folder, f)) for f in _os.listdir(folder) if f.endswith(".js"))))
    except Exception:
        return "1"


_v = _script_version()
app_include_js = [
    f"/assets/label_printing/js/label_printing.js?v={_v}",
    f"/assets/label_printing/js/browser_print.js?v={_v}",
    f"/assets/label_printing/js/label_render.js?v={_v}",
]
after_install = "label_printing.install.after_install"
after_migrate = ["label_printing.install.remove_orphaned_designer_page", "label_printing.install.remove_legacy_workspace"]

# Auto-print on submit (see auto_print.py). The "*" handler returns at once
# unless an Active template with auto-print exists for that DocType.
doc_events = {
    "*": {"on_submit": "label_printing.auto_print.on_submit"},
    "Label Template": {
        "validate": "label_printing.governance.validate_template",
        "on_update": "label_printing.governance.after_template_save",
        "on_trash": "label_printing.auto_print.clear_cache",
    },
}

fixtures = []
permission_query_conditions = {}
scheduler_events = {"all": []}
