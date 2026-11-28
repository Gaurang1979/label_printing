"""Label layout engine: one place that turns a Label Template plus a
document into a flat list of resolved elements. The ZPL renderer
(print_api.render_label), the PDF renderer (pdf_render) and the on-screen
previews (designer + Print Label page) all consume that same list, so what
is designed is what prints.

Object content is a small template string:

    {customer_name}                 a field of the document or its row
    Qty: {qty} {uom}                text mixed with fields
    {customer.tax_id}               a field of a linked document (up to 3 hops)
    {posting_date|date:dd-MM-yyyy}  formatted
    {item_name|upper|trim:20}       filters can be chained
    Carton {label_no} of {label_count}

Older objects that only have `fieldname` / `fixed_text` keep working: they
are read as `{fieldname}` / the fixed text.
"""
import html
import re

import frappe
from frappe.utils import cint, flt

PLACEHOLDER = re.compile(r'\{\s*([A-Za-z_][\w.]*)\s*((?:\|[^{}|]*)*)\}')
SERIAL_FIELDS = ('serial_no', 'serial_and_batch_bundle')
SPECIAL_FIELDS = ('label_no', 'label_count', 'today', 'now', 'user', 'label_id', 'sscc')
CODE_TYPES = ('Barcode', 'QR Code', 'DataMatrix', 'PDF417', 'Aztec')
NUMERIC_BARCODES = ('EAN-8', 'EAN-13', 'UPC-A', 'UPC-E', 'ITF')
MAX_LINK_HOPS = 3
BASE_DPI = 203  # font sizes / line thickness are stored in dots at 203 dpi (8 dots per mm)
AVG_CHAR_WIDTH = 0.52  # of the font height, for Zebra font 0 -- used only to estimate fit


def object_content(obj):
    """The content template of an object, reading pre-content objects too."""
    content = obj.get('content')
    if content:
        return content
    if obj.get('fieldname'):
        return '{' + obj.get('fieldname') + '}'
    return obj.get('fixed_text') or ''


def content_paths(content):
    return [m.group(1) for m in PLACEHOLDER.finditer(content or '')]


def object_fields(obj):
    """Root fieldnames an object reads from the document / row (specials
    such as {label_no} excluded) -- used for validation and for the
    'missing values' warnings on the Print Label page."""
    if obj.get('object_type') in ('Line', 'Rectangle', 'Image'):
        return []
    seen = []
    if obj.get('object_type') == 'Table':
        return seen  # columns read the table's rows, checked when printing
    for path in content_paths(object_content(obj)):
        root = path.split('.')[0]
        if root not in SPECIAL_FIELDS and root not in seen:
            seen.append(root)
    return seen


def clean_text(value):
    """Plain text from a field value: address / text-editor fields carry
    HTML (<br>, <p>, &amp;), which must never reach a label as markup."""
    text = '' if value is None else str(value)
    if '<' in text and '>' in text:
        text = re.sub(r'(?i)<\s*br\s*/?\s*>|</\s*(p|div|li|tr|h[1-6])\s*>', '\n', text)
        text = re.sub(r'<[^>]+>', '', text)
    if '&' in text:
        text = html.unescape(text)
    text = text.replace('\r\n', '\n').replace('\r', '\n').replace('\xa0', ' ')
    return '\n'.join(line.strip() for line in text.split('\n') if line.strip())


