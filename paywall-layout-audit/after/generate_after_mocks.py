#!/usr/bin/env python3
"""After-fix mocks for PremiumModal + paywall (same method as ../AUDIT.md:
faithful static HTML from exact StyleSheet values, real Inter/Ionicons
fonts, RN dp = CSS px, insets 390x844 top47/bottom34, 360x740
top24/bottom16). Proves: PremiumModal footer+legal fully on screen and
feature list scrollable at both sizes in plans AND unavailable states;
paywall price + plan cards on the first screen with sticky close.
Measurements (element rects) written to measurements.json.
"""
import html, json, os, re, subprocess

OUT = os.path.dirname(os.path.abspath(__file__))
CHROME = os.path.expanduser(
    "~/.cache/ms-playwright/chromium_headless_shell-1217/"
    "chrome-headless-shell-linux64/chrome-headless-shell")

GLYPH = {"close":0xf24a,"star":0xf595,"checkmark-circle":0xf21e,
 "shield-checkmark":0xf578,"cloud-offline-outline":0xf25b,"sparkles":0xf58c,
 "people":0xf49f,"chatbubbles":0xf217,"camera":0xf1db,"flask":0xf31f,
 "cart":0xf202,"heart":0xf36a,"radio-button-on":0xf503,"radio-button-off":0xf500}
def ic(name, size, color, extra=""):
    return (f'<span class="icon" style="font-size:{size}px;width:{size}px;height:{size}px;'
            f'line-height:{size}px;color:{color};{extra}">&#x{GLYPH[name]:x};</span>')
def e(s): return html.escape(s)

LIGHT = dict(background="#F0F7FF", foreground="#0d1b2a", mutedForeground="#475569",
  accent="#0F766E", border="#BFDBFE")
DARK = dict(background="#0A1628", foreground="#F0F9FF", mutedForeground="#94A3B8",
  accent="#2DD4BF", border="#1E3A5F")
THEMES = {"light": LIGHT, "dark": DARK}
SIZES = {"390x844": (390, 844, 47, 34), "360x740": (360, 740, 24, 16)}

FEATURES = [
 ("people","Care Circle: More Than One Caregiver","Add more than one caregiver. Free includes 1 caregiver in total (including a primary caregiver saved in Settings), and critical-reading alerts to your saved caregivers are free on every plan — PRO only lifts the one-caregiver limit. Automatic alerts go to up to 5 contacts per alert."),
 ("chatbubbles","AI Companion & Voice Logging","Chat with the automated HEEDKEA AI companion and log readings by voice. The AI is not a clinician. The Home trend summary stays free — it is computed on your device and is not AI."),
 ("camera","AI Vision Meal Scan","Photograph your plate for an AI estimate of carbs and calories. Scanning a glucometer or BP-monitor screen stays free."),
 ("flask","Lab Result AI Analysis","Upload a lab report photo or PDF for an AI summary of its markers."),
 ("cart","Pharmacy Ordering","Message listed partner pharmacies on WhatsApp to order supplies. Browsing the directory is free; listings depend on pharmacies joining."),
 ("heart","Apple HealthKit Import (iOS)","Import glucose and blood pressure from Apple HealthKit on iPhone, where HealthKit is available. There is no Android health sync yet."),
]
UNAVAILABLE = "Subscriptions are not available in Expo Go. Install HEEDKEA from Google Play to subscribe."

CSS = """
@font-face{font-family:Inter_400Regular;src:url(../../fonts/Inter_400Regular.ttf)}
@font-face{font-family:Inter_500Medium;src:url(../../fonts/Inter_500Medium.ttf)}
@font-face{font-family:Inter_600SemiBold;src:url(../../fonts/Inter_600SemiBold.ttf)}
@font-face{font-family:Inter_700Bold;src:url(../../fonts/Inter_700Bold.ttf)}
@font-face{font-family:Inter_800ExtraBold;src:url(../../fonts/Inter_800ExtraBold.ttf)}
@font-face{font-family:Ionicons;src:url(../../fonts/Ionicons.ttf)}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:Inter_400Regular,sans-serif;-webkit-font-smoothing:antialiased}
.sys{font-family:Roboto,Arial,'Liberation Sans',sans-serif}
.icon{font-family:Ionicons;display:inline-block;text-align:center;flex-shrink:0}
.screen{height:100vh;display:flex;flex-direction:column;overflow:hidden;position:relative}
.scroll{flex:1 1 auto;min-height:0;overflow-y:auto;scrollbar-width:none}
.scroll::-webkit-scrollbar{display:none}
"""

