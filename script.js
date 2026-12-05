"use strict";

const ADMIN_HASH = "240be518fabd2724ddb6f04eeb1da5967448d7e831c08c8fa822809f74c720a9";

const YEARS = ["1st Year", "2nd Year", "3rd Year", "4th Year", "5th Year"];

const KEYS = {
    reports: "idfind2.reports",
    claims: "idfind2.claims",
    student: "idfind2.student",
    accounts: "idfind2.accounts",
    admin: "idfind2.admin"
};

const S = {
    OPEN: "Open",
    PENDING: "Pending review",
    AVAILABLE: "Available",
    REJECTED: "Rejected",
    RETURNED: "Returned",
    CANCELLED: "Cancelled",
    CLAIM_PENDING: "Pending",
    CLAIM_APPROVED: "Approved"
};

const CHIP = {
    "Open": "warn",
    "Pending review": "warn",
    "Pending": "warn",
    "Available": "info",
    "Returned": "ok",
    "Approved": "ok",
    "Rejected": "bad",
    "Cancelled": "muted"
};

const PHONE_RE = /^09\d{9}$/;
const SR_RE = /^[A-Za-z0-9-]{5,15}$/;

const VIEWS = ["home", "report", "found", "activity", "account"];

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, c => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[c]);
}

function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

function todayStr() {
    const d = new Date();
    d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().split("T")[0];
}

function fmtDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
    if (!m) return iso || "-";
    return new Date(+m[1], +m[2] - 1, +m[3])
        .toLocaleDateString(undefined, {
            year: "numeric",
            month: "short",
            day: "numeric"
        });
}

function fmtDateTime(iso) {
    const d = new Date(iso);
    return isNaN(d) ? "-" : d.toLocaleString();
}

function sameSr(a, b) {
    return String(a || "").trim().toUpperCase() === String(b || "").trim().toUpperCase();
}

function maskId(id) {
    const s = String(id || "");
    return s.length <= 4 ? "••••" : "••••" + s.slice(-4);
}

function chip(status) {
    return `<span class="chip chip-${CHIP[status] || "muted"}">${esc(status)}</span>`;
}

function kv(label, value) {
    return `<div class="kv"><span>${esc(label)}</span><b>${esc(value || "-")}</b></div>`;
}

function emptyState(text) {
    return `<div class="empty">${esc(text)}</div>`;
}

function val(id) {
    return $("#" + id).value.trim();
}

function fillYearSelects() {
    const opts = '<option value="">Select year level</option>' +
        YEARS.map(y => `<option>${y}</option>`).join("");
    $("#acctYear").innerHTML = opts;
    $("#fndYear").innerHTML = opts;
}

function loadJSON(key, fallback, validate) {
    try {
        const v = JSON.parse(localStorage.getItem(key));
        if (v === null || v === undefined) return fallback;
        if (validate && !validate(v)) return fallback;
        return v;
    } catch (e) {
        return fallback;
    }
}

function saveJSON(key, value) {
    try {
        localStorage.setItem(key, JSON.stringify(value));
        return true;
    } catch (e) {
        toast("Could not save data. Browser storage may be full or disabled.", "error");
        return false;
    }
}

function removeKey(key) {
    try { localStorage.removeItem(key); } catch (e) {}
}

function sessionGet(key) {
    try { return sessionStorage.getItem(key); } catch (e) { return null; }
}

function sessionSet(key, value) {
    try {
        if (value === null) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, value);
    } catch (e) {}
}

function isObjList(v) {
    return Array.isArray(v) && v.every(x => x && typeof x === "object");
}

function toast(message, kind = "info") {
    const el = document.createElement("div");
    el.className = "toast " + kind;
    el.textContent = message;
    $("#toasts").appendChild(el);
    setTimeout(() => el.remove(), 4000);
}

function showErrors(boxId, list) {
    const box = $("#" + boxId);
    if (!list.length) {
        box.hidden = true;
        box.innerHTML = "";
        return false;
    }
    box.hidden = false;
    box.innerHTML = "<b>Please fix the following:</b><ul>" +
        list.map(m => `<li>${esc(m)}</li>`).join("") + "</ul>";
    box.scrollIntoView({ block: "nearest", behavior: "smooth" });
    return true;
}

