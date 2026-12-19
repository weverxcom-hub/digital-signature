#!/usr/bin/env python3
"""End-to-end test of stage 2 (official PIN + Telegram OTP signing).

Needs: a disposable DB, the app on 127.0.0.1:3999 started with
TELEGRAM_BOT_TOKEN=x TELEGRAM_BOT_USERNAME=tte_uji_bot
TELEGRAM_WEBHOOK_SECRET=rahasia-webhook-uji TELEGRAM_API_BASE=http://127.0.0.1:3998
and scripts/fake-telegram.mjs on 3998. Never point it at production.
"""
import http.cookiejar, json, re, sys, urllib.error, urllib.parse, urllib.request, uuid

B = "http://127.0.0.1:3999"
T = "http://127.0.0.1:3998"
SECRET = "rahasia-webhook-uji"
results = []

def check(name, got, want):
    ok = got == want
    results.append(ok)
    print(("LULUS " if ok else "GAGAL ") + f" {name} ({got!r}" + ("" if ok else f", harap {want!r}") + ")")

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None

def client():
    jar = http.cookiejar.CookieJar()
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar), NoRedirect())

def req(op, method, path, body=None, headers=None, raw=None, ctype=None):
    h = {"origin": B, **(headers or {})}
    data = None
    if raw is not None:
        data = raw
        if ctype: h["content-type"] = ctype
    elif body is not None:
        data = json.dumps(body).encode()
        h["content-type"] = "application/json"
    r = urllib.request.Request(B + path if path.startswith("/") else path, data=data, headers=h, method=method)
    try:
        resp = op.open(r, timeout=30)
        code, content, hdrs = resp.status, resp.read(), resp.headers
    except urllib.error.HTTPError as e:
        code, content, hdrs = e.code, e.read(), e.headers
    try:
        js = json.loads(content)
    except Exception:
        js = None
    return code, js, content, hdrs

def login(op, email, pw):
    _, js, _, _ = req(op, "GET", "/api/auth/csrf")
    form = urllib.parse.urlencode({"csrfToken": js["csrfToken"], "email": email, "password": pw, "json": "true"}).encode()
    req(op, "POST", "/api/auth/callback/credentials", raw=form, ctype="application/x-www-form-urlencoded")

def tg_messages():
    return json.loads(urllib.request.urlopen(T + "/messages").read())

def tg_clear():
    urllib.request.urlopen(urllib.request.Request(T + "/messages", method="DELETE"))

def last_code():
    for m in reversed(tg_messages()):
        mm = re.search(r"<b>(\d{6})</b>", m.get("text", ""))
        if mm:
            return mm.group(1)
    return None

def multipart(field, filename, data, ctype):
    boundary = uuid.uuid4().hex
    body = (f"--{boundary}\r\nContent-Disposition: form-data; name=\"{field}\"; filename=\"{filename}\"\r\n"
            f"Content-Type: {ctype}\r\n\r\n").encode() + data + f"\r\n--{boundary}--\r\n".encode()
    return body, f"multipart/form-data; boundary={boundary}"

def pdf(text):
    s = f"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]>>endobj\n% {text}\ntrailer<</Root 1 0 R>>\n%%EOF\n"
    return s.encode()

def upload(op, aid, data, name="surat.pdf", ctype="application/pdf"):
    body, ct = multipart("file", name, data, ctype)
    return req(op, "POST", f"/api/archives/{aid}/document", raw=body, ctype=ct)

admin = client()
code, js, _, _ = req(admin, "GET", "/api/setup")
if js and js.get("needsSetup"):
    req(admin, "POST", "/api/setup", {"organizationName": "Universitas Gajayana Malang", "adminName": "Admin Uji", "adminEmail": "admin@uji.local", "adminPassword": "KataSandiUji123"})
login(admin, "admin@uji.local", "KataSandiUji123")
check("admin masuk", req(admin, "GET", "/dashboard")[0], 200)
tg_clear()

