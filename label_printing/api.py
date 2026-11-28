import frappe
from frappe import _


APP_ROLES = {'Label Printing User', 'Label Printing Manager', 'Label Printing Administrator', 'System Manager'}


def has_app_permission():
    """Who sees Label Printing on the Apps screen / app switcher."""
    return frappe.session.user == 'Administrator' or bool(APP_ROLES.intersection(frappe.get_roles()))


def _get_location_printer(branch=None, warehouse=None):
    """Resolve the enabled, default-for-location printer for a branch/warehouse.

    There is deliberately no per-user printer preference doctype (see README):
    the printer is decided purely by location, matching a shared workstation
    printer model rather than a personal one.
    """
    if branch:
        name = frappe.db.get_value('Manage Printer', {'branch': branch, 'enabled': 1, 'is_default_for_location': 1}, 'name')
        if name:
            return name
    if warehouse:
        name = frappe.db.get_value('Manage Printer', {'warehouse': warehouse, 'enabled': 1, 'is_default_for_location': 1}, 'name')
        if name:
            return name
    return frappe.db.get_value('Manage Printer', {'enabled': 1, 'is_default_for_location': 1}, 'name')


@frappe.whitelist()
def get_default_printer(branch=None, warehouse=None):
    return _get_location_printer(branch, warehouse)


@frappe.whitelist()
def get_printer(printer):
    if not printer:
        frappe.throw(_('Printer is required'))
    return frappe.get_doc('Manage Printer', printer).as_dict()


@frappe.whitelist()
def get_doctype_fields(doctype=None, child_doctype=None):
    """Return the selectable fields for a DocType, alphabetically by label.
    Accepts either `doctype` or `child_doctype` so both the Label Template
    form and the Label Designer page (which historically used different
    argument names) work against the same endpoint.
    """
    doctype = doctype or child_doctype
    if not doctype:
        return []
    meta = frappe.get_meta(doctype)
    fields = [
        {'value': f.fieldname, 'fieldname': f.fieldname, 'label': f.label or f.fieldname, 'fieldtype': f.fieldtype,
         # for Link fields: the linked DocType, so the designer can offer its fields too ({customer.tax_id})
         'options': f.options if f.fieldtype == 'Link' else None}
        for f in meta.fields
        if f.fieldname and f.fieldtype not in {'Section Break', 'Column Break', 'Tab Break', 'HTML', 'Table', 'Table MultiSelect', 'Button', 'Password'}
    ]
    fields.sort(key=lambda f: (f['label'] or '').lower())
    return fields


@frappe.whitelist()
def get_child_doctypes(parent_doctype):
    """Return only the actual child-table DocTypes used by the selected parent DocType."""
    if not parent_doctype:
        return []
    meta = frappe.get_meta(parent_doctype)
    result = []
    seen = set()
    for field in meta.fields:
        if field.fieldtype == 'Table' and field.options and field.options not in seen:
            seen.add(field.options)
            child_meta = frappe.get_meta(field.options)
            if child_meta.istable:
                result.append({
                    'value': field.options,
                    'label': field.options,
                    'fieldname': field.fieldname,
                    'child_doctype': field.options,
                    'display': f'{field.label or field.fieldname} ({field.options})',
                })
    result.sort(key=lambda r: r['value'].lower())
    return result


@frappe.whitelist()
def child_doctype_query(doctype, txt, searchfield, start, page_len, filters, **kwargs):
    """Link-field query (standard Frappe get_query contract) for the Label
    Data / Child DocType field. Filters server-side, evaluated fresh every
    time the field is searched, straight off the current parent_doctype --
    so it can never go stale or show doctypes belonging to a previously
    selected (or no) parent, unlike a client-side pre-fetched list.

    **kwargs absorbs the extra as_dict / reference_doctype /
    ignore_user_permissions keyword arguments Frappe's search_widget
    always passes to a custom query function -- without this a plain
    positional signature throws TypeError on every single call."""
    filters = frappe.parse_json(filters) if isinstance(filters, str) else (filters or {})
    parent_doctype = filters.get('parent_doctype')
    if not parent_doctype:
        return []
    rows = get_child_doctypes(parent_doctype)
    txt = (txt or '').lower()
    return [(r['value'], r['fieldname']) for r in rows if not txt or txt in r['value'].lower()]


@frappe.whitelist()
def get_printable_doctypes():
    """Distinct DocTypes that currently have at least one Active Label
    Template, for the Print Label tool's first step (choose what you're
    printing for)."""
    return sorted(frappe.db.get_all(
        "Label Template",
        filters={"status": "Active"},
        pluck="source_doctype",
        distinct=True,
    ))