let reports = loadJSON(KEYS.reports, [], isObjList);
let claims = loadJSON(KEYS.claims, [], isObjList);
let student = loadJSON(KEYS.student, null, v => v && typeof v === "object" && v.srCode && v.name);
let accounts = loadJSON(KEYS.accounts, [], isObjList);
if (student && !accounts.some(a => sameSr(a.srCode, student.srCode))) {
    accounts.push(student);
    saveJSON(KEYS.accounts, accounts);
}
let accountMode = "lookup";
let isAdmin = sessionGet(KEYS.admin) === "1";
let foundQuery = "";
let adminFilter = "All";
let sharedStats = null;
let sharedFoundReports = null;
let sharedClaims = null;

async function syncSharedData() {
    try {
        const sr = student ? encodeURIComponent(student.srCode) : "";
        const [statsResponse, foundResponse, claimsResponse] = await Promise.all([
            fetch("/api/public/dashboard", { cache: "no-store" }),
            fetch("/api/public/found?srCode=" + sr, { cache: "no-store" }),
            student ? fetch("/api/public/claims?srCode=" + sr, { cache: "no-store" }) : Promise.resolve(null)
        ]);
        if (!statsResponse.ok || !foundResponse.ok || (claimsResponse && !claimsResponse.ok)) throw new Error("Shared server unavailable");
        sharedStats = await statsResponse.json();
        const foundData = await foundResponse.json();
        sharedFoundReports = Array.isArray(foundData.reports) ? foundData.reports : [];
        if (claimsResponse) {
            const claimsData = await claimsResponse.json();
            sharedClaims = Array.isArray(claimsData.claims) ? claimsData.claims : [];
        } else {
            sharedClaims = [];
        }
        renderStats();
        renderFound();
        renderActivity();
    } catch (error) {
        // Keep local demo data visible if the shared server is offline.
    }
}

function persist() {
    saveJSON(KEYS.reports, reports);
    saveJSON(KEYS.claims, claims);
}

function findReport(id) {
    return reports.find(r => r.id === id) || (sharedFoundReports || []).find(r => r.id === id);
}

function findClaim(id) {
    return claims.find(c => c.id === id) || (sharedClaims || []).find(c => c.id === id);
}

function activeClaimFor(reportId, srCode) {
    return (sharedClaims !== null ? sharedClaims : claims).find(c =>
        c.reportId === reportId &&
        sameSr(c.srCode, srCode) &&
        c.status !== S.REJECTED
    );
}

function newestFirst(a, b) {
    return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
}

function route() {
    let name = (location.hash || "#home").slice(1);
    if (!VIEWS.includes(name)) name = "home";

    if (!student && (name === "report" || name === "activity")) {
        toast("Please sign in first.", "info");
        try {
            history.replaceState(null, "", "#account");
        } catch (e) {
            location.hash = "#account";
        }
        name = "account";
    }

    VIEWS.forEach(v => {
        $("#view-" + v).hidden = v !== name;
    });

    $$("#nav a").forEach(a => {
        const on = a.dataset.view === name;
        a.classList.toggle("active", on);
        if (on) a.setAttribute("aria-current", "page");
        else a.removeAttribute("aria-current");
    });

    $("#nav").classList.remove("open");
    $("#menuBtn").setAttribute("aria-expanded", "false");

    if (name === "account") fillAccountForm();
    if (name === "report") setupReportForm();

    renderAll();
    window.scrollTo(0, 0);
}

function renderAll() {
    renderNav();
    renderStats();
    renderFound();
    renderActivity();
}

function renderNav() {
    $("#navAccount").textContent = student ? student.name.split(" ")[0] : "Sign in";
}

function renderStats() {
    const lostOpen = sharedStats ? sharedStats.openReports : reports.filter(r => r.type === "Lost" && r.status === S.OPEN).length;
    const available = sharedStats ? sharedStats.available : reports.filter(r => r.type === "Found" && r.status === S.AVAILABLE).length;
    const pendingClaims = sharedStats ? sharedStats.pendingClaims : claims.filter(c => c.status === S.CLAIM_PENDING).length;
    const returned = sharedStats ? sharedStats.returned : reports.filter(r => r.type === "Found" && r.status === S.RETURNED).length;

    const card = (icon, n, label) =>
        `<div class="stat"><div class="stat-icon">${icon}</div><div class="stat-num">${n}</div><div class="stat-label">${label}</div></div>`;

    $("#stats").innerHTML =
        card("🪪", lostOpen, "Open lost reports") +
        card("🔎", available, "Found IDs available") +
        card("📩", pendingClaims, "Pending claims") +
        card("✅", returned, "IDs returned");
}

