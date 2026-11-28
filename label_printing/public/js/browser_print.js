frappe.provide('label_printing.browser_print');

// Talks straight to the Zebra Browser Print agent running on this
// workstation (its local HTTP service on 127.0.0.1), so printing does NOT
// depend on Zebra's BrowserPrint-x.y.z.min.js SDK being loaded on the page.
//
// This used to check `typeof BrowserPrint !== 'undefined'` -- but the SDK
// was never shipped with / included by this app, so that global never
// existed and every print attempt stopped at "Zebra Browser Print is not
// detected", whether or not the agent was actually running.
//
// Agent endpoints (same ones the SDK uses):
//   GET  {base}/available          -> {"printer": [ {name, uid, connection, deviceType, provider, manufacturer, version}, ... ]}
//   POST {base}/write              <- {"device": {...}, "data": "<zpl>"}
// served on http://127.0.0.1:9100 and https://127.0.0.1:9101.
// Content-Type is text/plain on purpose: it keeps the request "simple", so
// the browser sends no CORS preflight (which the agent does not answer).
label_printing.browser_print = {
    _base: null,
    _printers: [],
    TIMEOUT_MS: 6000,        // sending a label
    DISCOVER_TIMEOUT_MS: 2500, // looking for the agent: four addresses are tried, so keep each short

    _candidates() {
        const http = ['http://127.0.0.1:9100', 'http://localhost:9100'];
        const https = ['https://127.0.0.1:9101', 'https://localhost:9101'];
        // On an https site try the https port first (works once the agent's
        // certificate has been accepted), then plain http on loopback, which
        // Chrome / Edge / Firefox allow from secure pages.
        return window.location.protocol === 'https:' ? https.concat(http) : http.concat(https);
    },

    async _fetch(url, options, timeout) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeout || this.TIMEOUT_MS);
        try {
            const res = await fetch(url, Object.assign({
                headers: {'Content-Type': 'text/plain;charset=UTF-8'},
                signal: controller.signal,
            }, options || {}));
            if (!res.ok) {
                const body = await res.text().catch(() => '');
                throw new Error(body || `HTTP ${res.status}`);
            }
            return res;
        } finally {
            clearTimeout(timer);
        }
    },

    // Finds the running agent and returns its device list. Throws a readable
    // Error when the agent cannot be reached at all.
    async list_devices() {
        const bases = this._base ? [this._base] : this._candidates();
        for (const base of bases) {
            try {
                const res = await this._fetch(`${base}/available`, {method: 'GET'}, this.DISCOVER_TIMEOUT_MS);
                const data = await res.json().catch(() => ({}));
                this._base = base;
                this._printers = (data && data.printer) || [];
                return this._printers;
            } catch (e) {
                // try the next endpoint
            }
        }
        this._base = null;
        throw new Error(this.not_running_message());
    },

    not_running_message() {
        let msg = __('Could not reach Zebra Browser Print on this computer. Make sure the Zebra Browser Print application is installed and running on this workstation, then try again.');
        if (window.location.protocol === 'https:') {
            msg += ' ' + __('If it is running: open https://127.0.0.1:9101/ssl_support once in this browser and accept the certificate, and allow this site to access devices on the local network if the browser asks.');
        }
        return msg;
    },

    async is_running() {
        try { await this.list_devices(); return true; } catch (e) { return false; }
    },

    // Picks the Browser Print device for a Manage Printer record:
    //  - Network printers are addressed by IP:port (no local name needed);
    //  - otherwise by the configured Browser Print Printer Name / UID;
    //  - if no name is configured and exactly one printer is attached to
    //    this workstation, that one is used.
    async resolve_device(printer) {
        printer = printer || {};
        const devices = await this.list_devices();
        const norm = v => String(v || '').trim().toLowerCase();

        if (printer.connection_type === 'Browser Print - Network' && printer.ip_address) {
            const uid = `${String(printer.ip_address).trim()}:${cint(printer.port) || 9100}`;
            return devices.find(d => norm(d.uid) === norm(uid)) || {
                name: uid, uid, connection: 'network', deviceType: 'printer', version: 2,
                provider: 'com.zebra.ds.webdriver.desktop.provider.DefaultDeviceProvider',
                manufacturer: 'Zebra Technologies',
            };
        }

        const wanted = norm(printer.browser_print_name);
        if (wanted) {
            const device = devices.find(d => norm(d.name) === wanted || norm(d.uid) === wanted)
                || devices.find(d => norm(d.name).includes(wanted));
            if (device) return device;
            const found = devices.map(d => d.name).filter(Boolean).join(', ') || __('none');
            throw new Error(__('Printer "{0}" was not found by Zebra Browser Print on this workstation. Printers found: {1}. Check the Browser Print Printer Name on Manage Printer {2} (use Diagnostics > Discover Printers).', [printer.browser_print_name, found, printer.name || '']));
        }
        if (devices.length === 1) return devices[0];
        if (!devices.length) throw new Error(__('Zebra Browser Print is running but found no printers. Check that the printer is switched on and connected.'));
        throw new Error(__('Several printers are attached to this workstation ({0}). Set the Browser Print Printer Name on Manage Printer {1}.', [devices.map(d => d.name).join(', '), printer.name || '']));
    },

    async send(device, zpl) {
        if (!device) throw new Error(__('No Zebra printer is selected.'));
        if (!zpl) throw new Error(__('Nothing to print: the label rendered empty.'));
        if (!this._base) await this.list_devices();
        try {
            await this._fetch(`${this._base}/write`, {method: 'POST', body: JSON.stringify({device, data: zpl})});
        } catch (e) {
            throw new Error(__('Sending to printer "{0}" failed: {1}', [device.name || device.uid || '', (e && e.message) || String(e)]));
        }
    },

    // ---- Backwards-compatible callback API --------------------------------
    available() {
        // Kept for older callers. Reachability can only be known by asking
        // the agent (see is_running / list_devices), so this no longer gates
        // anything on the SDK global.
        return true;
    },

    discover(callback, on_error) {
        this.list_devices().then(
            devices => callback && callback(devices),
            err => on_error ? on_error(err) : frappe.msgprint({title: __('Zebra Browser Print'), indicator: 'red', message: err.message})
        );
    },

    sendToConfiguredPrinter(printer, zpl, callback) {
        const cfg = (printer && typeof printer === 'object') ? printer : {browser_print_name: printer};
        this.resolve_device(cfg).then(device => this.send(device, zpl)).then(
            () => callback && callback(null),
            err => callback && callback(err)
        );
    },
};
