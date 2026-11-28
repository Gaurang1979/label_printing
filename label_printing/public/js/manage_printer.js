frappe.provide("label_printing"); // each file may load first; never assume another one created the namespace
frappe.ui.form.on("Manage Printer", {
    refresh(frm) {
        frm.trigger("connection_type");
        if (frm.is_new()) return;
        frm.add_custom_button(__("Test Print"), () => {
            if (frm.is_dirty()) return frappe.msgprint(__("Save the printer first, so the test uses the settings you just changed."));
            label_printing.test_print(frm.doc);
        }).removeClass("btn-default").addClass("btn-primary");
        label_printing.show_printer_status(frm);
        frm.add_custom_button(__("Discover Printers"), () => {
            label_printing.browser_print.discover(devices => {
                if (!(devices || []).length) return frappe.msgprint({title:__("Browser Print Devices"),message:__("Zebra Browser Print is running, but it found no printers. Check that the printer is switched on and connected.")});
                const d = new frappe.ui.Dialog({
                    title: __("Printers found on this workstation"),
                    // Two printers of the same model report the same name; their
                    // unique ID tells them apart, so that is what gets saved then.
                    fields: [{fieldname:"device",fieldtype:"Select",label:__("Printer"),reqd:1,
                        options:devices.map(x => {
                            const twin = devices.filter(y => y.name === x.name).length > 1;
                            return {value: twin ? x.uid : x.name, label: twin ? `${x.name} (${x.uid})` : x.name};
                        }),
                        default:(devices.filter(y => y.name === devices[0].name).length > 1 ? devices[0].uid : devices[0].name),
                        description:__("Saved as this printer's Browser Print Printer Name. If two printers have the same name, pick each by its ID and use Test Print to see which one prints.")}],
                    primary_action_label: __("Use This Printer"),
                    primary_action(values) { d.hide(); frm.set_value("browser_print_name", values.device).then(() => frm.save()); },
                });
                d.show();
            });
        }, __("Diagnostics"));
        const maintenance = (command, done) => async () => {
            try {
                const out = await frappe.call({method:"label_printing.print_api.printer_command", args:{printer:frm.doc.name, command}}).then(r => r.message);
                if (!out.sent) {
                    const device = await label_printing.browser_print.resolve_device(out.printer);
                    await label_printing.browser_print.send(device, out.code);
                }
                frappe.msgprint({title:__("Sent to the printer"), indicator:"green", message:done});
            } catch (e) {
                if (e && e.message) frappe.msgprint({title:__("Could not reach the printer"), indicator:"red", message:frappe.utils.escape_html(e.message)});
            }
        };
        frm.add_custom_button(__("Calibrate Labels"), maintenance("calibrate", __("The printer feeds a few labels to measure the label length and gap. Do this after loading a different label roll, or when one print feeds several blank labels.")), __("Diagnostics"));
        frm.add_custom_button(__("Print Printer Settings"), maintenance("config_label", __("The printer prints its current settings (darkness, print method, media type, label length). Compare them with what you expect.")), __("Diagnostics"));
        frm.add_custom_button(__("Configuration Check"), () => {
            frappe.call({method:"label_printing.api.get_printer",args:{printer:frm.doc.name},callback:r=>{
                if(r.message) frappe.msgprint({title:__("Printer Configuration"),message:`<pre>${frappe.utils.escape_html(JSON.stringify(r.message,null,2))}</pre>`});
            }});
        }, __("Diagnostics"));
    },
    printer_language(frm) { frm.trigger("connection_type"); },
    printer_model(frm) {
        if (frm.doc.printer_model === "Zebra ZD230") {
            frm.set_value("manufacturer", "Zebra");
            frm.set_value("dpi", "203");
            frm.set_value("print_speed", "4");
            frm.set_value("darkness", 20);
            frm.set_value("print_method", "Direct Thermal");
            frm.set_value("connection_type", "Browser Print - USB");
            frm.set_value("codepage", "0");
        }
    },
    connection_type(frm) {
        const server = frm.doc.connection_type === label_printing.SERVER_CONNECTION;
        const network = server || frm.doc.connection_type === "Browser Print - Network";
        frm.toggle_display("ip_address", network);
        frm.toggle_display("port", network);
        frm.toggle_display("browser_print_name", !network);
        // Zebra Browser Print only drives Zebra printers; other languages need the server connection.
        if (!server && frm.doc.printer_language && frm.doc.printer_language !== "ZPL") {
            frappe.show_alert({message: __("{0} printers are printed by the server: set Connection Type to Network - Direct from Server.", [frm.doc.printer_language]), indicator: "orange"});
        }
    }
});

// Connection badge at the top of the form: is Zebra Browser Print reachable
// from THIS workstation, and can it see this printer?
label_printing.show_printer_status = async function(frm) {
    const name = frm.doc.name;
    const set = (text, color) => { if (frm.doc.name === name) frm.dashboard.set_headline_alert(frappe.utils.escape_html(text), color); };
    if (!frm.doc.enabled) return set(__("This printer is disabled."), "gray");
    if (frm.doc.connection_type === label_printing.SERVER_CONNECTION) {
        return set(__("Printed by the ERPNext server at {0}:{1} ({2}). Use Test Print to check the server can reach it.", [frm.doc.ip_address || "?", cint(frm.doc.port) || 9100, frm.doc.printer_language || "ZPL"]), "blue");
    }
    try {
        const device = await label_printing.browser_print.resolve_device(frm.doc);
        set(__("Connected on this workstation: {0}", [device.name || device.uid]), "green");
    } catch (e) {
        set((e && e.message) || String(e), "red");
    }
};