function fillAccountForm() {
    showErrors("accountErrors", []);
    const profileFields = $("#profileFields");
    const lookupActions = $("#lookupActions");
    const consentRow = $("#consentRow");

    if (student) {
        accountMode = "profile";
        $("#acctSr").value = student.srCode;
        $("#acctSr").readOnly = true;
        $("#acctName").value = student.name;
        $("#acctCourse").value = student.course;
        $("#acctYear").value = student.year;
        $("#acctContact").value = student.contact;
        $("#acctConsent").checked = true;
        profileFields.hidden = false;
        lookupActions.hidden = true;
        consentRow.hidden = false;
        $("#accountTitle").textContent = "Your Profile";
        $("#accountIntro").textContent = "You're signed in. Update your details below if anything changed.";
        $("#accountSubmit").textContent = "Save changes";
        $("#accountSubmit").hidden = false;
        $("#logoutBtn").hidden = false;
    } else {
        accountMode = "lookup";
        $("#accountForm").reset();
        $("#acctSr").readOnly = false;
        profileFields.hidden = true;
        lookupActions.hidden = false;
        consentRow.hidden = true;
        $("#accountTitle").textContent = "Sign in / Register";
        $("#accountIntro").textContent = "Enter your SR Code. If you have registered before, your saved profile will load automatically.";
        $("#accountSubmit").textContent = "Register account";
        $("#accountSubmit").hidden = true;
        $("#logoutBtn").hidden = true;
    }
}

function lookupAccount() {
    const srCode = val("acctSr").toUpperCase();
    if (!SR_RE.test(srCode)) {
        showErrors("accountErrors", ["Enter a valid SR Code (5-15 letters, numbers or dashes)."]);
        return;
    }

    const saved = accounts.find(a => sameSr(a.srCode, srCode));
    if (saved) {
        student = saved;
        saveJSON(KEYS.student, student);
        toast(`Welcome back, ${student.name}!`, "success");
        location.hash = "#home";
        renderAll();
        return;
    }

    accountMode = "register";
    $("#acctSr").value = srCode;
    $("#acctSr").readOnly = true;
    $("#profileFields").hidden = false;
    $("#lookupActions").hidden = true;
    $("#consentRow").hidden = false;
    $("#accountTitle").textContent = "Create Your Account";
    $("#accountIntro").textContent = "This SR Code is not registered yet. Complete your profile once to save it for future logins.";
    $("#accountSubmit").textContent = "Register account";
    $("#accountSubmit").hidden = false;
}

function reportType() {
    return $("input[name=reportType]:checked").value;
}

function setupReportForm() {
    showErrors("reportErrors", []);
    $("#rptDate").max = todayStr();
    applyReportType();
}

function applyReportType() {
    const isFound = reportType() === "Found";
    $("#foundOnly").hidden = !isFound;
    $("#lostOnly").hidden = isFound;
    $("#dateLabel").textContent = isFound ? "Date found *" : "Date lost *";
    $("#locLabel").textContent = isFound
        ? "Where did you find it? *"
        : "Where did you last see it? (optional)";
    $("#reportAs").textContent = student ? `${student.name} (${student.srCode})` : "";

    if (isFound && student && !$("#fndContact").value) {
        $("#fndContact").value = student.contact;
    }
}

function foundCard(r) {
    const mine = student && sameSr(r.srCode, student.srCode);
    const myClaim = student ? activeClaimFor(r.id, student.srCode) : null;
    const done = r.status === S.RETURNED;

    let extra = "";
    if (mine && !done) {
        extra += `<div class="tag">This looks like your ID</div>`;
    }

    let action = "";
    if (r.status === S.AVAILABLE && mine) {
        action = myClaim
            ? `<p class="muted" style="margin-top:10px;">Your claim: ${chip(myClaim.status)}</p>`
            : `<div class="actions"><button class="btn btn-green btn-sm" type="button" data-action="claim" data-id="${esc(r.id)}">Request claim</button></div>`;
    }

    return `
    <article class="item found ${done ? "done" : ""}">
        <div class="item-head">
            <h3>🪪 Student ID found</h3>
            ${chip(r.status)}
        </div>
        ${kv("Owner SR Code", mine ? r.srCode : "Hidden until verified") }
        ${kv("Date found", fmtDate(r.date))}
        ${kv("Found at", r.location)}
        ${kv("Claim at", r.dropoff)}
        ${extra}
        ${action}
    </article>`;
}