class LabelContext:
    """Resolves placeholders for one label."""

    def __init__(self, parent=None, row=None, serial_no=None, label_no=1, label_count=1, allocate=False):
        # allocate: this is a real print, so numbers that must be unique
        # (SSCC) may be drawn; previews only ever read existing ones.
        self.allocate = allocate
        self.parent = parent
        self.row = row
        self.serial_no = serial_no
        self.label_no = cint(label_no) or 1
        self.label_count = cint(label_count) or 1
        self.sample = parent is None  # no document: placeholders are shown as themselves
        self._link_cache = {}

    # -- raw values ---------------------------------------------------------
    def _special(self, name):
        if name == 'label_no':
            return self.label_no
        if name == 'label_count':
            return self.label_count
        if name == 'label_id':
            return self.serial_no or (self.parent.get('name') if self.parent else '')
        if name == 'today':
            return frappe.utils.nowdate()
        if name == 'now':
            return frappe.utils.now_datetime()
        if name == 'user':
            return frappe.utils.get_fullname(frappe.session.user)
        if name == 'sscc':
            from .gs1 import sscc_for

            return sscc_for(self)

    def raw(self, path):
        """(value, docfield or None). The row wins over the document when
        both have the field, exactly as labels have always resolved."""
        parts = path.split('.')
        head = parts[0]
        if head in SPECIAL_FIELDS and len(parts) == 1:
            fieldtype = {'today': 'Date', 'now': 'Datetime'}.get(head)
            return self._special(head), (frappe._dict(fieldtype=fieldtype) if fieldtype else None)
        # On a per-serial label the row's serial_no holds EVERY serial of the
        # row and serial_and_batch_bundle the bundle ID; one label wants the
        # one serial it is printed for.
        if self.serial_no and head in SERIAL_FIELDS and len(parts) == 1:
            return self.serial_no, None
        doc = self.parent
        if self.row is not None and self.row.get(head) is not None:
            doc = self.row
        if doc is None:
            return None, None
        value = doc.get(head)
        doctype = doc.get('doctype')
        df = frappe.get_meta(doctype).get_field(head) if doctype else None
        for part in parts[1:1 + MAX_LINK_HOPS]:
            if not value or not df or df.fieldtype != 'Link' or not df.options:
                return None, None
            key = (df.options, value, part)
            if key not in self._link_cache:
                link_meta = frappe.get_meta(df.options)
                valid = part == 'name' or link_meta.get_field(part)
                self._link_cache[key] = frappe.db.get_value(df.options, value, part) if valid else None
            doctype, value = df.options, self._link_cache[key]
            df = frappe.get_meta(doctype).get_field(part)
        return value, df

    # -- formatting ---------------------------------------------------------
    def _currency(self):
        for doc in (self.row, self.parent):
            if doc is not None and doc.get('currency'):
                return doc.get('currency')

    def _default_format(self, value, df):
        fieldtype = df.fieldtype if df else None
        if fieldtype == 'Date':
            return frappe.utils.formatdate(value)
        if fieldtype == 'Datetime':
            return frappe.utils.format_datetime(value)
        if fieldtype == 'Currency':
            return frappe.utils.fmt_money(value, precision=2)
        if fieldtype in ('Float', 'Percent') or isinstance(value, float):
            return ('%.6f' % flt(value)).rstrip('0').rstrip('.')
        return clean_text(value)

    def _apply_filter(self, value, name, arg, df):
        if name == 'date':
            return frappe.utils.formatdate(value, arg or None)
        if name == 'datetime':
            return frappe.utils.format_datetime(value, arg or None)
        if name == 'time':
            return frappe.utils.format_time(value, arg or None)
        if name == 'number':
            return frappe.utils.fmt_money(flt(value), precision=cint(arg) if arg else 2)
        if name == 'int':
            return str(cint(value))
        if name == 'currency':
            return frappe.utils.fmt_money(flt(value), currency=arg or self._currency())
        text = value if isinstance(value, str) else self._default_format(value, df)
        if name == 'upper':
            return text.upper()
        if name == 'lower':
            return text.lower()
        if name == 'title':
            return text.title()
        if name == 'trim':
            return text[:max(0, cint(arg))] if arg else text.strip()
        if name == 'pad':
            return text.zfill(cint(arg)) if arg else text
        if name == 'line':  # {address_display|line:1} -> first line only
            lines = text.split('\n')
            n = cint(arg) or 1
            return lines[n - 1] if 0 < n <= len(lines) else ''
        return text

    def value(self, path, filters='', raw_output=False):
        value, df = self.raw(path)
        if value is None or value == '':
            return ''
        names = [f for f in (filters or '').split('|') if f.strip()]
        if not names:
            # Codes must carry the stored value exactly; text gets readable defaults.
            return str(value) if raw_output else self._default_format(value, df)
        for spec in names:
            name, _, arg = spec.strip().partition(':')
            try:
                value = self._apply_filter(value, name.strip().lower(), arg.strip(), df)
            except Exception:
                value = str(value)
            df = None
        return '' if value is None else str(value)

    def render(self, content, raw_output=False):
        """(text, placeholder_count, empty_count)."""
        stats = {'total': 0, 'empty': 0}

        def sub(match):
            stats['total'] += 1
            if self.sample:
                return '{' + match.group(1) + '}'
            text = self.value(match.group(1), match.group(2), raw_output)
            if text == '':
                stats['empty'] += 1
            return text

        return PLACEHOLDER.sub(sub, content or ''), stats['total'], stats['empty']


CLAUSE = re.compile(r'^\s*(!)?\s*([A-Za-z_][\w.]*)\s*(?:(==|=|!=|>=|<=|>|<|not\s+in|in|contains)\s*(.*))?$', re.I)


