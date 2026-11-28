frappe.provide("label_printing"); // each file may load first; never assume another one created the namespace
// Doctype-specific wiring only. The actual execution logic
// (label_printing.execute_job_by_name / preview_pending) lives in the
// globally-loaded label_printing.js.
frappe.ui.form.on("Label Print Job", {
    refresh(frm) {
        if (frm.is_new()) return;
        const items = frm.doc.items || [];
        const total = items.length;
        const printed = items.filter(r => r.status === "Printed").length;
        const failed = items.filter(r => r.status === "Failed");
        const open = frm.doc.docstatus === 1 && ["Queued", "Printing", "Paused"].includes(frm.doc.status) && printed < total;

        // Real status instead of the generic "Submitted".
        const color = {Completed: "green", Printing: "blue", Queued: "orange", Paused: "red", Failed: "red", Cancelled: "gray"}[frm.doc.status] || "gray";
        if (frm.doc.docstatus === 1) frm.page.set_indicator(__(frm.doc.status), color);

        if (total) {
            frm.dashboard.add_progress(__("Labels printed"), Math.round(printed / total * 100), __("{0} of {1} labels printed", [printed, total]));
        }
        if (failed.length) {
            const first = failed[0];
            frm.dashboard.set_headline_alert(
                __("{0} label(s) failed. Last error at {1}: {2}", [failed.length, frappe.utils.escape_html(first.serial_no), frappe.utils.escape_html(first.error_message || __("unknown error"))]),
                "red"
            );
        } else if (open) {
            frm.dashboard.set_headline_alert(__("{0} label(s) still to print. Use Print / Resume to continue.", [total - printed]), "orange");
        }

        if (open) {
            frm.add_custom_button(__("Print / Resume"), () => label_printing.execute_job_by_name(frm.doc.name, frm)).removeClass("btn-default").addClass("btn-primary");
            frm.add_custom_button(__("Print as PDF"), () => label_printing.execute_job_pdf_by_name(frm.doc.name, frm));
            frm.add_custom_button(__("Preview ZPL"), () => label_printing.preview_pending(frm));
        }

        // Tint failed / printed rows in the grid so problems stand out.
        setTimeout(() => {
            const grid = frm.fields_dict.items && frm.fields_dict.items.grid;
            ((grid && grid.grid_rows) || []).forEach(gr => {
                if (!gr.doc || !gr.row) return;
                gr.row.css("background-color", gr.doc.status === "Failed" ? "rgba(220,50,50,.08)" : "");
            });
        }, 200);
    }
});