@frappe.whitelist()
def get_template_filter_fields(template):
    """Only the fields actually used in this template's design (mapped to
    an object on the canvas), split by whether each belongs to the parent
    DocType or its child table -- for the Print tab's filter row, so the
    filter list is short and relevant instead of every field the DocType
    has."""
    if not template:
        return []
    tpl = frappe.get_doc('Label Template', template)
    from .layout import object_fields

    fieldnames = sorted({f for o in tpl.objects for f in object_fields(o)})
    if not fieldnames:
        return []
    result = []
    parent_meta = frappe.get_meta(tpl.source_doctype)
    parent_fieldmap = {f.fieldname: f for f in parent_meta.fields}
    child_fieldmap = {}
    if tpl.source_child_doctype:
        child_fieldmap = {f.fieldname: f for f in frappe.get_meta(tpl.source_child_doctype).fields}
    for fieldname in fieldnames:
        if fieldname in parent_fieldmap:
            f = parent_fieldmap[fieldname]
            result.append({'value': fieldname, 'label': f.label or fieldname, 'scope': 'parent'})
        elif fieldname in child_fieldmap:
            f = child_fieldmap[fieldname]
            result.append({'value': fieldname, 'label': f.label or fieldname, 'scope': 'child', 'child_doctype': tpl.source_child_doctype})
    return result


@frappe.whitelist()
def search_documents(doctype, txt=None, limit=20, filters=None):
    """Generic, permission-respecting document search for the Print Label
    tool's document picker: matches on name and, where the DocType
    defines one, its title field too. `filters` (list of
    [fieldname, value, scope, child_doctype] rows from the Print tab's
    filter row, scope='parent'|'child') narrows the result set further --
    e.g. only documents with a given warehouse in their item rows, using
    Frappe's supported child-table filter tuple
    ["Child DocType", "fieldname", "like", "value"]."""
    if not doctype:
        return []
    meta = frappe.get_meta(doctype)
    title_field = meta.title_field if meta.title_field and meta.title_field != 'name' else None
    or_filters = []
    if txt:
        or_filters.append(['name', 'like', f'%{txt}%'])
        if title_field:
            or_filters.append([title_field, 'like', f'%{txt}%'])
    and_filters = []
    filters = frappe.parse_json(filters) if isinstance(filters, str) else (filters or [])
    valid_parent_fields = {f.fieldname for f in meta.fields}
    for row in filters:
        if not row or len(row) < 2:
            continue
        fieldname, value = row[0], row[1]
        scope = row[2] if len(row) > 2 else 'parent'
        child_doctype = row[3] if len(row) > 3 else None
        if value in (None, ''):
            continue
        if scope == 'child' and child_doctype:
            and_filters.append([child_doctype, fieldname, 'like', f'%{value}%'])
        elif fieldname in valid_parent_fields:
            and_filters.append([fieldname, 'like', f'%{value}%'])
    fields = ['name'] + ([title_field] if title_field else [])
    rows = frappe.get_list(
        doctype, filters=and_filters or None, or_filters=or_filters or None, fields=fields,
        limit_page_length=frappe.utils.cint(limit) or 20, order_by='modified desc',
    )
    return [{'name': r.name, 'title': r.get(title_field) if title_field else None} for r in rows]


@frappe.whitelist()
def search_items(txt=None, limit=20):
    """Item search for the Print Label tool's 'By Serial Number' tab --
    search by item code or item name."""
    or_filters = []
    if txt:
        or_filters = [['item_code', 'like', f'%{txt}%'], ['item_name', 'like', f'%{txt}%']]
    rows = frappe.get_list(
        'Item', or_filters=or_filters or None, fields=['item_code', 'item_name'],
        filters={'has_serial_no': 1}, limit_page_length=frappe.utils.cint(limit) or 20, order_by='modified desc',
    )
    return rows


@frappe.whitelist()
def get_serials_for_item(item_code, txt=None, limit=100):
    """Serial No records for a given item, for the Print Label tool's
    'By Serial Number' tab -- lets the user find and print/reprint
    specific serials without first knowing which document they're on."""
    if not item_code:
        return []
    filters = {'item_code': item_code}
    if txt:
        filters['name'] = ['like', f'%{txt}%']
    return frappe.get_list(
        'Serial No', filters=filters, fields=['name', 'warehouse', 'status'],
        limit_page_length=frappe.utils.cint(limit) or 100, order_by='modified desc',
    )


@frappe.whitelist()
def get_print_buttons(doctype):
    """Active Label Templates registered against this DocType, alphabetically
    by template name. Drives the generic 'Labels' button group on every
    form -- a DocType can have any number of active templates (e.g. one
    button for a shipping label, another for a serial-number label), each
    named by its own Print Button Label."""
    if not doctype:
        return []
    return frappe.db.get_all(
        "Label Template",
        filters={"source_doctype": doctype, "status": "Active"},
        fields=["name", "print_button_label", "source_child_doctype", "source_child_table", "printer", "quantity_rule", "quantity_field", "auto_print_on_submit", "print_condition", "page_format", "number_of_ups"],
        order_by="template_name asc",
    )