def _number(value):
    try:
        return float(str(value).replace(',', ''))
    except (TypeError, ValueError):
        return None


def evaluate_condition(expression, ctx):
    """Tiny, safe condition language (no eval) for 'print this only when':

        is_return                      field has a value
        !batch_no                      field is empty
        company = Acme Ltd             also != > < >= <=
        shipping_rule in Air, Express  also: not in
        customer.territory = Export    linked fields work
        item_name contains FRAGILE
        a = 1 and b != 2               clauses joined with 'and'

    Unknown or malformed text counts as true: a typo must never silently
    remove something from a label."""
    expression = (expression or '').strip()
    if not expression or ctx.sample:
        return True
    for clause in re.split(r'\s+and\s+', expression, flags=re.I):
        match = CLAUSE.match(clause)
        if not match:
            continue
        negate, path, op, expected = match.groups()
        value, _df = ctx.raw(path)
        empty = value is None or value == '' or value == 0
        if not op:
            ok = not empty
        else:
            op = ' '.join(op.lower().split())
            expected = (expected or '').strip().strip('"\'')
            text = '' if value is None else str(value).strip()
            left, right = _number(value), _number(expected)
            numeric = left is not None and right is not None
            if op in ('=', '=='):
                ok = left == right if numeric else text.lower() == expected.lower()
            elif op == '!=':
                ok = left != right if numeric else text.lower() != expected.lower()
            elif op in ('>', '<', '>=', '<='):
                if not numeric:
                    left, right = text, expected
                ok = {'>': left > right, '<': left < right, '>=': left >= right, '<=': left <= right}[op]
            elif op in ('in', 'not in'):
                options = [o.strip().strip('"\'').lower() for o in expected.split(',')]
                ok = (text.lower() in options) == (op == 'in')
            else:  # contains
                ok = expected.lower() in text.lower()
        if negate:
            ok = not ok
        if not ok:
            return False
    return True


def _clip(text, width_mm, font_mm):
    chars = max(1, int(width_mm / (font_mm * AVG_CHAR_WIDTH))) if width_mm else len(text)
    return text if len(text) <= chars else text[:max(1, chars - 1)].rstrip() + '.'


def parse_columns(spec):
    """Table columns, one per line: Heading | Content | Width mm | Align."""
    columns = []
    for line in (spec or '').split('\n'):
        # split on | between columns, but not the | of a filter inside {field|format}
        parts = [p.strip() for p in re.split(r'\|(?![^{}]*\})', line)]
        if len(parts) < 2 or not (parts[0] or parts[1]):
            continue
        align = (parts[3] if len(parts) > 3 else '').capitalize()
        columns.append({'heading': parts[0], 'content': parts[1], 'width': flt(parts[2]) if len(parts) > 2 else 0,
                        'align': align if align in ('Left', 'Center', 'Right') else 'Left'})
    return columns


def _table_elements(obj, el, template, ctx):
    """A Table object expands into plain text / box elements -- a heading
    row plus one row per child row -- so every output draws it without
    knowing what a table is."""
    columns = parse_columns(object_content(obj))
    if not columns:
        return []
    font = cint(obj.get('font_size')) or 22
    font_mm = font / 8.0
    row_h = round(font_mm * 1.4, 2)
    width = el['w'] or 60
    fixed = sum(c['width'] for c in columns)
    flexible = [c for c in columns if not c['width']]
    for c in flexible:
        c['width'] = max(4, (width - fixed) / len(flexible))
    scale = width / max(1e-6, sum(c['width'] for c in columns))
    max_rows = cint(obj.get('max_lines')) or max(1, int((el['h'] or row_h * 6) / row_h) - 1)

    if ctx.sample:
        rows = [None, None]
    else:
        table_field = obj.get('table_field') or template.get('source_child_table')
        if not table_field and ctx.parent.get('doctype'):
            table_field = next((f.fieldname for f in frappe.get_meta(ctx.parent.get('doctype')).fields if f.fieldtype == 'Table'), None)
        rows = list(ctx.parent.get(table_field) or []) if table_field else []
    more = 0
    if len(rows) > max_rows:
        more = len(rows) - (max_rows - 1)
        rows = rows[:max_rows - 1]

    out, part = [], 0

    def cell(text, x, y, w, align, inverse=False):
        nonlocal part
        part += 1
        out.append({
            'i': el['i'], 'part': part, 'type': 'Text', 'x': round(x, 2), 'y': round(y, 2), 'w': round(w, 2), 'h': row_h,
            'rotation': '0', 'z': el['z'], 'text': _clip(text, w - 1, font_mm), 'font': font, 'font_mm': round(font_mm, 2),
            'align': align, 'wrap': False, 'max_lines': 1, 'inverse': inverse,
        })

    x = el['x']
    for c in columns:
        w = c['width'] * scale
        cell(c['heading'], x, el['y'], w, c['align'], inverse=True)
        x += w
    y = el['y'] + row_h
    for row in rows:
        row_ctx = ctx if row is None else LabelContext(ctx.parent, row, ctx.serial_no, ctx.label_no, ctx.label_count)
        x = el['x']
        for c in columns:
            w = c['width'] * scale
            text, _total, _empty = row_ctx.render(c['content'])
            cell(' '.join(text.split()), x + 0.5, y + 0.3, w - 0.5, c['align'])
            x += w
        y += row_h
    if more:
        cell(f'+ {more} more', el['x'] + 0.5, y + 0.3, width - 0.5, 'Left')
        y += row_h
    part += 1
    out.append({'i': el['i'], 'part': part, 'type': 'Rectangle', 'x': el['x'], 'y': el['y'], 'w': width, 'h': round(y - el['y'], 2),
                'rotation': '0', 'z': el['z'], 'thickness': 1})
    return out


