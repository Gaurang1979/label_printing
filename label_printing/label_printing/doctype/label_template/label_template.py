import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import cint, flt

from label_printing.layout import object_content, object_fields


class LabelTemplate(Document):
    """Approval and version history live in label_printing.governance
    (hooked through doc_events). This controller checks the template
    itself: lightly while it is being designed, strictly once it is
    Active -- an Active template is what prints."""

    def validate(self):
        if not self.printer:
            frappe.throw(_("Select a printer for this template."))
        if flt(self.label_width_mm) <= 0 or flt(self.label_height_mm) <= 0:
            frappe.throw(_("Enter the physical Label Width and Label Height for this template."))
        self.number_of_ups = max(1, cint(self.number_of_ups) or 1)
        self._set_child_table_field()
        if self.status == "Active":
            self._validate_for_printing()

    def _set_child_table_field(self):
        """Child Table Fieldname follows the chosen child DocType."""
        if not self.source_child_doctype:
            self.source_child_table = None
            return
        table = next(
            (f.fieldname for f in frappe.get_meta(self.source_doctype).fields
             if f.fieldtype == "Table" and f.options == self.source_child_doctype),
            None,
        )
        if not table:
            frappe.throw(_("{0} is not a child table of {1}.").format(self.source_child_doctype, self.source_doctype))
        self.source_child_table = table

    def _validate_for_printing(self):
        printer = frappe.get_doc("Manage Printer", self.printer)
        if not printer.enabled:
            frappe.throw(_("Printer {0} is disabled.").format(self.printer))
        if (self.get("page_format") or "Roll") == "Roll":
            # a multi-column roll must fit the print head as a whole row
            row_width = self.number_of_ups * flt(self.label_width_mm) + (self.number_of_ups - 1) * flt(self.horizontal_gap_mm)
            if flt(printer.maximum_print_width_mm) and row_width > flt(printer.maximum_print_width_mm) + 0.01:
                frappe.throw(_("The label row is {0} mm wide ({1} across), more than printer {2} can print ({3} mm).").format(
                    round(row_width, 1), self.number_of_ups, self.printer, printer.maximum_print_width_mm))
        if not self.objects:
            frappe.throw(_("Add at least one object in the Label Designer before making the template Active."))

        fields = {f.fieldname for f in frappe.get_meta(self.source_doctype).fields if f.fieldname} | {"name"}
        if self.source_child_doctype:
            fields |= {f.fieldname for f in frappe.get_meta(self.source_child_doctype).fields if f.fieldname}
        for row in self.objects:
            if row.object_type not in ("Line", "Rectangle", "Image", "Table") and not object_content(row):
                frappe.throw(_("Object {0} ({1}) has no content.").format(row.idx, row.object_type))
            for fieldname in object_fields(row):
                if fieldname not in fields:
                    frappe.throw(_("Object {0}: field '{1}' does not exist on {2}.").format(row.idx, fieldname, self.source_doctype))
            if flt(row.x_mm) < 0 or flt(row.y_mm) < 0 or flt(row.x_mm) >= flt(self.label_width_mm) or flt(row.y_mm) >= flt(self.label_height_mm):
                frappe.throw(_("Object {0} starts outside the label.").format(row.idx))

        if self.print_button_label:
            clash = frappe.db.get_all(
                "Label Template",
                filters={"source_doctype": self.source_doctype, "status": "Active", "name": ["!=", self.name]},
                fields=["name", "print_button_label", "template_name"],
            )
            for other in clash:
                if (other.print_button_label or other.template_name) == self.print_button_label:
                    frappe.throw(_("Template {0} already uses the button label \"{1}\" for {2}. Give each Active template its own button label.").format(
                        other.name, self.print_button_label, self.source_doctype))
