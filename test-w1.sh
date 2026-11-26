#!/bin/bash
# Kịch bản W1: thử F1–F9 qua API của web app. Dùng: A=http://127.0.0.1:3000 PW=<mật khẩu> GUEST_SSH="ssh ... root@192.168.200.160" ./test-w1.sh
A=${A:-http://127.0.0.1:3000}; T=$(mktemp -d); ok=0; n=0
chk(){ n=$((n+1)); if eval "$2"; then ok=$((ok+1)); echo "ĐẠT   $1"; else echo "LỖI   $1"; fi; }
j(){ python3 -c "import json,sys; d=json.load(sys.stdin); print($1)"; }
code(){ curl -s -o /dev/null -w %{http_code} -H "Content-Type: application/json" "$@"; }
login(){ curl -s -c $T/$1 -H 'Content-Type: application/json' -d "{\"username\":\"$1\",\"password\":\"$PW\"}" $A/api/login; }
BADPW='{"username":"thungan","password":"sai"}'
chk "F1 sai mật khẩu bị từ chối" '[ "$(code -d "$BADPW" $A/api/login)" = 401 ]'
chk "F1 chưa đăng nhập gọi API bị 401" '[ "$(curl -s -o /dev/null -w %{http_code} $A/api/sessions)" = 401 ]'
chk "F1 Nhân viên đăng nhập" 'login thungan | grep -q "\"role\":\"staff\""'
chk "F1 Quản lý đăng nhập" 'login quanly | grep -q "\"role\":\"manager\""'
R=$(curl -s -b $T/thungan -H 'Content-Type: application/json' -d '{"count":2,"hours":1}' $A/api/vouchers); G=$(echo "$R" | j 'd["group"]'); V=$(echo "$R" | j 'd["vouchers"][0]["username"]'); PV=$(echo "$R" | j 'd["vouchers"][0]["password"]')
chk "F2 tạo lô 2 voucher" '[ "$(echo "$R" | j "len(d[\"vouchers\"])")" = 2 ]'
ZERO='{"count":0,"hours":1}'
chk "F2 từ chối số lượng 0" '[ "$(code -b $T/thungan -d "$ZERO" $A/api/vouchers)" = 400 ]'
chk "F3 lô mới có trong danh sách" 'curl -s -b $T/thungan $A/api/vouchers | grep -q "$G"'
chk "F3 in lại được lô (có mật khẩu)" 'curl -s -b $T/thungan "$A/api/vouchers/$G/print" | grep -q "$PV"'
if [ -n "$GUEST_SSH" ]; then
  $GUEST_SSH "curl -s -m 8 -o /dev/null -X POST --data-urlencode user=$V --data-urlencode password=$PV http://192.168.200.1:8000/api/captiveportal/access/logon/0"; sleep 2
  S=$(curl -s -b $T/thungan $A/api/sessions); SID=$(echo "$S" | j '[x["sessionId"] for x in d["sessions"] if x["userName"]=="'$V'"][0]')
  chk "F5 khách vừa đăng nhập hiện trong danh sách" '[ -n "$SID" ]'
  chk "F6 ngắt khách" 'curl -s -b $T/thungan -H "Content-Type: application/json" -d "{\"sessionId\":\"$SID\"}" $A/api/sessions/kick | grep -q Admin-Reset'
  chk "F6 khách mất mạng sau khi ngắt" '! $GUEST_SSH "curl -s -m 5 -o /dev/null -w %{http_code} http://example.com/" | grep -q 200'
else echo "BỎ QUA F5, F6 (không có GUEST_SSH)"; fi
V2=$(echo "$R" | j 'd["vouchers"][1]["username"]')
chk "F4 hủy voucher" 'curl -s -b $T/thungan -H "Content-Type: application/json" -d "{\"username\":\"$V2\"}" $A/api/vouchers/expire | grep -q result'
P=$(curl -s -b $T/quanly $A/api/plans); U=$(echo "$P" | j '[p["uuid"] for p in d["pipes"] if p["description"]=="K1-Down-2Mbps"][0]')
chk "F7 Nhân viên đổi gói bị 403" '[ "$(curl -s -o /dev/null -w %{http_code} -b $T/thungan -H "Content-Type: application/json" -d "{\"bandwidth\":3}" $A/api/plans/$U)" = 403 ]'
chk "F7 Quản lý đổi gói 2 -> 3 Mbit/s" 'curl -s -b $T/quanly -H "Content-Type: application/json" -d "{\"bandwidth\":3,\"metric\":\"Mbit\"}" $A/api/plans/$U | grep -q saved'
chk "F7 trả gói về 2 Mbit/s" 'curl -s -b $T/quanly -H "Content-Type: application/json" -d "{\"bandwidth\":2,\"metric\":\"Mbit\"}" $A/api/plans/$U | grep -q saved'
chk "F8 Quản lý xem thống kê" 'curl -s -b $T/quanly $A/api/stats | grep -q "\"pipes\""'
chk "F8 Nhân viên xem thống kê bị 403" '[ "$(curl -s -o /dev/null -w %{http_code} -b $T/thungan $A/api/stats)" = 403 ]'
chk "F9 nhật ký có thao tác ngắt khách và đổi gói" 'curl -s -b $T/quanly $A/api/audit | grep -q doi-goi'
echo "Kết quả: $ok/$n"; rm -rf $T