def _wrap_estimate(text, chars_per_line):
    """Rough line count if `text` is wrapped at `chars_per_line`."""
    lines = 0
    chars_per_line = max(1, chars_per_line)
    for paragraph in text.split('\n'):
        length = 0
        count = 1
        for word in paragraph.split(' '):
            need = len(word) + (1 if length else 0)
            if length and length + need > chars_per_line:
                count += 1
                length = len(word)
            else:
                length += need
            while length > chars_per_line:  # a single word longer than the line
                count += 1
                length -= chars_per_line
        lines += count
    return max(1, lines)


def _text_element(obj, el, text):
    font = cint(obj.get('font_size')) or 28
    wrap = bool(cint(obj.get('wrap')))
    width_mm, height_mm = el['w'], el['h']
    if not wrap:
        text = ' '.join(part for part in text.split('\n') if part)

    def fits(size):
        font_mm = size / 8.0
        chars = int(width_mm / (font_mm * AVG_CHAR_WIDTH)) if width_mm else 10 ** 6
        if not wrap:
            return len(text) <= chars
        max_lines = cint(obj.get('max_lines')) or max(1, int(height_mm / (font_mm * 1.1)) if height_mm else 1)
        return _wrap_estimate(text, chars) <= max_lines

    if cint(obj.get('shrink_to_fit')) and width_mm:
        while font > 12 and not fits(font):
            font -= 1

    font_mm = font / 8.0
    max_lines = 1
    if wrap:
        max_lines = cint(obj.get('max_lines')) or max(1, int(height_mm / (font_mm * 1.1)) if height_mm else 1)
    el.update({
        'text': text, 'font': font, 'font_mm': round(font_mm, 2),
        'align': obj.get('alignment') or 'Left', 'wrap': wrap, 'max_lines': max_lines,
        'inverse': bool(cint(obj.get('inverse'))),
    })


def sample_gs1():
    return '(01)09521234543213(10)LOT123'


def sample_value(obj):
    if obj.get('object_type') == 'Barcode' and (obj.get('barcode_type') or '') in NUMERIC_BARCODES:
        return {'EAN-8': '1234567', 'EAN-13': '123456789012', 'UPC-A': '12345678901', 'UPC-E': '123456', 'ITF': '1234567890'}[obj.get('barcode_type')]
    return 'SAMPLE-0001'


class LabelError(frappe.ValidationError):
    pass


