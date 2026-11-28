"""Auto-print on submit.

A Label Template with 'Print Automatically on Submit' prints when its
document is submitted. Where it prints from depends on the printer:

- Network - Direct from Server: handled here, in a background job after
  the submit is committed -- works from any device, API or import.
- Zebra Browser Print (workstation): only the submitting user's browser
  can reach that printer, so label_printing.js prints it right after the
  submit succeeds; nothing happens here.

This hook runs on EVERY submit of EVERY DocType, so it must stay cheap
and must never be able to block a submit.
"""
import frappe

CACHE_KEY = 'label_printing:auto_print_doctypes'
OWN_DOCTYPES = ('Label Print Job', 'Label Print Log', 'Label Template', 'Manage Printer')


def auto_print_doctypes():
    doctypes = frappe.cache.get_value(CACHE_KEY)
    if doctypes is None:
        doctypes = frappe.db.get_all('Label Template', filters={'status': 'Active', 'auto_print_on_submit': 1}, pluck='source_doctype', distinct=True)
        frappe.cache.set_value(CACHE_KEY, doctypes, expires_in_sec=600)
    return doctypes


def clear_cache(doc=None, method=None):
    frappe.cache.delete_value(CACHE_KEY)


def on_submit(doc, method=None):
    try:
        if doc.doctype in OWN_DOCTYPES or doc.doctype not in auto_print_doctypes():
            return
        frappe.enqueue(
            'label_printing.auto_print.print_for_document', queue='short', enqueue_after_commit=True,
            doctype=doc.doctype, name=doc.name,
        )
    except Exception:
        frappe.log_error(frappe.get_traceback(), 'Label Printing: auto-print could not be queued')


def print_for_document(doctype, name):
    from .planning import create_jobs_for_document
    from .print_api import SERVER_CONNECTION, print_job_on_server

    templates = frappe.db.get_all(
        'Label Template', filters={'source_doctype': doctype, 'status': 'Active', 'auto_print_on_submit': 1}, fields=['name', 'printer'],
    )
    for row in templates:
        try:
            from .governance import resolve_printer

            template = frappe.get_doc('Label Template', row.name)
            printer = resolve_printer(template, doctype, name)
            if frappe.db.get_value('Manage Printer', printer, 'connection_type') != SERVER_CONNECTION:
                continue  # browser-connected printer: printed by the submitting user's browser
            parent = frappe.get_doc(doctype, name)
            jobs, _labels = create_jobs_for_document(template, parent, printer=printer)
            frappe.db.commit()
            for job in jobs:
                print_job_on_server(job)
                frappe.db.commit()
        except Exception:
            frappe.db.rollback()
            frappe.log_error(frappe.get_traceback(), f'Label Printing: auto-print failed for {doctype} {name}')