@frappe.whitelist()
def get_reprint_candidates(source_doctype, source_name):
    """Distinct label identities (serial numbers / label keys) previously
    printed for this exact document, for the Reprint / Damaged Label
    dialog's autocomplete."""
    if not source_doctype or not source_name:
        return []
    return frappe.db.get_all(
        "Label Print Log",
        filters={"source_doctype": source_doctype, "source_name": source_name},
        pluck="serial_no",
        distinct=True,
        order_by="printed_on desc",
        limit=100,
    )


@frappe.whitelist()
def get_child_doctype_info(doctype):
    """Return parent table mappings and fields for a child DocType."""
    if not doctype:
        return {'parents': [], 'fields': []}
    meta = frappe.get_meta(doctype)
    parents = []
    for parent_name in frappe.get_all('DocType', filters={'istable': 0}, pluck='name'):
        try:
            parent_meta = frappe.get_meta(parent_name)
            for field in parent_meta.fields:
                if field.fieldtype == 'Table' and field.options == doctype:
                    parents.append({'parent': parent_name, 'fieldname': field.fieldname, 'label': field.label or field.fieldname})
        except Exception:
            continue
    return {
        'parents': parents,
        'fields': [
            {'value': f.fieldname, 'fieldname': f.fieldname, 'label': f.label or f.fieldname, 'fieldtype': f.fieldtype}
            for f in meta.fields
            if f.fieldname and f.fieldtype not in {'Section Break', 'Column Break', 'Tab Break', 'HTML'}
        ],
    }



OPEN_JOB_STATUSES = ('Queued', 'Printing', 'Paused')


def _job_rows(where='', values=None, limit=6):
    """Print Jobs with label counts taken from the item rows themselves
    (not the job's cached counter fields), newest first."""
    return frappe.db.sql(
        f'''
        select j.name, j.status, j.source_doctype, j.source_name, j.template, j.printer, j.creation,
               count(i.name) as total,
               sum(case when i.status = 'Printed' then 1 else 0 end) as printed,
               max(case when i.status = 'Failed' then i.error_message else null end) as error
        from `tabLabel Print Job` j
        left join `tabLabel Print Job Item` i on i.parent = j.name and i.parenttype = 'Label Print Job'
        where j.docstatus = 1 {where}
        group by j.name, j.status, j.source_doctype, j.source_name, j.template, j.printer, j.creation
        order by j.creation desc
        limit {frappe.utils.cint(limit) or 6}
        ''',
        values or {},
        as_dict=True,
    )


@frappe.whitelist()
def get_dashboard_data():
    """Everything the Label Printing home page shows, in one call."""
    frappe.only_for(tuple(APP_ROLES))
    from frappe.utils import add_days, cint, getdate, nowdate

    today = nowdate()
    start = add_days(today, -13)

    printed_today = frappe.db.count('Label Print Log', {'printed_on': ['>=', today]})
    active_templates = frappe.db.count('Label Template', {'status': 'Active'})

    open_jobs = _job_rows('and j.status in %(statuses)s', {'statuses': OPEN_JOB_STATUSES}, limit=50)
    for job in open_jobs:
        job.total, job.printed = cint(job.total), cint(job.printed)
    unfinished = [j for j in open_jobs if j.total > j.printed]
    pending_labels = sum(j.total - j.printed for j in unfinished)

    recent = _job_rows(limit=6)
    for job in recent:
        job.total, job.printed = cint(job.total), cint(job.printed)

    counts = {
        str(getdate(r.day)): cint(r.labels)
        for r in frappe.db.sql(
            '''select date(printed_on) as day, count(*) as labels from `tabLabel Print Log`
               where printed_on >= %s group by date(printed_on)''',
            start, as_dict=True,
        )
        if r.day
    }
    days = [str(add_days(start, n)) for n in range(14)]

    default_printer = _get_location_printer()
    return {
        'printed_today': printed_today,
        'pending_labels': pending_labels,
        'unfinished_jobs': len(unfinished),
        'active_templates': active_templates,
        'attention': unfinished[:5],
        'recent': recent,
        'daily': {'labels': days, 'values': [counts.get(d, 0) for d in days]},
        'default_printer': frappe.get_doc('Manage Printer', default_printer).as_dict() if default_printer else None,
        'printer_count': frappe.db.count('Manage Printer', {'enabled': 1}),
        'can_manage': bool({'Label Printing Manager', 'Label Printing Administrator', 'System Manager'}.intersection(frappe.get_roles())) or frappe.session.user == 'Administrator',
    }
