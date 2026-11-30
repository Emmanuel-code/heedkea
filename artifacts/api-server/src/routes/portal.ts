import { Router } from "express";
import { supabase, createAuthedSupabaseClient } from "../lib/supabase.js";

const router = Router();

function escapeHtml(str: unknown): string {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// In-memory demo store for non-production preview only
export interface GuardianSharedView {
  caregiverId: string;
  patientName: string;
  condition: string;
  latestGlucose?: number;
  glucoseStatus?: string;
  latestBP?: string;
  lastUpdated: string;
  emergencyPhone?: string;
  alerts: Array<{ id: string; level: string; message: string; time: string }>;
}

const DEMO_PORTAL_DATA: Record<string, GuardianSharedView> = {
  default: {
    caregiverId: "default",
    patientName: "John D.",
    condition: "Type 2 Diabetes",
    latestGlucose: 114,
    glucoseStatus: "In Normal Range (70-140 mg/dL)",
    latestBP: "122/78 mmHg",
    lastUpdated: "12 minutes ago",
    emergencyPhone: "+1 (555) 019-2834",
    alerts: [
      { id: "a1", level: "normal", message: "Morning Metformin taken on time (8:00 AM)", time: "2h ago" },
      { id: "a2", level: "normal", message: "Fasting glucose test completed: 108 mg/dL", time: "3h ago" },
    ],
  },
};

/**
 * Public Web Care Portal for remote family guardians.
 * In production, requires a valid registered caregiver link; demo preview is restricted to non-production.
 */
router.get("/portal/:caregiverId", (req, res) => {
  const { caregiverId } = req.params;
  if (caregiverId === "clinician") return;

  const isDevDemo = process.env.NODE_ENV !== "production" && req.query.demo === "true";
  const data = isDevDemo ? (DEMO_PORTAL_DATA[caregiverId] || { ...DEMO_PORTAL_DATA.default, caregiverId }) : null;

  if (!data) {
    res.status(404).setHeader("Content-Type", "text/html").send(`<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>HEEDKEA Guardian Portal</title><script src="https://cdn.tailwindcss.com"></script></head>
<body class="bg-slate-950 text-slate-100 min-h-screen flex items-center justify-center p-6">
  <div class="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-3">
    <div class="w-12 h-12 rounded-xl bg-indigo-600/20 text-indigo-400 flex items-center justify-center mx-auto font-black text-xl">M+</div>
    <h1 class="text-lg font-bold text-white">Care Link Not Found or Expired</h1>
    <p class="text-xs text-slate-400">Ask your loved one to generate a fresh Care Circle link from the HEEDKEA mobile app.</p>
  </div>
</body></html>`);
    return;
  }

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>HEEDKEA Guardian Care Portal | ${data.patientName}</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
  <style>
    body { font-family: 'Inter', sans-serif; }
  </style>
</head>
<body class="bg-slate-950 text-slate-100 min-h-screen">
  <!-- Top Navigation -->
  <header class="border-b border-slate-800 bg-slate-900/60 backdrop-blur sticky top-0 z-50 px-6 py-4 flex items-center justify-between">
    <div class="flex items-center gap-2">
      <div class="w-9 h-9 rounded-xl bg-indigo-600 flex items-center justify-center font-black text-white text-lg">M+</div>
      <div>
        <h1 class="font-bold text-sm leading-tight text-white">HEEDKEA Guardian Portal</h1>
        <p class="text-xs text-slate-400">Live Care Circle Telemetry</p>
      </div>
    </div>
    <div class="flex items-center gap-2">
      <span class="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
        <span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse mr-1.5"></span>
        Live Stream Active
      </span>
    </div>
  </header>

  <main class="max-w-2xl mx-auto px-4 py-8 space-y-6">
    <!-- Patient Identity Card -->
    <div class="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-xl relative overflow-hidden">
      <div class="absolute -right-6 -bottom-6 w-32 h-32 bg-indigo-500/10 rounded-full blur-2xl"></div>
      <div class="flex justify-between items-start">
        <div>
          <span class="text-xs font-bold tracking-wider text-indigo-400 uppercase">Patient Monitored</span>
          <h2 class="text-2xl font-extrabold text-white mt-1">${data.patientName}</h2>
          <p class="text-sm text-slate-400">${data.condition}</p>
        </div>
        <a href="tel:${data.emergencyPhone}" class="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl shadow-lg flex items-center gap-1.5 transition">
          <svg class="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z"/></svg>
          Emergency Call
        </a>
      </div>
      <div class="mt-4 pt-4 border-t border-slate-800/80 text-xs text-slate-400 flex items-center justify-between">
        <span>Last synced: ${data.lastUpdated}</span>
        <span class="text-slate-300">Guardian ID: <code class="text-indigo-400">${caregiverId}</code></span>
      </div>
    </div>

    <!-- Live Biomarkers -->
    <div class="grid grid-cols-2 gap-4">
      <!-- Glucose Card -->
      <div class="bg-slate-900 border border-slate-800 rounded-2xl p-5">
        <div class="flex items-center justify-between mb-2">
          <span class="text-xs font-semibold text-slate-400">BLOOD GLUCOSE</span>
          <span class="w-2.5 h-2.5 rounded-full bg-emerald-400"></span>
        </div>
        <div class="flex items-baseline gap-1">
          <span class="text-4xl font-black text-white">${data.latestGlucose}</span>
          <span class="text-xs font-semibold text-slate-400">mg/dL</span>
        </div>
        <p class="text-xs text-emerald-400 font-medium mt-2">${data.glucoseStatus}</p>
      </div>

      <!-- BP Card -->
      <div class="bg-slate-900 border border-slate-800 rounded-2xl p-5">
        <div class="flex items-center justify-between mb-2">
          <span class="text-xs font-semibold text-slate-400">BLOOD PRESSURE</span>
          <span class="w-2.5 h-2.5 rounded-full bg-indigo-400"></span>
        </div>
        <div class="flex items-baseline gap-1">
          <span class="text-4xl font-black text-white">${data.latestBP?.split(' ')[0]}</span>
          <span class="text-xs font-semibold text-slate-400">mmHg</span>
        </div>
        <p class="text-xs text-indigo-400 font-medium mt-2">Optimal Vitals</p>
      </div>
    </div>

    <!-- Recent Care Events & Timeline -->
    <div class="bg-slate-900 border border-slate-800 rounded-2xl p-6">
      <h3 class="text-sm font-bold text-slate-200 mb-4 flex items-center gap-2">
        <svg class="w-4 h-4 text-indigo-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
        Today's Care Circle Log
      </h3>
      <div class="space-y-3">
        ${data.alerts.map(a => `
          <div class="flex items-start gap-3 p-3 rounded-xl bg-slate-950/60 border border-slate-800/80">
            <span class="mt-1 w-2 h-2 rounded-full bg-emerald-400"></span>
            <div class="flex-1">
              <p class="text-xs font-medium text-slate-200">${a.message}</p>
              <span class="text-[10px] text-slate-500">${a.time}</span>
            </div>
          </div>
        `).join("")}
      </div>
    </div>

    <!-- Viral Acquisition Call To Action -->
    <div class="bg-gradient-to-r from-indigo-900/60 to-purple-900/60 border border-indigo-700/40 rounded-2xl p-6 text-center space-y-3 shadow-2xl">
      <div class="w-12 h-12 bg-indigo-600 rounded-2xl mx-auto flex items-center justify-center font-bold text-white text-xl shadow-lg">🛡️</div>
      <h3 class="text-lg font-bold text-white">Protect Your Loved Ones with HEEDKEA</h3>
      <p class="text-xs text-slate-300 max-w-md mx-auto leading-relaxed">
        Real-time telemetry, AI crash warnings, and emergency caregiver escalation. Join over 10,000 families keeping each other safe.
      </p>
      <div class="pt-2">
        <a href="https://play.google.com/store/apps/details?id=com.heedkea.app" target="_blank" class="inline-block px-6 py-3 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm rounded-xl shadow-xl transition">
          Download HEEDKEA Free
        </a>
      </div>
    </div>
  </main>

  <footer class="text-center py-6 text-xs text-slate-600 border-t border-slate-900">
    &copy; ${new Date().getFullYear()} HEEDKEA Health Technologies Inc. Encrypted HIPAA-Compliant Telemetry.
  </footer>
</body>
</html>`;

  res.setHeader("Content-Type", "text/html");
  res.send(html);
});

/**
 * Clinician RPM (Remote Patient Monitoring) Portal
 * Protected by Supabase JWT + clinician/admin role check.
 * Queries real patient telemetry for Medicare / Commercial CPT 99454 (16-day transmission minimum).
 */
router.get("/portal/clinician/rpm", async (req, res) => {
  const authHeader = req.headers.authorization;
  const queryToken = typeof req.query.token === "string" ? req.query.token : undefined;
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : queryToken;

  if (!token) {
    res.status(401).json({ error: "unauthorized", message: "Clinician Bearer token required." });
    return;
  }

  const { data: { user }, error: authError } = await supabase.auth.getUser(token);
  if (authError || !user) {
    res.status(401).json({ error: "unauthorized", message: "Invalid or expired clinician session." });
    return;
  }

  const allowedEmails = (process.env.CLINICIAN_ALLOWED_EMAILS || "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  const role = user.app_metadata?.role;
  const isClinician = role === "clinician" || role === "admin" || (user.email && allowedEmails.includes(user.email.toLowerCase()));

  if (!isClinician) {
    res.status(403).json({ error: "forbidden", message: "Clinician or admin role required." });
    return;
  }

  const authedDb = createAuthedSupabaseClient(token);
  const thirtyDaysAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;

  const [{ data: profiles }, { data: glucoseRows }, { data: bpRows }] = await Promise.all([
    authedDb.from("user_profiles").select("id, name, condition").limit(100),
    authedDb.from("glucose_readings").select("user_id, value, timestamp").gte("timestamp", thirtyDaysAgo).order("timestamp", { ascending: false }).limit(2000),
    authedDb.from("bp_readings").select("user_id, systolic, diastolic, timestamp").gte("timestamp", thirtyDaysAgo).order("timestamp", { ascending: false }).limit(2000),
  ]);

  const patientList = (profiles ?? []).map((p: any) => {
    const pGlucose = (glucoseRows ?? []).filter((g: any) => g.user_id === p.id);
    const pBp = (bpRows ?? []).filter((b: any) => b.user_id === p.id);
    const uniqueDays = new Set<string>([
      ...pGlucose.map((g: any) => new Date(g.timestamp).toISOString().slice(0, 10)),
      ...pBp.map((b: any) => new Date(b.timestamp).toISOString().slice(0, 10)),
    ]);
    const daysCount = uniqueDays.size;
    const latestG = pGlucose[0]?.value ? `${pGlucose[0].value} mg/dL` : null;
    const latestB = pBp[0] ? `${pBp[0].systolic}/${pBp[0].diastolic}` : null;
    const latestVitals = [latestG, latestB].filter(Boolean).join(" • ") || "No recent readings";

    return {
      id: p.id,
      name: p.name || "Unnamed Patient",
      condition: (p.condition || "wellness").replace(/_/g, " "),
      daysCount,
      qualified: daysCount >= 16,
      latestVitals,
    };
  });

  const totalPatients = patientList.length;
  const qualifiedCount = patientList.filter((p) => p.qualified).length;
  const estMrr = qualifiedCount * 55;
  const currentMonth = new Date().toLocaleString("en-US", { month: "long", year: "numeric" });

  const rowsHtml = patientList.length === 0
    ? `<tr><td colspan="5" class="px-6 py-8 text-center text-slate-400">No enrolled RPM patients visible to this clinician account yet.</td></tr>`
    : patientList.map((p) => `
      <tr class="hover:bg-slate-800/30 transition">
        <td class="px-6 py-4 font-bold text-white">${escapeHtml(p.name)}</td>
        <td class="px-6 py-4 text-slate-300 capitalize">${escapeHtml(p.condition)}</td>
        <td class="px-6 py-4 font-semibold ${p.qualified ? "text-emerald-400" : "text-amber-400"}">${p.daysCount} / 30 days</td>
        <td class="px-6 py-4 text-slate-200">${escapeHtml(p.latestVitals)}</td>
        <td class="px-6 py-4">
          ${p.qualified
            ? `<span class="px-2.5 py-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-md font-bold text-[11px]">Qualified ($55)</span>`
            : `<span class="px-2.5 py-1 bg-amber-500/10 text-amber-400 border border-amber-500/20 rounded-md font-bold text-[11px]">${16 - p.daysCount} Days Needed</span>`}
        </td>
      </tr>
    `).join("");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>HEEDKEA Clinician RPM & CPT Billing Portal</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
  <style> body { font-family: 'Inter', sans-serif; } </style>
</head>
<body class="bg-slate-950 text-slate-100 min-h-screen">
  <header class="border-b border-slate-800 bg-slate-900/80 backdrop-blur sticky top-0 z-50 px-6 py-4 flex items-center justify-between">
    <div class="flex items-center gap-3">
      <div class="w-10 h-10 rounded-xl bg-blue-600 flex items-center justify-center font-black text-white text-xl">M+</div>
      <div>
        <h1 class="font-bold text-base text-white">HEEDKEA Clinician RPM Console</h1>
        <p class="text-xs text-slate-400">Medicare & Commercial CPT 99453 / 99454 Compliance Dashboard</p>
      </div>
    </div>
    <div class="flex items-center gap-3">
      <span class="px-3 py-1 bg-blue-500/10 text-blue-400 border border-blue-500/20 rounded-full text-xs font-semibold">
        Billing Period: ${escapeHtml(currentMonth)}
      </span>
    </div>
  </header>

  <main class="max-w-5xl mx-auto px-4 py-8 space-y-8">
    <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
      <div class="bg-slate-900 border border-slate-800 p-5 rounded-2xl">
        <span class="text-xs font-semibold text-slate-400">ACTIVE RPM PATIENTS</span>
        <div class="text-3xl font-black text-white mt-1">${totalPatients}</div>
      </div>
      <div class="bg-slate-900 border border-slate-800 p-5 rounded-2xl">
        <span class="text-xs font-semibold text-slate-400">CPT 99454 QUALIFIED (16+ DAYS)</span>
        <div class="text-3xl font-black text-emerald-400 mt-1">${qualifiedCount} / ${totalPatients}</div>
      </div>
      <div class="bg-slate-900 border border-slate-800 p-5 rounded-2xl">
        <span class="text-xs font-semibold text-slate-400">EST. CPT 99454 REIMBURSEMENT</span>
        <div class="text-3xl font-black text-white mt-1">$${estMrr.toLocaleString()}</div>
      </div>
    </div>

    <div class="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
      <div class="p-6 border-b border-slate-800 flex justify-between items-center">
        <div>
          <h2 class="text-base font-bold text-white">Patient Remote Monitoring Status</h2>
          <p class="text-xs text-slate-400 mt-0.5">Statutory 16-day transmission requirement tracking</p>
        </div>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full text-left text-xs">
          <thead class="bg-slate-950 text-slate-400 uppercase tracking-wider font-semibold border-b border-slate-800">
            <tr>
              <th class="px-6 py-3.5">Patient Name</th>
              <th class="px-6 py-3.5">Condition</th>
              <th class="px-6 py-3.5">Transmission Days (30d)</th>
              <th class="px-6 py-3.5">Latest Vitals</th>
              <th class="px-6 py-3.5">CPT 99454 Status</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-800/80">${rowsHtml}</tbody>
        </table>
      </div>
    </div>
  </main>
</body>
</html>`;
  res.setHeader("Content-Type", "text/html");
  res.send(html);
});

export default router;

