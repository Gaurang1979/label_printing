import json

import frappe
from frappe.model.document import Document

from label_printing.layout import object_content, object_fields


class LabelTemplate(Document):
    def validate(self):
        self._bump_version_if_layout_changed()

        if not self.printer:
            frappe.throw("Select a printer for this template.")

        printer = frappe.get_doc("Manage Printer", self.printer)
        if not printer.enabled:
            frappe.throw("The selected printer is disabled.")

        if not self.label_width_mm or not self.label_height_mm or self.label_width_mm <= 0 or self.label_height_mm <= 0:
            frappe.throw("Enter the physical Label Width and Label Height for this template.")
        if (self.get("page_format") or "Roll") == "Roll":
            # a multi-column roll must fit the print head as a whole row
            cols = max(1, frappe.utils.cint(self.number_of_ups) or 1)
            row_width = cols * self.label_width_mm + (cols - 1) * frappe.utils.flt(self.horizontal_gap_mm)
            if printer.maximum_print_width_mm and row_width > printer.maximum_print_width_mm + 0.01:
                frappe.throw(
                    f"The label row is {row_width:g} mm wide ({cols} across), more than {printer.printer_name}'s maximum printable width of {printer.maximum_print_width_mm} mm."
                )
        if not self.objects:
            frappe.throw("Add at least one label object before saving the template.")

        child_fields = set()
        if self.source_child_table:
            meta = frappe.get_meta(self.source_doctype)
            table_field = meta.get_field(self.source_child_table)
            if not table_field or table_field.fieldtype != "Table":
                frappe.throw("Item / Child Table must be a Table field in the selected ERPNext DocType.")
            child_meta = frappe.get_meta(table_field.options)
            child_fields = {f.fieldname for f in child_meta.fields if f.fieldname}

        parent_fields = {f.fieldname for f in frappe.get_meta(self.source_doctype).fields if f.fieldname} | {"name"}

        for row in self.objects:
            if row.x_mm < 0 or row.y_mm < 0:
                frappe.throw(f"Object {row.idx}: X/Y cannot be negative.")
            if row.width_mm < 0 or row.height_mm < 0:
                frappe.throw(f"Object {row.idx}: width/height cannot be negative.")
            if row.x_mm + (row.width_mm or 0) > self.label_width_mm:
                frappe.throw(f"Object {row.idx} exceeds label width.")
            if row.y_mm + (row.height_mm or 0) > self.label_height_mm:
                frappe.throw(f"Object {row.idx} exceeds label height.")
            if row.object_type not in ("Line", "Rectangle", "Image", "Table") and not object_content(row):
                frappe.throw(f"Object {row.idx}: enter some content (text and/or a field).")
            for fieldname in object_fields(row):
                if fieldname not in parent_fields and fieldname not in child_fields:
                    frappe.throw(f"Object {row.idx}: field '{fieldname}' is not available in the selected DocType.")

        if self.status == "Active" and self.print_button_label:
            clash = frappe.db.get_all(
                "Label Template",
                filters={
                    "source_doctype": self.source_doctype,
                    "status": "Active",
                    "name": ["!=", self.name],
                },
                fields=["name", "print_button_label", "template_name"],
            )
            for row in clash:
                effective_label = row.print_button_label or row.template_name
                if effective_label == self.print_button_label:
                    frappe.throw(
                        f"Template {row.name} for {self.source_doctype} already uses the button label \"{self.print_button_label}\". "
                        "Multiple active templates are allowed per DocType, but each needs a distinct button label."
                    )

    def _bump_version_if_layout_changed(self):
        """Increment Version whenever the physical layout changes, so a Label
        Print Job / Label Print Log always records exactly which version of
        the template produced a given label (needed to reprint a damaged
        label against the layout it actually used)."""
        if self.is_new():
            self.version = 1
            return
        before = self.get_doc_before_save()
        if not before:
            return
        if self._layout_signature(before) != self._layout_signature(self):
            self.version = frappe.utils.cint(before.version or 1) + 1

    @staticmethod
    def _layout_signature(doc):
        objects = [
            (
                o.object_type, o.get('content'), o.fieldname, o.fixed_text, o.barcode_type,
                o.get('wrap'), o.get('max_lines'), o.get('shrink_to_fit'), o.get('inverse'), o.get('hide_if_empty'), o.get('show_text'),
                o.x_mm, o.y_mm, o.width_mm, o.height_mm, o.rotation,
                o.font_size, o.alignment, o.data_matrix_scale, o.image_url, o.z_index,
            )
            for o in (doc.objects or [])
        ]
        return json.dumps(
            [doc.label_width_mm, doc.label_height_mm, doc.orientation, doc.number_of_ups, objects],
            default=str,
        )