function renderFound() {
    const q = foundQuery.trim().toLowerCase();

    let list = sharedFoundReports !== null ? sharedFoundReports.slice() : reports.filter(r =>
        r.type === "Found" &&
        (r.status === S.AVAILABLE || r.status === S.RETURNED)
    );

    if (q) {
        list = list.filter(r => {
            const hay = [
                r.location,
                r.location,
                r.dropoff,
                r.date,
                fmtDate(r.date)
            ].join(" ").toLowerCase();
            return hay.includes(q);
        });
    }

    list.sort((a, b) => {
        const ra = a.status === S.RETURNED ? 1 : 0;
        const rb = b.status === S.RETURNED ? 1 : 0;
        return ra - rb || newestFirst(a, b);
    });

    $("#foundList").innerHTML = list.length
        ? list.map(foundCard).join("")
        : emptyState(q ? "No found IDs match your search." : "No found IDs are available right now.");
}

function myReportCard(r) {
    const canCancel = (r.type === "Lost" && r.status === S.OPEN) ||
                      (r.type === "Found" && r.status === S.PENDING);

    const note = r.type === "Found" && r.status === S.PENDING
        ? `<p class="muted" style="margin-top:8px;">Waiting for an admin to review this report.</p>`
        : "";

    return `
    <article class="item ${r.type === "Lost" ? "lost" : "found"}">
        <div class="item-head">
            <h3>${r.type === "Lost" ? "🔴 Lost ID" : "🟢 Found ID"}</h3>
            ${chip(r.status)}
        </div>
        ${r.type === "Found" ? kv("Name on ID", r.name) : ""}
        ${kv(r.type === "Lost" ? "Date lost" : "Date found", fmtDate(r.date))}
        ${kv("Location", r.location)}
        ${r.type === "Found" ? kv("Left at", r.dropoff) : ""}
        ${kv("Submitted", fmtDateTime(r.createdAt))}
        ${note}
        ${canCancel ? `<div class="actions"><button class="btn btn-gray btn-sm" type="button" data-action="cancel" data-id="${esc(r.id)}">Cancel report</button></div>` : ""}
    </article>`;
}

function myClaimCard(c) {
    const r = findReport(c.reportId);
    return `
    <article class="item">
        <div class="item-head">
            <h3>📩 Claim request</h3>
            ${chip(c.status)}
        </div>
        ${kv("Owner SR Code", r ? r.srCode : "(report removed)")}
        ${kv("Pick up at", r ? r.dropoff : "-")}
        ${kv("Requested", fmtDateTime(c.createdAt))}
        ${c.status === S.CLAIM_APPROVED ? `<p class="muted" style="margin-top:8px;">Approved. Bring a valid ID or your registration form when picking it up.</p>` : ""}
        ${c.status === S.CLAIM_PENDING ? `<p class="muted" style="margin-top:8px;">An admin will verify this claim.</p>` : ""}
    </article>`;
}

function renderActivity() {
    const box = $("#activityContent");

    if (!student) {
        box.innerHTML = emptyState("Please sign in to see your activity.");
        return;
    }

    const matches = reports.filter(r =>
        r.type === "Found" &&
        r.status === S.AVAILABLE &&
        sameSr(r.srCode, student.srCode) &&
        !activeClaimFor(r.id, student.srCode)
    );

    const mine = reports.filter(r => sameSr(r.reporter, student.srCode)).sort(newestFirst);
    const myClaims = (sharedClaims !== null ? sharedClaims : claims)
        .filter(c => sameSr(c.srCode, student.srCode)).sort(newestFirst);

    let html = `<h2 class="section-title">My Activity</h2>`;

    if (matches.length) {
        html += `<div class="callout" style="margin-bottom:14px;"><b>Good news!</b> An ID with your SR Code was found. Request a claim below.</div>`;
        html += matches.map(foundCard).join("");
    }

    html += `<h3 class="sub-title">My reports</h3>`;
    html += mine.length
        ? mine.map(myReportCard).join("")
        : emptyState("You haven't filed any reports yet.");

    html += `<h3 class="sub-title">My claim requests</h3>`;
    html += myClaims.length
        ? myClaims.map(myClaimCard).join("")
        : emptyState("You have no claim requests yet.");

    box.innerHTML = html;
}

