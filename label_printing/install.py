import frappe


def after_install():
    for role in ['Label Printing User', 'Label Printing Manager', 'Label Printing Administrator']:
        if not frappe.db.exists('Role', role):
            frappe.get_doc({'doctype': 'Role', 'role_name': role, 'desk_access': 1}).insert(ignore_permissions=True)
    frappe.db.commit()


def remove_orphaned_designer_page():
    """The standalone Label Designer page was merged into the Label
    Template form's own Design tab, and its files were deleted -- but
    deleting an app's files does not delete the matching Page record
    from the database. Without this, 'label-designer' would keep
    showing up as a leftover entry (e.g. in module/doctype listings)
    even though the page itself no longer exists. Runs on every migrate,
    defensively, in case anything ever recreates it."""
    try:
        if frappe.db.exists('Page', 'label-designer'):
            frappe.delete_doc('Page', 'label-designer', ignore_permissions=True, force=True)
            frappe.db.commit()
    except Exception:
        frappe.log_error(frappe.get_traceback(), 'Label Printing: could not remove orphaned label-designer page')


def remove_legacy_workspace():
    """Earlier versions created a 'Label Printing' Workspace record from
    code, nested under Printing. Frappe v16 navigates through the apps
    screen / dock and its own sidebars instead, and treats a workspace
    that no app ships as a file as an orphan -- leaving a link that opens
    an error. The app is reached through its apps-screen entry and the
    Label Printing home page, so the old record is simply removed."""
    try:
        if frappe.db.exists('Workspace', 'Label Printing'):
            frappe.delete_doc('Workspace', 'Label Printing', ignore_permissions=True, force=True)
            frappe.db.commit()
    except Exception:
        frappe.log_error(frappe.get_traceback(), 'Label Printing: could not remove the legacy workspace')
