// Shared across every Label Printing doctype's list view (see
// doctype_list_js in hooks.py). Adds a reliable, code-guaranteed button to
// the Print Label tool -- not dependent on a workspace shortcut being set
// up, so it always works regardless of whether that manual step was done.
['Label Template', 'Manage Printer', 'Label Print Job', 'Label Print Log', 'Label Printer Rule'].forEach(function (doctype) {
    frappe.listview_settings[doctype] = frappe.listview_settings[doctype] || {};
    // This file is loaded once per Label Printing list view; wrap onload only once.
    if (frappe.listview_settings[doctype].__label_printing_buttons) return;
    frappe.listview_settings[doctype].__label_printing_buttons = true;
    const existing_onload = frappe.listview_settings[doctype].onload;
    frappe.listview_settings[doctype].onload = function (listview) {
        if (existing_onload) existing_onload(listview);
        listview.page.add_inner_button(__('Print Labels'), () => frappe.set_route('print-label'));
        listview.page.add_inner_button(__('Label Printing Home'), () => frappe.set_route('label-printing-home'));
        if (doctype === 'Label Template') listview.page.add_inner_button(__('New from Starter'), () => label_printing.new_from_starter());
    };
});

// Coloured status in the Print Job list instead of plain "Submitted".
frappe.listview_settings['Label Print Job'].add_fields = ['status'];
frappe.listview_settings['Label Print Job'].get_indicator = function (doc) {
    const color = {Completed: 'green', Printing: 'blue', Queued: 'orange', Paused: 'red', Failed: 'red', Cancelled: 'gray'}[doc.status] || 'gray';
    return [__(doc.status), color, 'status,=,' + doc.status];
};
frappe.listview_settings['Label Template'].get_indicator = function (doc) {
    const color = {Active: 'green', Draft: 'orange', 'Pending Approval': 'blue', Archived: 'gray'}[doc.status] || 'gray';
    return [__(doc.status), color, 'status,=,' + doc.status];
};