function adminReportCard(r) {
    const review = r.type === "Found" && r.status === S.PENDING;

    return `
    <article class="item ${r.type === "Lost" ? "lost" : "found"}">
        <div class="item-head">
            <h3>${r.type === "Lost" ? "🔴 Lost ID" : "🟢 Found ID"}</h3>
            ${chip(r.status)}
        </div>
        ${kv("Name on ID", r.name)}
        ${kv("SR Code", r.srCode)}
        ${kv("Course / Year", `${r.course} - ${r.year}`)}
        ${kv("Contact", r.contact)}
        ${kv(r.type === "Lost" ? "Date lost" : "Date found", fmtDate(r.date))}
        ${kv("Location", r.location)}
        ${r.type === "Found" ? kv("Left at", r.dropoff) : ""}
        ${kv("Notes", r.notes)}
        ${kv("Filed by", r.reporter)}
        ${kv("Submitted", fmtDateTime(r.createdAt))}
        ${review ? `<div class="actions">
            <button class="btn btn-green btn-sm" type="button" data-action="verify" data-id="${esc(r.id)}">Verify found ID</button>
            <button class="btn btn-red btn-sm" type="button" data-action="reject-found" data-id="${esc(r.id)}">Reject</button>
        </div>` : ""}
    </article>`;
}

function adminClaimCard(c) {
    const r = findReport(c.reportId);

    const hasLost = r && reports.some(x =>
        x.type === "Lost" &&
        x.status === S.OPEN &&
        sameSr(x.srCode, c.srCode)
    );

    const pending = c.status === S.CLAIM_PENDING;
    const canApprove = r && r.status === S.AVAILABLE;

    return `
    <article class="item">
        <div class="item-head">
            <h3>📩 Claim by ${esc(c.name)}</h3>
            ${chip(c.status)}
        </div>
        ${kv("Claimant SR Code", c.srCode)}
        ${kv("Contact", c.contact)}
        ${kv("Name on ID", r ? r.name : "-")}
        ${kv("Left at", r ? r.dropoff : "-")}
        ${kv("Matching lost report", hasLost ? "Yes (open lost report on file)" : "No lost report on file")}
        ${kv("Requested", fmtDateTime(c.createdAt))}
        ${pending ? `<p class="muted" style="margin-top:8px;">Check the claimant's physical ID or a second valid ID before approving.</p>
        <div class="actions">
            ${canApprove ? `<button class="btn btn-green btn-sm" type="button" data-action="approve-claim" data-id="${esc(c.id)}">Approve claim</button>` : ""}
            <button class="btn btn-red btn-sm" type="button" data-action="reject-claim" data-id="${esc(c.id)}">Reject claim</button>
        </div>` : ""}
    </article>`;
}