# --- akun pejabat ---
_, sig, _, _ = req(admin, "POST", "/api/signatories", {"name": "Dr. Pejabat Uji, M.M.", "position": "Rektor", "unit": "Rektorat"})
sid = sig["id"]
check("respon penandatangan tanpa hash PIN", "pinHash" in json.dumps(sig), False)
c, acc, _, _ = req(admin, "POST", f"/api/signatories/{sid}/account", {"email": "rektor@uji.local"})
check("buat akun pejabat", c, 200)
token = acc["activationUrl"].rsplit("/", 1)[1]
check("halaman aktivasi terbuka", req(client(), "GET", f"/aktivasi/{token}")[0], 200)
check("aktivasi kata sandi pendek ditolak", req(client(), "POST", "/api/activate", {"token": token, "password": "pendek"})[0], 400)
check("aktivasi", req(client(), "POST", "/api/activate", {"token": token, "password": "SandiPejabat2027"})[0], 200)
check("tautan aktivasi sekali pakai", req(client(), "POST", "/api/activate", {"token": token, "password": "SandiLain20277"})[0], 410)
c, _, _, _ = req(admin, "POST", f"/api/signatories/{sid}/account", {"email": "x@uji.local"})
check("akun aktif tidak bisa dibuat ulang tanpa reset", c, 409)

off = client()
login(off, "rektor@uji.local", "SandiPejabat2027")
c, _, _, h = req(off, "GET", "/dashboard")
check("pejabat dialihkan ke /dashboard/pejabat", (c, h.get("location", "").endswith("/dashboard/pejabat")), (307, True))
check("halaman pejabat terbuka", req(off, "GET", "/dashboard/pejabat")[0], 200)
check("pejabat tak bisa daftar arsip admin", req(off, "GET", "/api/archives")[0], 403)
check("pejabat tak bisa daftar penandatangan", req(off, "GET", "/api/signatories")[0], 403)
check("admin tak bisa pakai API pejabat", req(admin, "POST", "/api/pejabat/telegram", {})[0], 403)

# --- Telegram ---
c, js, _, _ = req(off, "POST", "/api/pejabat/telegram", {})
check("minta tautan Telegram", c, 200)
link_code = js["url"].split("start=")[1]
check("tautan menunjuk bot", js["url"].startswith("https://t.me/tte_uji_bot?start="), True)
upd = {"message": {"chat": {"id": 555001, "type": "private"}, "text": f"/start {link_code}"}}
check("webhook tanpa rahasia ditolak", req(client(), "POST", "/api/telegram/webhook", upd)[0], 403)
check("webhook rahasia salah ditolak", req(client(), "POST", "/api/telegram/webhook", upd, {"x-telegram-bot-api-secret-token": "salah"})[0], 403)
grp = {"message": {"chat": {"id": -100, "type": "group"}, "text": f"/start {link_code}"}}
req(client(), "POST", "/api/telegram/webhook", grp, {"x-telegram-bot-api-secret-token": SECRET})
check("webhook grup diabaikan", req(off, "POST", "/api/pejabat/pin/start", {})[0], 409)
check("webhook menautkan", req(client(), "POST", "/api/telegram/webhook", upd, {"x-telegram-bot-api-secret-token": SECRET})[0], 200)
check("bot membalas tertaut", any("tertaut sebagai" in m.get("text", "") and m.get("chat_id") == "555001" for m in tg_messages()), True)
check("kode tautan sekali pakai", (req(client(), "POST", "/api/telegram/webhook", upd, {"x-telegram-bot-api-secret-token": SECRET})[0], "tidak berlaku" in tg_messages()[-1]["text"]), (200, True))