JS = """
<script>
window.addEventListener('load',()=>{
 const out={vw:innerWidth,vh:innerHeight,items:{}};
 document.querySelectorAll('[data-m]').forEach(el=>{
   const r=el.getBoundingClientRect();
   out.items[el.dataset.m]={x:Math.round(r.x),y:Math.round(r.y),
     w:Math.round(r.width),h:Math.round(r.height),
     bottom:Math.round(r.bottom),
     scrollH:el.scrollHeight||null,clientH:el.clientHeight||null};
 });
 const d=document.createElement('div');d.id='meas';
 d.textContent=JSON.stringify(out);document.body.appendChild(d);
});
</script>
"""

def page(body, bg):
    return (f'<!DOCTYPE html><html><head><meta charset="utf-8"><style>{CSS}'
            f'body{{background:{bg}}}</style></head><body>{body}{JS}</body></html>')

def premium(theme, size, state):
    c = THEMES[theme]; w, h, top, bottom = SIZES[size]
    feats = "".join(f"""
      <div style="display:flex;flex-direction:row;align-items:flex-start;margin-bottom:14px">
        <div style="width:38px;height:38px;border-radius:12px;background:{c['accent']}15;display:flex;align-items:center;justify-content:center;margin-right:12px;flex-shrink:0">{ic(icon,20,c['accent'])}</div>
        <div style="flex:1">
          <div class="sys" style="font-size:15px;font-weight:700;color:{c['foreground']}">{e(title)}</div>
          <div class="sys" style="font-size:13px;line-height:17px;margin-top:2px;color:{c['mutedForeground']}">{e(desc)}</div>
        </div>
      </div>""" for icon, title, desc in FEATURES)
    def plan(title, price, selected, badge=""):
        return f"""
        <div data-m="plan-{title.split()[0].lower()}" style="display:flex;flex-direction:row;align-items:center;justify-content:space-between;padding:10px 14px;border-radius:14px;border:1.5px solid {c['accent'] if selected else c['border']};background:{c['accent']+'05' if selected else 'transparent'};margin-bottom:8px;min-height:56px">
          <div style="flex:1;margin-right:12px">
            <div style="display:flex;flex-direction:row;align-items:center">
              <span class="sys" style="font-size:14px;font-weight:700;color:{c['foreground']}">{title}</span>{badge}
            </div>
            <div class="sys" style="font-size:15px;font-weight:700;margin-top:2px;color:{c['foreground']}">{price}</div>
          </div>
          {ic('radio-button-on' if selected else 'radio-button-off',24,c['accent'] if selected else c['mutedForeground'])}
        </div>"""
    badge = ('<span style="background:#047857;color:#fff;font-size:11px;font-weight:800;'
             'padding:2px 6px;border-radius:4px;margin-left:8px" class="sys">BEST VALUE</span>')
    if state == "plans":
        plans_html = plan("Monthly Plan", "$8.99 / month", False) + \
                     plan("Annual Plan", "$49.99 / year ($4.17/month, billed yearly)", True, badge)
    else:
        plans_html = f"""
        <div data-m="unavailable" style="border:1px solid {c['border']};border-radius:12px;padding:12px;margin-bottom:8px">
          <div class="sys" style="font-size:13px;line-height:18px;color:{c['foreground']}">Plans unavailable. {UNAVAILABLE} HEEDKEA PRO is $8.99/month or $49.99/year ($4.17/month, billed yearly) when plans load.</div>
          <div style="min-height:44px;display:flex;align-items:center;padding:0 8px"><span style="font-size:14px;font-weight:700;text-decoration:underline;color:{c['accent']}" class="sys">Try again</span></div>
        </div>"""
    body = f"""
    <div class="screen" style="justify-content:flex-end;background:rgba(10,16,30,0.55)">
      <div data-m="sheet" style="height:90%;border-radius:32px 32px 0 0;overflow:hidden;background:{c['background']};display:flex;flex-direction:column">
        <div data-m="header" style="position:relative;padding:16px 20px 12px;background:linear-gradient(135deg,#6D28D9,#1D4ED8);display:flex;flex-direction:column;align-items:center;flex-shrink:0">
          <div data-m="close" style="position:absolute;top:4px;right:8px;width:48px;height:48px;display:flex;align-items:center;justify-content:center">{ic('close',24,'#fff')}</div>
          <div style="display:flex;flex-direction:row;align-items:center;gap:8px">
            {ic('sparkles',26,'#fff')}
            <span class="sys" style="font-size:22px;font-weight:900;color:#fff;letter-spacing:2px">HEEDKEA PRO</span>
          </div>
          <div class="sys" style="font-size:13px;line-height:17px;color:rgba(255,255,255,0.95);margin-top:4px;text-align:center;padding:0 16px">Core tracking, 1 caregiver with alerts, CSV export, device-screen scanning, and SOS stay free.</div>
        </div>
        <div class="scroll" data-m="featureList">
          <div style="padding:14px 20px 6px">{feats}</div>
        </div>
        <div data-m="footer" style="padding:12px 20px {max(bottom,12)}px;border-top:1px solid {c['border']};flex-shrink:0">
          {plans_html}
          <div data-m="subscribe" style="height:52px;border-radius:16px;background:#0F766E;display:flex;align-items:center;justify-content:center;margin-top:4px">
            <span class="sys" style="color:#fff;font-size:17px;font-weight:700">{'Subscribe to HEEDKEA PRO' if state=='plans' else 'Plans Unavailable'}</span>
          </div>
          <div data-m="restore" style="min-height:44px;display:flex;align-items:center;justify-content:center;padding:0 16px">
            <span style="font-size:14px;font-family:Inter_500Medium;text-decoration:underline;color:{c['mutedForeground']}">Restore Purchases</span>
          </div>
          <div data-m="disclaimer" class="sys" style="text-align:center;font-size:12px;line-height:16px;margin-top:6px;color:{c['mutedForeground']}">New phone? Sign in with the same Google Play (or Apple ID) account you subscribed with, then tap Restore Purchases — no need to pay again. Cancel anytime in your Google Play account settings. Payment charged at confirmation. Subscription auto-renews unless cancelled at least 24 hours before period end.</div>
          <div data-m="legal" style="display:flex;flex-direction:row;align-items:center;justify-content:center;gap:10px">
            <span style="min-height:44px;display:flex;align-items:center;padding:0 8px;font-size:14px;font-family:Inter_500Medium;text-decoration:underline;color:{c['accent']}">Terms of Use</span>
            <span style="font-size:14px;color:{c['mutedForeground']}">•</span>
            <span style="min-height:44px;display:flex;align-items:center;padding:0 8px;font-size:14px;font-family:Inter_500Medium;text-decoration:underline;color:{c['accent']}">Privacy Policy</span>
          </div>
        </div>
      </div>
    </div>"""
    return page(body, "#334155")

