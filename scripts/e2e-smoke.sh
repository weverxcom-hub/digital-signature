#!/bin/bash
# Smoke test against a running local server on 127.0.0.1:3999 with a
# disposable database. Argument: 403 (production mode, proxy signing off)
# or ok (TTE_IZINKAN_ATAS_NAMA=1). Never point it at production.
# usage: e2e-ttd.sh <expect_sign: ok|403>
B=http://127.0.0.1:3999; J=$(mktemp); D=$(mktemp -d); pass=0; fail=0
chk(){ if [ "$2" = "$3" ]; then echo "LULUS  $1 ($2)"; pass=$((pass+1)); else echo "GAGAL  $1 (dapat $2, harap $3)"; fail=$((fail+1)); fi; }
c(){ curl -s -b $J -c $J "$@"; }

chk "dashboard tanpa login dialihkan" "$(curl -s -o /dev/null -w '%{http_code}' $B/dashboard)" 307
chk "halaman depan" "$(curl -s -o /dev/null -w "%{http_code}" -L $B/)" 200
s=$(curl -s $B/api/setup); if echo "$s" | grep -q true; then
  chk "setup awal" "$(curl -s -o /dev/null -w '%{http_code}' -H 'content-type: application/json' -d '{"organizationName":"Universitas Gajayana Malang","adminName":"Admin Uji","adminEmail":"admin@uji.local","adminPassword":"KataSandiUji123"}' $B/api/setup)" 200
fi
chk "setup kedua ditolak" "$(curl -s -o /dev/null -w '%{http_code}' -H 'content-type: application/json' -d '{"organizationName":"X Y","adminName":"Jahat","adminEmail":"j@x.local","adminPassword":"KataSandiUji123"}' $B/api/setup)" 409
csrf=$(c $B/api/auth/csrf | python3 -c 'import json,sys;print(json.load(sys.stdin)["csrfToken"])')
c -o /dev/null -X POST --data-urlencode "csrfToken=$csrf" --data-urlencode email=admin@uji.local --data-urlencode password=KataSandiUji123 --data-urlencode json=true $B/api/auth/callback/credentials
chk "login admin" "$(c -o /dev/null -w '%{http_code}' $B/dashboard)" 200
sid=$(c -H 'content-type: application/json' -d '{"name":"Dr. Uji Pejabat, M.Si.","position":"Wakil Rektor I","unit":"Rektorat"}' $B/api/signatories | python3 -c 'import json,sys;d=json.load(sys.stdin);print((d.get("signatory") or d).get("id",""))')
chk "buat penandatangan" "$([ -n "$sid" ] && echo ada)" ada
aid=$(c -H 'content-type: application/json' -d "{\"number\":\"1/UJI/XII/2026\",\"subject\":\"Surat uji Next 16\",\"issuedAt\":\"2026-12-19\",\"requiredSignatoryIds\":[\"$sid\"]}" $B/api/archives | python3 -c 'import json,sys;d=json.load(sys.stdin);print((d.get("archive") or d).get("id",""))')
chk "buat arsip" "$([ -n "$aid" ] && echo ada)" ada
chk "halaman detail arsip" "$(c -o $D/detail.html -w '%{http_code}' $B/dashboard/archives/$aid)" 200
r=$(c -o $D/sign.json -w '%{http_code}' -H 'content-type: application/json' -d "{\"signatoryId\":\"$sid\"}" $B/api/archives/$aid/sign)
if [ "$1" = "403" ]; then
  chk "tanda tangan atas nama DITOLAK" "$r" 403
  chk "pesan penolakan berbahasa Indonesia" "$(grep -c 'atas nama pejabat dimatikan' $D/sign.json)" 1
  chk "tombol tanda tangan disembunyikan" "$(grep -c 'Sign as this signer' $D/detail.html)" 0
  chk "keterangan tampil di halaman" "$(grep -c 'atas nama pejabat dimatikan' $D/detail.html)" 1
else
  chk "tanda tangan (mode uji)" "$r" 201
  tok=$(python3 -c "import json;d=json.load(open('$D/sign.json'));s=d.get('signature') or d;print(s.get('token',''))")
  chk "QR PNG" "$(c -o $D/qr.png -w '%{http_code}' $B/api/archives/$aid/qr)" 200
  chk "QR berupa PNG" "$(file -b $D/qr.png | cut -d' ' -f1)" PNG
  chk "stempel PNG" "$(c -o $D/stamp.png -w '%{http_code}' $B/api/archives/$aid/stamp)" 200
  python3 -c "from pypdf import PdfWriter;w=PdfWriter();w.add_blank_page(595,842);w.write('$D/in.pdf')" 2>/dev/null || /home/wvx/.local/share/dosen-tools/venv/bin/python -c "from pypdf import PdfWriter;w=PdfWriter();w.add_blank_page(595,842);w.write('$D/in.pdf')"
  chk "bubuhkan ke PDF" "$(c -o $D/out.pdf -w '%{http_code}' -F file=@$D/in.pdf -F page=last $B/api/archives/$aid/embed-pdf)" 200
  chk "hasil berupa PDF" "$(head -c4 $D/out.pdf)" "%PDF"
  chk "verifikasi publik API" "$(curl -s -o $D/v.json -w '%{http_code}' $B/api/verify/$tok)" 200
  chk "status verifikasi sah" "$(grep -o "\"status\":\"[a-z_]*\"" $D/v.json | head -1)" "\"status\":\"valid\""
  chk "halaman verifikasi" "$(curl -s -o /dev/null -w '%{http_code}' $B/verify/$tok)" 200
  chk "verify tak bisa dibingkai" "$(curl -sI $B/verify/$tok | grep -ci 'x-frame-options: DENY')" 1
  chk "token palsu ditolak" "$(curl -s -o /dev/null -w '%{http_code}' $B/api/verify/tokenpalsu123)" 404
  cp $D/stamp.png /tmp/claude-1000/-home-wvx/13df5be0-4349-4280-82b8-f5b044cc2cf9/scratchpad/stempel-next16.png
fi
echo "== $pass lulus, $fail gagal"; rm -rf $J $D