# --- PIN ---
c, js, _, _ = req(off, "POST", "/api/pejabat/pin/start", {})
check("kode buat PIN dikirim", (c, last_code() is not None), (200, True))
ch = js["challengeId"]
check("PIN lemah ditolak", req(off, "POST", "/api/pejabat/pin", {"challengeId": ch, "otp": last_code(), "pin": "123456"})[0], 400)
check("kode PIN salah ditolak", req(off, "POST", "/api/pejabat/pin", {"challengeId": ch, "otp": "000001" if last_code() != "000001" else "000002", "pin": "482915"})[0], 401)
check("PIN dibuat", req(off, "POST", "/api/pejabat/pin", {"challengeId": ch, "otp": last_code(), "pin": "482915"})[0], 200)
check("kode PIN tidak bisa dipakai ulang", req(off, "POST", "/api/pejabat/pin", {"challengeId": ch, "otp": last_code(), "pin": "730264"})[0], 410)
check("pindah Telegram butuh PIN", req(off, "POST", "/api/pejabat/telegram", {"pin": "999999"})[0], 401)
check("ganti PIN butuh PIN lama", req(off, "POST", "/api/pejabat/pin/start", {"currentPin": "999998"})[0], 401)

# --- arsip & PDF ---
_, a1, _, _ = req(admin, "POST", "/api/archives", {"number": "1/SK/UNIGA/XII/2026", "subject": "SK Uji Tahap 2", "issuedAt": "2026-12-19", "requiredSignatoryIds": [sid]})
aid = a1["id"]
check("tanda tangan sebelum PDF ditolak", req(off, "POST", f"/api/pejabat/archives/{aid}/sign/start", {"pin": "482915"})[0], 409)
check("unggah bukan PDF ditolak", upload(admin, aid, b"bukan pdf", "x.pdf")[0], 400)
tg_clear()
c, js, _, _ = upload(admin, aid, pdf("versi 1"))
check("unggah PDF", c, 200)
check("pejabat diberi tahu", any("menunggu tanda tangan" in m.get("text", "") for m in tg_messages()), True)
c, _, content, h = req(off, "GET", f"/api/archives/{aid}/document")
check("pejabat bisa membaca PDF", (c, h.get("content-type"), content[:5]), (200, "application/pdf", b"%PDF-"))
check("halaman surat pejabat", req(off, "GET", f"/dashboard/pejabat/{aid}")[0], 200)
check("pengunjung tanpa login tak bisa membaca PDF", req(client(), "GET", f"/api/archives/{aid}/document")[0], 401)
check("ikat hash manual ditolak setelah PDF ada", req(admin, "PUT", f"/api/archives/{aid}/document-hash", {"sha256": "a" * 64})[0], 409)
check("tanda tangan atas nama tetap mati", req(admin, "POST", f"/api/archives/{aid}/sign", {"signatoryId": sid})[0], 403)

# --- tanda tangan ---
check("PIN salah ditolak", req(off, "POST", f"/api/pejabat/archives/{aid}/sign/start", {"pin": "111222"})[0], 401)
tg_clear()
c, js, _, _ = req(off, "POST", f"/api/pejabat/archives/{aid}/sign/start", {"pin": "482915"})
check("PIN benar, kode dikirim", c, 200)
code1 = last_code()
check("pesan kode menyebut nomor surat", "1/SK/UNIGA/XII/2026" in tg_messages()[-1]["text"], True)
wrong = "000000" if code1 != "000000" else "111111"
check("kode salah ditolak", req(off, "POST", f"/api/pejabat/archives/{aid}/sign/confirm", {"challengeId": js["challengeId"], "otp": wrong})[0], 401)
c, sjs, _, _ = req(off, "POST", f"/api/pejabat/archives/{aid}/sign/confirm", {"challengeId": js["challengeId"], "otp": code1})
check("tanda tangan dibuat", c, 201)
check("kode tidak bisa dipakai ulang", req(off, "POST", f"/api/pejabat/archives/{aid}/sign/confirm", {"challengeId": js["challengeId"], "otp": code1})[0], 409)
c, v, _, _ = req(client(), "GET", f"/api/verify/{sjs['token']}")
check("verifikasi publik sah", (c, v.get("status")), (200, "valid"))
_, adet, _, _ = req(admin, "GET", f"/api/archives/{aid}")
check("status arsip FULLY_SIGNED", adet["status"], "FULLY_SIGNED")
check("tanda tangan bermetode PIN_OTP + sidik PDF", (adet["signatures"][0]["method"], bool(adet["signatures"][0]["documentSha256"])), ("PIN_OTP", True))
check("detail admin tanpa hash PIN", "pinHash" in json.dumps(adet), False)
check("PDF terkunci setelah ditandatangani", upload(admin, aid, pdf("versi 2"))[0], 409)
check("QR & stempel tetap jalan", (req(admin, "GET", f"/api/archives/{aid}/qr")[0], req(admin, "GET", f"/api/archives/{aid}/stamp")[0]), (200, 200))