def paywall(theme, size):
    w, h, top, bottom = SIZES[size]
    feats = "".join(f"""
      <div style="display:flex;flex-direction:row;align-items:flex-start;margin-bottom:14px">
        {ic('checkmark-circle',22,'#34D399','margin-top:1px')}
        <div style="flex:1;margin-left:12px">
          <div style="font-size:15px;font-family:Inter_700Bold;color:#FFF">{e(title)}</div>
          <div style="font-size:13px;line-height:18px;margin-top:2px;color:rgba(255,255,255,0.85)">{e(desc)}</div>
        </div>
      </div>""" for _, title, desc in FEATURES)
    body = f"""
    <div class="screen" style="background:#0A0F1E;padding-top:{top}px">
      <div data-m="stickyHeader" style="display:flex;flex-direction:row;align-items:center;justify-content:space-between;padding:4px 12px;flex-shrink:0">
        <span style="font-size:15px;font-family:Inter_700Bold;color:rgba(255,255,255,0.85);letter-spacing:1px;margin-left:8px">HEEDKEA PRO</span>
        <div data-m="close" style="width:48px;height:48px;display:flex;align-items:center;justify-content:center">{ic('close',28,'#FFF')}</div>
      </div>
      <div class="scroll" data-m="scroll">
        <div style="padding-bottom:{bottom+24}px">
          <div style="display:flex;flex-direction:column;align-items:center;padding:0 20px;margin-bottom:16px">
            {ic('star',36,'#FBBF24')}
            <div style="font-size:26px;font-family:Inter_700Bold;color:#FFF;margin-top:8px;margin-bottom:6px">HEEDKEA PRO</div>
            <div style="font-size:14px;line-height:20px;color:rgba(255,255,255,0.88);text-align:center">Core tracking, 1 caregiver with critical-reading alerts, CSV export, glucometer/BP screen scanning, the on-device Home summary, pharmacy browsing, and SOS stay free.</div>
            <div data-m="priceSummary" style="font-size:16px;font-family:Inter_700Bold;color:#FFF;text-align:center;margin-top:10px">$49.99/year ($4.17/month, billed yearly) or $8.99/month</div>
          </div>
          <div style="padding:0 20px">
            <div data-m="plan-annual" style="position:relative;background:rgba(99,102,241,0.1);border:1px solid #6366F1;padding:16px;border-radius:16px;margin-bottom:12px;display:flex;flex-direction:column;align-items:center">
              <span style="position:absolute;top:-12px;background:#6366F1;color:#fff;font-size:11px;font-family:Inter_800ExtraBold;letter-spacing:0.5px;padding:4px 12px;border-radius:10px">MOST POPULAR</span>
              <div style="font-size:18px;font-family:Inter_600SemiBold;color:#FFF;margin-bottom:5px">Annual Plan</div>
              <div style="font-size:22px;font-family:Inter_700Bold;color:#FFF">$49.99 / year</div>
              <div style="font-size:14px;font-family:Inter_500Medium;color:#6EE7B7;margin-top:5px;text-align:center">$4.17/month, billed yearly. Cancel anytime.</div>
            </div>
            <div data-m="plan-monthly" style="background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);padding:16px;border-radius:16px;margin-bottom:12px;display:flex;flex-direction:column;align-items:center">
              <div style="font-size:18px;font-family:Inter_600SemiBold;color:#FFF;margin-bottom:5px">Monthly Plan</div>
              <div style="font-size:22px;font-family:Inter_700Bold;color:#FFF">$8.99 / month</div>
              <div style="font-size:13px;color:rgba(255,255,255,0.85);margin-top:4px">Cancel anytime</div>
            </div>
          </div>
          <div data-m="features" style="padding:0 24px;margin-top:20px;margin-bottom:8px">{feats}</div>
          <div style="display:flex;flex-direction:row;align-items:center;justify-content:center;gap:8px;background:rgba(16,185,129,0.1);margin:0 20px 24px;padding:10px 16px;border-radius:12px;border:1px solid rgba(16,185,129,0.2)">
            {ic('shield-checkmark',18,'#6EE7B7')}
            <span style="color:#6EE7B7;font-size:13px;font-family:Inter_500Medium;flex:1;text-align:center">Built for people managing diabetes &amp; hypertension</span>
          </div>
          <div style="margin-top:12px;min-height:48px;display:flex;align-items:center;justify-content:center;padding:0 16px">
            <span style="font-size:16px;font-family:Inter_500Medium;color:rgba(255,255,255,0.88);text-decoration:underline">Restore Purchases</span>
          </div>
          <div style="font-size:13px;line-height:19px;color:rgba(255,255,255,0.75);text-align:center;padding:0 32px;margin-top:2px">New phone? Sign in with the same Google Play (or Apple ID) account you subscribed with, then tap Restore Purchases to get PRO back — no need to pay again.</div>
          <div data-m="legal" style="margin-top:24px;padding:0 24px;display:flex;flex-direction:column;align-items:center;gap:12px">
            <div style="font-size:13px;line-height:19px;color:rgba(255,255,255,0.88);text-align:center">Payment will be charged to your Apple ID / Google Play account at confirmation of purchase. Subscription automatically renews unless cancelled at least 24 hours before the end of the current period. Manage or cancel your subscription anytime in your account settings.</div>
            <div style="display:flex;flex-direction:row;align-items:center;justify-content:center;gap:12px;margin-bottom:10px">
              <span style="min-height:48px;display:flex;align-items:center;padding:0 8px;color:#C7D2FE;font-size:14px;font-family:Inter_500Medium;text-decoration:underline">Terms of Use (EULA)</span>
              <span style="color:rgba(255,255,255,0.7);font-size:14px">•</span>
              <span style="min-height:48px;display:flex;align-items:center;padding:0 8px;color:#C7D2FE;font-size:14px;font-family:Inter_500Medium;text-decoration:underline">Privacy Policy</span>
            </div>
          </div>
        </div>
      </div>
    </div>"""
    return page(body, "#0A0F1E")