function renderAdmin() {
    const box = $("#adminContent");

    if (!isAdmin) {
        box.innerHTML = `
        <div class="panel narrow">
            <h2>Admin Verification Panel</h2>
            <p class="muted">Admin access is required to verify found IDs and approve claims.</p>
            <form id="adminForm" style="margin-top:16px;">
                <label for="adminPassword">Admin password</label>
                <input type="password" id="adminPassword" autocomplete="current-password">
                <div class="actions"><button class="btn" type="submit">Admin login</button></div>
            </form>
            <p class="note">Demo only: the password check runs in your browser and is not secure. Use a real backend for production.</p>
        </div>`;
        return;
    }

    const toReview = reports.filter(r => r.type === "Found" && r.status === S.PENDING).sort(newestFirst);

    const claimList = claims.slice().sort((a, b) => {
        const pa = a.status === S.CLAIM_PENDING ? 0 : 1;
        const pb = b.status === S.CLAIM_PENDING ? 0 : 1;
        return pa - pb || newestFirst(a, b);
    });

    const pendingClaims = claims.filter(c => c.status === S.CLAIM_PENDING).length;

    let all = reports.slice().sort(newestFirst);
    if (adminFilter !== "All") all = all.filter(r => r.type === adminFilter);

    box.innerHTML = `
    <div class="item-head" style="margin-bottom:6px;">
        <h2 class="section-title" style="margin:0;">Admin Panel</h2>
        <button class="btn btn-gray btn-sm" type="button" data-action="admin-logout">Log out of admin</button>
    </div>
    <p class="muted">${toReview.length} found report(s) to review &middot; ${pendingClaims} claim(s) to verify &middot; ${reports.length} total report(s)</p>

    <h3 class="sub-title">Found IDs awaiting review</h3>
    ${toReview.length ? toReview.map(adminReportCard).join("") : emptyState("Nothing to review.")}

    <h3 class="sub-title">Claim verification</h3>
    ${claimList.length ? claimList.map(adminClaimCard).join("") : emptyState("No claims yet.")}

    <h3 class="sub-title">All reports</h3>
    <div class="toolbar">
        <div>
            <label for="adminFilter">Show</label>
            <select id="adminFilter">
                ${["All", "Lost", "Found"].map(o => `<option value="${o}" ${o === adminFilter ? "selected" : ""}>${o}</option>`).join("")}
            </select>
        </div>
    </div>
    ${all.length ? all.map(adminReportCard).join("") : emptyState("No reports available.")}

    <div class="actions" style="margin-top:30px;">
        <button class="btn btn-red btn-sm" type="button" data-action="reset">Reset all demo data</button>
    </div>`;
}

function handleAccount() {
    const p = {
        srCode: val("acctSr").toUpperCase(),
        name: val("acctName"),
        course: val("acctCourse"),
        year: $("#acctYear").value,
        contact: val("acctContact")
    };
    const errs = [];

    if (!p.srCode) errs.push("SR Code is required.");
    else if (!SR_RE.test(p.srCode)) errs.push("SR Code must be 5-15 letters, numbers or dashes (e.g. 24-12345).");
    if (p.name.length < 2) errs.push("Full name is required.");
    if (!p.course) errs.push("Course / Program is required.");
    if (!p.year) errs.push("Please select your year level.");
    if (!PHONE_RE.test(p.contact)) errs.push("Contact number must look like 09XXXXXXXXX (11 digits).");
    if (!$("#acctConsent").checked) errs.push("Please accept the privacy notice to continue.");
    if (showErrors("accountErrors", errs)) return;

    const existing = accounts.find(a => sameSr(a.srCode, p.srCode));
    if (accountMode === "register" && existing) {
        showErrors("accountErrors", ["An account with this SR Code already exists. Return to sign in and enter your SR Code."]);
        return;
    }

    student = p;
    if (existing) accounts = accounts.map(a => sameSr(a.srCode, p.srCode) ? p : a);
    else accounts.push(p);
    saveJSON(KEYS.accounts, accounts);
    saveJSON(KEYS.student, student);
    toast(accountMode === "profile" ? "Profile updated." : `Welcome, ${p.name}!`, "success");

    if (accountMode === "profile") {
        renderAll();
        fillAccountForm();
    } else {
        location.hash = "#report";
    }
}

function handleLogout() {
    student = null;
    removeKey(KEYS.student);
    toast("You have been logged out.", "info");

    if (location.hash === "#home") route();
    else location.hash = "#home";
}

