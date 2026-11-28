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
SPECIAL_FIELDS = ('label_no', 'label_count', 'today', 'now', 'user', 'label_id')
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

    def __init__(self, parent=None, row=None, serial_no=None, label_no=1, label_count=1):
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


def sample_value(obj):
    if obj.get('object_type') == 'Barcode' and (obj.get('barcode_type') or '') in NUMERIC_BARCODES:
        return {'EAN-8': '1234567', 'EAN-13': '123456789012', 'UPC-A': '12345678901', 'UPC-E': '123456', 'ITF': '1234567890'}[obj.get('barcode_type')]
    return 'SAMPLE-0001'


def resolve_template(template, ctx):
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
                el.update({
                    'value': value, 'barcode_type': obj.get('barcode_type') or 'Code 128',
                    'scale': cint(obj.get('data_matrix_scale')),
                    'show_text': obj.get('show_text') is None or bool(cint(obj.get('show_text'))),
                })
            else:
                _text_element(obj, el, text)
        elements.append(el)
    elements.sort(key=lambda e: (e['z'], e['i']))
    return elements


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