# --- PDF diganti di tengah jalan ---
_, a2, _, _ = req(admin, "POST", "/api/archives", {"number": "2/SK/UNIGA/XII/2026", "subject": "SK Uji Ganti PDF", "issuedAt": "2026-12-19", "requiredSignatoryIds": [sid]})
upload(admin, a2["id"], pdf("a2 v1"))
c, js, _, _ = req(off, "POST", f"/api/pejabat/archives/{a2['id']}/sign/start", {"pin": "482915"})
code2 = last_code()
upload(admin, a2["id"], pdf("a2 v2"))
check("kode batal bila PDF diganti", req(off, "POST", f"/api/pejabat/archives/{a2['id']}/sign/confirm", {"challengeId": js["challengeId"], "otp": code2})[0], 410)

# --- tolak ---
check("tolak tanpa alasan cukup ditolak", req(off, "POST", f"/api/pejabat/archives/{a2['id']}/decline", {"reason": "x"})[0], 400)
c, js, _, _ = req(off, "POST", f"/api/pejabat/archives/{a2['id']}/decline", {"reason": "Nomor surat salah, mohon diperbaiki."})
check("pejabat menolak → DECLINED", (c, js.get("status")), (200, "DECLINED"))
check("pejabat masih bisa berubah pikiran setelah menolak", req(off, "POST", f"/api/pejabat/archives/{a2['id']}/sign/start", {"pin": "482915"})[0], 200)
upload(admin, a2["id"], pdf("a2 v3 perbaikan"))
_, adet2, _, _ = req(admin, "GET", f"/api/archives/{a2['id']}")
check("PDF perbaikan menghapus penolakan", adet2["status"], "PENDING")

# --- penguncian PIN ---
codes = [req(off, "POST", f"/api/pejabat/archives/{a2['id']}/sign/start", {"pin": p})[0] for p in ["100001", "100002", "100003", "100004", "100005"]]
check("PIN salah 5x → terkunci", codes[-1], 423)
check("PIN benar pun ditolak saat terkunci", req(off, "POST", f"/api/pejabat/archives/{a2['id']}/sign/start", {"pin": "482915"})[0], 423)
check("pemberitahuan kunci ke Telegram", "dikunci 15 menit" in tg_messages()[-1]["text"], True)
check("reset PIN oleh super admin", req(admin, "POST", f"/api/signatories/{sid}/reset-pin")[0], 200)
check("setelah reset, PIN lama tak berlaku", req(off, "POST", f"/api/pejabat/archives/{a2['id']}/sign/start", {"pin": "482915"})[0], 409)

# --- kebocoran ---
_, _, html, _ = req(admin, "GET", "/dashboard/signatories")
check("halaman penandatangan tanpa hash PIN/kode", any(k in html.decode() for k in ["pinHash", "pinSalt", "telegramLinkCodeHash", "telegramChatId"]), False)

print(f"== {sum(results)} lulus, {len(results) - sum(results)} gagal")
sys.exit(0 if all(results) else 1)