function handleReport() {
    if (!student) {
        toast("Please sign in first.", "error");
        location.hash = "#account";
        return;
    }

    const type = reportType();
    const date = $("#rptDate").value;
    const location_ = val("rptLoc");
    const notes = val("rptNotes");

    const errs = [];

    if (!date) errs.push("Please enter the date.");
    else if (date > todayStr()) errs.push("The date cannot be in the future.");

    let data;

    if (type === "Lost") {
        data = {
            name: student.name,
            srCode: student.srCode,
            course: student.course,
            year: student.year,
            contact: student.contact,
            dropoff: ""
        };

        if (reports.some(r =>
            r.type === "Lost" &&
            r.status === S.OPEN &&
            sameSr(r.srCode, student.srCode)
        )) {
            errs.push("You have already reported this ID as lost.");
        }
    } else {
        data = {
            name: val("fndName"),
            srCode: val("fndSr").toUpperCase(),
            course: val("fndCourse"),
            year: $("#fndYear").value,
            contact: val("fndContact"),
            dropoff: $("#fndDrop").value
        };

        if (!location_) errs.push("Please say where you found the ID.");
        if (data.name.length < 2) errs.push("Name on the ID is required.");
        if (!data.srCode) errs.push("SR Code on the ID is required.");
        else if (!SR_RE.test(data.srCode)) errs.push("SR Code must be 5-15 letters, numbers or dashes.");
        if (!data.course) errs.push("Course / Program on the ID is required.");
        if (!data.year) errs.push("Year level on the ID is required.");
        if (!data.dropoff) errs.push("Please choose where the ID will be left.");
        if (!PHONE_RE.test(data.contact)) errs.push("Your contact number must look like 09XXXXXXXXX (11 digits).");

        if (reports.some(r =>
            r.type === "Found" &&
            sameSr(r.srCode, data.srCode) &&
            (r.status === S.PENDING || r.status === S.AVAILABLE)
        )) {
            errs.push("An ID with this SR Code has already been reported as found.");
        }
    }

    if (showErrors("reportErrors", errs)) return;

    reports.push({
        id: uid(),
        type,
        name: data.name,
        srCode: data.srCode,
        course: data.course,
        year: data.year,
        date,
        contact: data.contact,
        location: location_,
        dropoff: data.dropoff,
        notes,
        reporter: student.srCode,
        status: type === "Lost" ? S.OPEN : S.PENDING,
        createdAt: new Date().toISOString()
    });

    persist();

    // Send the newly filed report to the shared campus server so the admin
    // dashboard can see reports submitted from other devices on the network.
    fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reports[reports.length - 1])
    }).then(response => {
        if (!response.ok) throw new Error("Server rejected report");
        return syncSharedData();
    }).catch(() => {
        toast("Report saved on this device, but the shared server could not be reached. Please inform the admin.", "error");
    });

    $("#rptLoc").value = "";
    $("#rptNotes").value = "";
    $("#rptDate").value = "";

    ["fndName", "fndSr", "fndCourse", "fndContact"].forEach(id => {
        $("#" + id).value = "";
    });

    $("#fndYear").value = "";
    $("#fndDrop").value = "";

    toast(type === "Lost"
        ? "Lost report submitted."
        : "Thanks! An admin will review your found report.", "success");

    location.hash = "#activity";
}

async function requestClaim(reportId) {
    if (!student) {
        toast("Please sign in first.", "error");
        location.hash = "#account";
        return;
    }
    const r = (sharedFoundReports || reports).find(x => x.id === reportId);
    if (!r || r.type !== "Found" || r.status !== S.AVAILABLE) {
        toast("This ID is not available for claiming.", "error");
        return;
    }
    if (!sameSr(r.srCode, student.srCode)) {
        toast("Your SR Code does not match this ID.", "error");
        return;
    }
    if (activeClaimFor(reportId, student.srCode)) {
        toast("You already have a claim for this ID.", "error");
        return;
    }
    try {
        const response = await fetch("/api/claims", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id: uid(), reportId, srCode: student.srCode, name: student.name, contact: student.contact })
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Could not submit claim to the shared server.");
        claims.push(result.claim);
        if (sharedClaims !== null) sharedClaims.push(result.claim);
        persist();
        toast("Claim submitted. Please wait for admin verification.", "success");
        renderAll();
        await syncSharedData();
    } catch (error) {
        toast(error.message || "Could not connect to the shared server.", "error");
    }
}

function cancelReport(id) {
    const r = findReport(id);

    if (!r || !student || !sameSr(r.reporter, student.srCode)) return;

    const cancellable = (r.type === "Lost" && r.status === S.OPEN) ||
                        (r.type === "Found" && r.status === S.PENDING);

    if (!cancellable) {
        toast("This report can no longer be cancelled.", "error");
        return;
    }

    if (!confirm("Cancel this report?")) return;

    r.status = S.CANCELLED;
    persist();
    toast("Report cancelled.", "info");
    renderAll();
}

function verifyFound(id, approve) {
    if (!isAdmin) return;

    const r = findReport(id);
    if (!r || r.type !== "Found" || r.status !== S.PENDING) return;

    r.status = approve ? S.AVAILABLE : S.REJECTED;
    persist();

    toast(
        approve ? "Found ID verified and listed." : "Found report rejected.",
        "success"
    );

    renderAll();
}

