import frappe
from frappe import _
from frappe.model.document import Document


class ManagePrinter(Document):
    def validate(self):
        if self.connection_type in ("Browser Print - Network", "Network - Direct from Server") and not self.ip_address:
            frappe.throw(_("IP Address is required for {0}.").format(self.connection_type))

    def on_update(self):
        # One default printer per location: the one saved last wins, rather
        # than refusing the save and leaving the user to hunt for the other.
        if not (self.enabled and self.is_default_for_location):
            return
        others = frappe.db.get_all(
            "Manage Printer",
            filters={"branch": self.branch, "is_default_for_location": 1, "name": ["!=", self.name]},
            pluck="name",
        )
        for name in others:
            frappe.db.set_value("Manage Printer", name, "is_default_for_location", 0)
        if others:
            frappe.msgprint(_("{0} is now the default printer for {1} (was: {2}).").format(self.name, self.branch, ", ".join(others)), alert=True)
