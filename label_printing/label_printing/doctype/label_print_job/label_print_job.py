import frappe
from frappe.model.document import Document


class LabelPrintJob(Document):
    def validate(self):
        self.total_labels = len(self.items or [])
        self.printed_labels = len([r for r in (self.items or []) if r.status == "Printed"])
        self.pending_labels = self.total_labels - self.printed_labels
        if self.template and not self.template_version:
            # set once: a job keeps printing the template version it was created with
            self.template_version = frappe.db.get_value("Label Template", self.template, "version") or 1

    def before_submit(self):
        # Set here (not via self.save() inside on_submit, which re-saved an
        # already-submitted document and tripped Frappe's update-after-submit
        # validation).
        for row in self.items or []:
            if not row.status:
                row.status = "Pending"
        self.status = "Queued"
