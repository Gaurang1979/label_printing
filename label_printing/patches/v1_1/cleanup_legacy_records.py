import frappe


def execute():
    """One-off cleanup when moving to standard DocTypes and the v16 sidebar.

    - The 'Label Printing' Workspace was created from code by old versions;
      Frappe v16 has no file for it, so its link opens an error. The app is
      now reached through its Sidebar (Home, Print Labels, ...).
    - GS1 / SSCC support was removed: drop its two DocTypes.
    """
    for doctype, name in (("Workspace", "Label Printing"), ("DocType", "Label SSCC"), ("DocType", "Label Printing Settings")):
        try:
            if frappe.db.exists(doctype, name):
                frappe.delete_doc(doctype, name, ignore_permissions=True, force=True, ignore_missing=True)
        except Exception:
            frappe.log_error(frappe.get_traceback(), f"Label Printing: could not remove {doctype} {name}")
    frappe.db.commit()