function decideClaim(id, approve) {
    if (!isAdmin) return;

    const claim = findClaim(id);
    if (!claim || claim.status !== S.CLAIM_PENDING) return;

    if (approve) {
        const r = findReport(claim.reportId);

        if (!r) {
            toast("The found ID report for this claim no longer exists.", "error");
            return;
        }

        if (r.status !== S.AVAILABLE) {
            toast("This ID is no longer available.", "error");
            return;
        }

        if (!confirm("Approve this claim? Only approve after checking the student's physical ID or a second valid ID.")) return;

        claim.status = S.CLAIM_APPROVED;
        r.status = S.RETURNED;

        reports.forEach(x => {
            if (
                x.type === "Lost" &&
                x.status === S.OPEN &&
                sameSr(x.srCode, claim.srCode)
            ) {
                x.status = S.RETURNED;
            }
        });

        claims.forEach(c => {
            if (
                c.id !== claim.id &&
                c.reportId === r.id &&
                c.status === S.CLAIM_PENDING
            ) {
                c.status = S.REJECTED;
            }
        });
    } else {
        claim.status = S.REJECTED;
    }

    persist();

    toast("Claim " + (approve ? "approved." : "rejected."), "success");
    renderAll();
}

async function sha256(text) {
    const buf = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(text)
    );

    return Array.from(new Uint8Array(buf))
        .map(b => b.toString(16).padStart(2, "0"))
        .join("");
}

async function handleAdminLogin() {
    const pw = $("#adminPassword").value;

    if (!window.crypto || !crypto.subtle) {
        toast("Admin login needs a secure context (https or localhost).", "error");
        return;
    }

    if ((await sha256(pw)) !== ADMIN_HASH) {
        toast("Incorrect admin password.", "error");
        return;
    }

    isAdmin = true;
    sessionSet(KEYS.admin, "1");

    toast("Admin access granted.", "success");
}

function adminLogout() {
    isAdmin = false;
    sessionSet(KEYS.admin, null);
}

function resetData() {
    if (!isAdmin) return;

    if (!confirm("Delete ALL reports and claims? This cannot be undone.")) return;

    reports = [];
    claims = [];

    persist();
    toast("Demo data cleared.", "info");
    renderAll();
}

document.addEventListener("click", e => {
    const el = e.target.closest("[data-action]");
    if (!el) return;

    const id = el.dataset.id;

    switch (el.dataset.action) {
        case "claim": requestClaim(id); break;
        case "cancel": cancelReport(id); break;
        case "verify": verifyFound(id, true); break;
        case "reject-found": verifyFound(id, false); break;
        case "approve-claim": decideClaim(id, true); break;
        case "reject-claim": decideClaim(id, false); break;
        case "logout": handleLogout(); break;
        case "admin-logout": adminLogout(); break;
        case "reset": resetData(); break;
    }
});

document.addEventListener("submit", e => {
    switch (e.target.id) {
        case "accountForm":
            e.preventDefault();
            handleAccount();
            break;

        case "reportForm":
            e.preventDefault();
            handleReport();
            break;

        case "adminForm":
            e.preventDefault();
            handleAdminLogin();
            break;
    }
});

document.addEventListener("change", e => {
    if (e.target.name === "reportType") applyReportType();

    if (e.target.id === "adminFilter") {
        adminFilter = e.target.value;
        }
});

document.addEventListener("input", e => {
    if (e.target.classList.contains("phone")) {
        e.target.value = e.target.value.replace(/\D/g, "").slice(0, 11);
    }

    if (e.target.id === "foundSearch") {
        foundQuery = e.target.value;
        renderFound();
    }
});

$("#lookupBtn").addEventListener("click", lookupAccount);

$("#menuBtn").addEventListener("click", () => {
    const open = $("#nav").classList.toggle("open");
    $("#menuBtn").setAttribute("aria-expanded", String(open));
});

window.addEventListener("hashchange", route);

window.addEventListener("storage", e => {
    if (e.key === KEYS.reports || e.key === KEYS.claims) {
        reports = loadJSON(KEYS.reports, [], isObjList);
        claims = loadJSON(KEYS.claims, [], isObjList);
        renderAll();
    }
});

fillYearSelects();
route();
syncSharedData();
setInterval(syncSharedData, 3000);
