"""GS1 element strings (GS1-128, GS1 DataMatrix) and SSCC numbers.

Content is written with the application identifiers in parentheses:

    (01){barcode}(10){batch_no}(17){expiry_date}
    (00){sscc}

Values are normalised and checked before anything is printed: GTINs are
padded to 14 digits and their check digit verified, a 17-digit SSCC gets
its check digit, ISO dates become YYMMDD, fixed-length identifiers are
length-checked.
"""
import re

import frappe
from frappe import _
from frappe.utils import cint

# data length (without the AI) for identifiers of predefined length, by the
# AI's first two digits -- these need no separator after them
FIXED_LENGTH = {
    '00': 18, '01': 14, '02': 14, '03': 14, '04': 16,
    '11': 6, '12': 6, '13': 6, '14': 6, '15': 6, '16': 6, '17': 6, '18': 6, '19': 6,
    '20': 2, '31': 6, '32': 6, '33': 6, '34': 6, '35': 6, '36': 6, '41': 13,
}
DATE_AIS = ('11', '12', '13', '15', '16', '17')
PAIR = re.compile(r'\((\d{2,4})\)([^()]*)')


def check_digit(digits):
    """GS1 mod-10 check digit for a string of digits (without the check digit)."""
    total = 0
    for position, char in enumerate(reversed(digits)):
        total += int(char) * (3 if position % 2 == 0 else 1)
    return str((10 - total % 10) % 10)


def is_fixed(ai):
    return ai[:2] in FIXED_LENGTH


def parse_gs1(text):
    """([(ai, value), ...], error). error is None when the string is valid."""
    text = (text or '').strip()
    pairs = PAIR.findall(text)
    if not pairs or PAIR.sub('', text).strip():
        return [], _('Write GS1 content with the identifiers in brackets, e.g. (01)09521234543213(10)LOT123.')
    parts = []
    for ai, raw in pairs:
        value = raw.strip()
        if ai in ('01', '02'):
            digits = re.sub(r'\D', '', value)
            if len(digits) in (8, 12, 13):
                digits = digits.zfill(14)
            if len(digits) != 14:
                return [], _('({0}) needs a GTIN of 8, 12, 13 or 14 digits; got "{1}".').format(ai, value)
            if check_digit(digits[:-1]) != digits[-1]:
                return [], _('({0}) GTIN {1} has a wrong check digit (expected {2}).').format(ai, digits, check_digit(digits[:-1]))
            value = digits
        elif ai == '00':
            digits = re.sub(r'\D', '', value)
            if len(digits) == 17:
                digits += check_digit(digits)
            if len(digits) != 18:
                return [], _('(00) needs an SSCC of 17 or 18 digits; got "{0}".').format(value)
            if check_digit(digits[:-1]) != digits[-1]:
                return [], _('(00) SSCC {0} has a wrong check digit (expected {1}).').format(digits, check_digit(digits[:-1]))
            value = digits
        elif ai in DATE_AIS:
            iso = re.match(r'^(\d{4})-(\d{2})-(\d{2})', value)
            other = re.match(r'^(\d{2})[-/.](\d{2})[-/.](\d{4})$', value)
            if iso:
                value = iso.group(1)[2:] + iso.group(2) + iso.group(3)
            elif other:
                value = other.group(3)[2:] + other.group(2) + other.group(1)
            if not re.match(r'^\d{6}$', value):
                return [], _('({0}) needs a date as YYMMDD; got "{1}".').format(ai, raw.strip())
        elif is_fixed(ai):
            if len(value) != FIXED_LENGTH[ai[:2]] or not value.isdigit():
                return [], _('({0}) needs exactly {1} digits; got "{2}".').format(ai, FIXED_LENGTH[ai[:2]], value)
        else:
            if not value:
                return [], _('({0}) has no value.').format(ai)
            if len(value) > 90 or re.search(r'[^\x21-\x7e]', value):
                return [], _('({0}) value "{1}" has characters or a length GS1 does not allow.').format(ai, value)
        parts.append((ai, value))
    return parts, None


def element_string(parts, fnc1):
    """AIs + data in one string, with `fnc1` at the start and after every
    variable-length element that is not the last."""
    out = fnc1
    for index, (ai, value) in enumerate(parts):
        out += ai + value
        if not is_fixed(ai) and index < len(parts) - 1:
            out += fnc1
    return out


# ---- SSCC ---------------------------------------------------------------------

SAMPLE_SSCC = '0' + '0952123' + '000000001'


def sscc_for(ctx):
    """The SSCC of one label. A real print draws the next number once and
    remembers it against the document + label identity, so a reprint of
    the same carton carries the same SSCC. Previews never draw a number."""
    if ctx.sample or ctx.parent is None:
        return SAMPLE_SSCC + check_digit(SAMPLE_SSCC)
    key = {
        'source_doctype': ctx.parent.get('doctype'), 'source_name': ctx.parent.get('name'),
        'label_id': str(ctx.serial_no or ctx.parent.get('name')),
    }
    existing = frappe.db.get_value('Label SSCC', key, 'sscc')
    if existing:
        return existing
    if not ctx.allocate:
        return SAMPLE_SSCC + check_digit(SAMPLE_SSCC)

    prefix = re.sub(r'\D', '', str(frappe.db.get_single_value('Label Printing Settings', 'gs1_company_prefix') or ''))
    if not 6 <= len(prefix) <= 12:
        frappe.throw(_('Set your GS1 Company Prefix (6 to 12 digits) in Label Printing Settings before printing SSCC labels.'))
    extension = str(cint(frappe.db.get_single_value('Label Printing Settings', 'sscc_extension_digit')) % 10)
    from frappe.model.naming import getseries

    serial = getseries(f'LABEL-SSCC-{prefix}-', 16 - len(prefix))  # atomic counter in tabSeries
    base = extension + prefix + serial[-(16 - len(prefix)):]
    sscc = base + check_digit(base)
    frappe.get_doc(dict(key, doctype='Label SSCC', sscc=sscc)).insert(ignore_permissions=True)
    return sscc
