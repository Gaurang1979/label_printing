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
# Order matters only for readability: every file creates the namespace itself.
app_include_js = [
    "/assets/label_printing/js/label_printing.js",
    "/assets/label_printing/js/browser_print.js",
    "/assets/label_printing/js/label_render.js",
    "/assets/label_printing/js/label_designer_core.js",
    "/assets/label_printing/js/label_template.js",
    "/assets/label_printing/js/label_print_job.js",
    "/assets/label_printing/js/manage_printer.js",
]
after_install = "label_printing.install.after_install"
after_migrate = ["label_printing.install.remove_orphaned_designer_page", "label_printing.install.remove_legacy_workspace"]

doctype_list_js = {
    "Label Template": "public/js/label_printing_list.js",
    "Manage Printer": "public/js/label_printing_list.js",
    "Label Print Job": "public/js/label_printing_list.js",
    "Label Print Log": "public/js/label_printing_list.js",
}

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
