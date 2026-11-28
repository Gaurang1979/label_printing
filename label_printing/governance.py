"""Template approval, version history and printer rules.

Hooked through doc_events (hooks.py) rather than the DocType controller so
it applies however the template is saved.

Approval: anyone who can edit templates may design and save Draft /
Pending Approval. Only an approver (Label Printing Administrator or System
Manager) may make a template Active or change the layout of one that is
already Active -- an Active template is what prints on the shop floor.

Versions: every saved layout change is kept as a Label Template Version.
A version can be restored, and a Print Job always renders with the
version it was created with, so resuming or reprinting never silently
picks up a newer layout.
"""
import json

import frappe
from frappe import _
from frappe.utils import cint

from .layout import LabelContext, as_template, evaluate_condition

APPROVER_ROLES = {'Label Printing Administrator', 'System Manager'}
TEMPLATE_KEYS = ('label_width_mm', 'label_height_mm', 'page_format', 'sheet_rows', 'sheet_margin_left_mm', 'sheet_margin_top_mm',
                 'sheet_width_mm', 'sheet_height_mm', 'number_of_ups', 'orientation', 'media_type', 'vertical_gap_mm',
                 'horizontal_gap_mm', 'source_doctype', 'source_child_doctype', 'source_child_table')
OBJECT_KEYS = ('object_type', 'content', 'fieldname', 'fixed_text', 'barcode_type', 'font', 'font_size', 'alignment', 'wrap',
               'max_lines', 'shrink_to_fit', 'inverse', 'hide_if_empty', 'show_text', 'print_condition', 'gs1', 'table_field',
               'x_mm', 'y_mm', 'width_mm', 'height_mm', 'rotation', 'data_matrix_scale', 'image_url', 'image_fit', 'z_index', 'locked')


def is_approver(user=None):
    user = user or frappe.session.user
    return user == 'Administrator' or bool(APPROVER_ROLES.intersection(frappe.get_roles(user)))


def snapshot_of(doc):
    data = {key: doc.get(key) for key in TEMPLATE_KEYS}
    data['objects'] = [{key: obj.get(key) for key in OBJECT_KEYS} for obj in (doc.get('objects') or [])]
    return data


def signature(doc):
    return json.dumps(snapshot_of(doc), sort_keys=True, default=str)


def validate_template(doc, method=None):
    before = doc.get_doc_before_save() if not doc.is_new() else None
    changed = bool(before) and signature(before) != signature(doc)
    if doc.is_new():
        doc.version = 1
    elif changed:
        doc.version = cint(before.version or 1) + 1

    was_active = bool(before) and before.status == 'Active'
    if doc.status == 'Active' and not was_active:
        if not is_approver():
            frappe.throw(_('Only a Label Printing Administrator can make a template Active. Set the status to Pending Approval and ask one to approve it.'))
        doc.approved_by = frappe.session.user
        doc.approved_on = frappe.utils.now_datetime()
    elif doc.status == 'Active' and was_active and changed:
        if not is_approver():
            frappe.throw(_('This template is Active and in use. Ask a Label Printing Administrator to change it, or set its status to Draft first (it stops printing until approved again).'))
        doc.approved_by = frappe.session.user
        doc.approved_on = frappe.utils.now_datetime()


def after_template_save(doc, method=None):
    """Keep a snapshot of every distinct layout."""
    try:
        from .auto_print import clear_cache

        clear_cache()
        snapshot = signature(doc)
        last = frappe.db.get_all('Label Template Version', filters={'template': doc.name}, fields=['name', 'snapshot', 'version'],
                                 order_by='creation desc', limit=1)
        if last and last[0].snapshot == snapshot and cint(last[0].version) == cint(doc.version):
            if doc.status != frappe.db.get_value('Label Template Version', last[0].name, 'status'):
                frappe.db.set_value('Label Template Version', last[0].name, 'status', doc.status, update_modified=False)
            return
        frappe.get_doc({
            'doctype': 'Label Template Version', 'template': doc.name, 'version': cint(doc.version) or 1, 'status': doc.status,
            'saved_by': frappe.session.user, 'saved_on': frappe.utils.now_datetime(), 'snapshot': snapshot,
        }).insert(ignore_permissions=True)
    except Exception:
        frappe.log_error(frappe.get_traceback(), 'Label Printing: could not store template version')