def resolve_template(template, ctx, strict=False):
    """Flat, ordered list of elements (dicts, mm units) ready to draw.

    Common keys: i (index of the source object), type, x, y, w, h,
    rotation, z. Text adds text/font/align/wrap/max_lines/inverse; codes
    add value/barcode_type/scale/show_text; Line/Rectangle add thickness;
    Image adds image_url.
    """
    elements = []
    per_row = bool(template.get('source_child_table'))
    for index, obj in enumerate(template.get('objects') or []):
        object_type = obj.get('object_type')
        el = {
            'i': index, 'type': object_type,
            'x': flt(obj.get('x_mm')), 'y': flt(obj.get('y_mm')),
            'w': flt(obj.get('width_mm')), 'h': flt(obj.get('height_mm')),
            'rotation': str(obj.get('rotation') or '0'), 'z': cint(obj.get('z_index')) or 1,
        }
        if not evaluate_condition(obj.get('print_condition'), ctx):
            continue
        if object_type == 'Table':
            elements.extend(_table_elements(obj, el, template, ctx))
            continue
        if object_type in ('Line', 'Rectangle'):
            el['thickness'] = cint(obj.get('font_size')) or 2
        elif object_type == 'Image':
            if not obj.get('image_url'):
                continue
            el['image_url'] = obj.get('image_url')
        else:
            is_code = object_type in CODE_TYPES
            text, total, empty = ctx.render(object_content(obj), raw_output=is_code)
            # Objects made before content templates existed: on a per-row /
            # per-serial template a 2D code always carried the label's own
            # identity. Objects with explicit content print what they say.
            if (object_type in ('DataMatrix', 'QR Code') and per_row and ctx.serial_no
                    and not obj.get('content')):
                text = str(ctx.serial_no)
            if ctx.sample and is_code:
                text = sample_value(obj) if total else text
            if cint(obj.get('hide_if_empty')) and total and empty == total:
                continue
            if is_code:
                value = ' '.join(text.split())
                if not value:
                    continue  # an empty barcode is not printable
                if (object_type == 'Barcode' and obj.get('barcode_type') == 'GS1-128') or (object_type == 'DataMatrix' and cint(obj.get('gs1'))):
                    from .gs1 import parse_gs1

                    parts, error = parse_gs1(sample_gs1() if ctx.sample else text)
                    if error:
                        if strict:
                            raise LabelError(f'{object_type} "{text}": {error}')
                        el['error'] = error
                    else:
                        value = ''.join(f'({ai}){data}' for ai, data in parts)
                        el.update({'gs1': True, 'gs1_parts': parts})
                el.update({
                    'value': value, 'barcode_type': obj.get('barcode_type') or 'Code 128',
                    'scale': cint(obj.get('data_matrix_scale')),
                    'show_text': obj.get('show_text') is None or bool(cint(obj.get('show_text'))),
                })
            else:
                _text_element(obj, el, text)
        elements.append(el)
    elements.sort(key=lambda e: (e['z'], e['i'], e.get('part', 0)))
    return elements


SHEET_SIZES = {'A4 Sheet': (210.0, 297.0), 'Letter Sheet': (215.9, 279.4)}


def media_layout(template):
    """How labels sit on the physical media.

    Roll: `cols` labels side by side across the roll; one row at a time
    goes to the printer (the row is the 'page').
    Sheet: `cols` x `rows` labels on an A4 / Letter / custom page, with
    margins from the sheet edge -- for normal printers, PDF only.
    """
    width, height = flt(template.get('label_width_mm')), flt(template.get('label_height_mm'))
    cols = max(1, cint(template.get('number_of_ups')) or 1)
    hgap, vgap = max(0.0, flt(template.get('horizontal_gap_mm'))), max(0.0, flt(template.get('vertical_gap_mm')))
    page_format = template.get('page_format') or 'Roll'
    if page_format == 'Roll':
        return frappe._dict(kind='roll', cols=cols, rows=1, w=width, h=height, hgap=hgap, vgap=vgap,
                            page_w=cols * width + (cols - 1) * hgap, page_h=height, margin_left=0.0, margin_top=0.0)
    page_w, page_h = SHEET_SIZES.get(page_format) or (flt(template.get('sheet_width_mm')) or 210.0, flt(template.get('sheet_height_mm')) or 297.0)
    return frappe._dict(kind='sheet', cols=cols, rows=max(1, cint(template.get('sheet_rows')) or 1), w=width, h=height, hgap=hgap, vgap=vgap,
                        page_w=page_w, page_h=page_h, margin_left=max(0.0, flt(template.get('sheet_margin_left_mm'))),
                        margin_top=max(0.0, flt(template.get('sheet_margin_top_mm'))))


def offset_elements(elements, dx, dy=0.0):
    """Copies of `elements` moved by (dx, dy) mm -- used to place the 2nd,
    3rd ... label of a multi-column row."""
    if not dx and not dy:
        return elements
    return [dict(el, x=el['x'] + dx, y=el['y'] + dy) for el in elements]


def as_template(data):
    """A Label Template as attribute-style dicts, from a saved document, a
    form's unsaved doc JSON, or a plain dict."""
    if isinstance(data, str):
        data = frappe.parse_json(data)
    if hasattr(data, 'as_dict'):
        data = data.as_dict()
    template = frappe._dict(data or {})
    template.objects = [frappe._dict(o) for o in (template.get('objects') or [])]
    return template