def render(name, html_str, w, h):
    html_path = os.path.join(OUT, "html", name + ".html")
    png_path = os.path.join(OUT, name + ".png")
    with open(html_path, "w") as f:
        f.write(html_str)
    base = [CHROME, "--headless", "--disable-gpu", "--no-sandbox",
            "--hide-scrollbars", "--force-device-scale-factor=1",
            f"--window-size={w},{h}", "--virtual-time-budget=3000"]
    subprocess.run(base + [f"--screenshot={png_path}", "file://" + html_path],
                   check=True, capture_output=True)
    r = subprocess.run(base + ["--dump-dom", "file://" + html_path],
                       check=True, capture_output=True, text=True)
    m = re.search(r'<div id="meas">(.*?)</div>', r.stdout, re.S)
    return json.loads(html.unescape(m.group(1))) if m else None

def main():
    measurements = {}
    for theme in THEMES:
        for size, (w, h, *_rest) in SIZES.items():
            for state in ("plans", "unavailable"):
                name = f"premium-{state}-{theme}-{size}"
                measurements[name] = render(name, premium(theme, size, state), w, h)
            name = f"paywall-plans-{theme}-{size}"
            measurements[name] = render(name, paywall(theme, size), w, h)
    with open(os.path.join(OUT, "measurements.json"), "w") as f:
        json.dump(measurements, f, indent=1)
    for name, m in measurements.items():
        it = m["items"]
        print(name, "vh", m["vh"],
              {k: (v["y"], v["bottom"], v.get("clientH"), v.get("scrollH"))
               for k, v in it.items() if k in
               ("sheet", "featureList", "footer", "legal", "priceSummary",
                "plan-annual", "plan-monthly", "close")})

if __name__ == "__main__":
    main()