@frappe.whitelist()
def get_versions(template):
    frappe.has_permission('Label Template', 'read', throw=True)
    return frappe.db.get_all('Label Template Version', filters={'template': template},
                             fields=['name', 'version', 'status', 'saved_by', 'saved_on'], order_by='creation desc', limit=50)


@frappe.whitelist()
def restore_version(template, version_name):
    """Put an earlier layout back. The restored layout is saved as a new
    version; unless the user is an approver the template becomes Draft."""
    doc = frappe.get_doc('Label Template', template)
    doc.check_permission('write')
    row = frappe.db.get_value('Label Template Version', {'name': version_name, 'template': template}, ['snapshot', 'version'], as_dict=True)
    if not row:
        frappe.throw(_('That version does not belong to this template.'))
    data = json.loads(row.snapshot)
    for key in TEMPLATE_KEYS:
        if key in data:
            doc.set(key, data[key])
    doc.set('objects', [])
    for obj in data.get('objects') or []:
        doc.append('objects', obj)
    if not is_approver():
        doc.status = 'Draft'
    doc.save()
    return {'version': doc.version, 'restored_from': row.version, 'status': doc.status}


def template_for_job(job_doc):
    """The template as it was when the job was created (falls back to the
    current one when no snapshot of that version exists)."""
    current = frappe.get_doc('Label Template', job_doc.template)
    wanted = cint(job_doc.get('template_version'))
    if not wanted or wanted == cint(current.version):
        return current
    snapshot = frappe.db.get_value('Label Template Version', {'template': current.name, 'version': wanted}, 'snapshot', order_by='creation desc')
    if not snapshot:
        return current
    data = json.loads(snapshot)
    data.update({'name': current.name, 'printer': current.printer, 'version': wanted})
    return as_template(data)


# ---- which template / which printer ----------------------------------------------

def template_applies(template_doc, parent):
    return evaluate_condition(template_doc.get('print_condition'), LabelContext(parent))


def _document_warehouses(doc):
    found = set()
    for key in ('set_warehouse', 'warehouse', 'from_warehouse', 'to_warehouse', 'set_target_warehouse'):
        if doc.get(key):
            found.add(doc.get(key))
    for df in frappe.get_meta(doc.doctype).get_table_fields():
        for row in doc.get(df.fieldname) or []:
            for key in ('warehouse', 't_warehouse', 's_warehouse'):
                if row.get(key):
                    found.add(row.get(key))
    return found


def resolve_printer(template_doc, source_doctype, source_name, user=None):
    """Printer for this print: the first enabled Label Printer Rule (lowest
    priority number) whose user / warehouse / document type / template all
    match, otherwise the template's own printer."""
    rules = frappe.db.get_all('Label Printer Rule', filters={'enabled': 1},
                              fields=['printer', 'user', 'warehouse', 'source_doctype', 'template'], order_by='priority asc, creation asc')
    if not rules:
        return template_doc.printer
    user = user or frappe.session.user
    warehouses = None
    for rule in rules:
        if rule.user and rule.user != user:
            continue
        if rule.source_doctype and rule.source_doctype != source_doctype:
            continue
        if rule.template and rule.template != template_doc.name:
            continue
        if rule.warehouse:
            if warehouses is None:
                try:
                    warehouses = _document_warehouses(frappe.get_doc(source_doctype, source_name))
                except Exception:
                    warehouses = set()
            if rule.warehouse not in warehouses:
                continue
        if frappe.db.get_value('Manage Printer', rule.printer, 'enabled'):
            return rule.printer
    return template_doc.printer


@frappe.whitelist()
def resolve_printer_for(template, source_doctype, source_name):
    template_doc = frappe.get_doc('Label Template', template)
    return frappe.get_doc('Manage Printer', resolve_printer(template_doc, source_doctype, source_name)).as_dict()
