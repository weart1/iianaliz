#!/usr/bin/env bash
# Ставит или обновляет платформу на своём сервере с Ubuntu 24.04. Запускать от root:
#   bash install.sh [домен]
# Без домена берётся бесплатный адрес вида 1-2-3-4.sslip.io. Данные и пароли при обновлении сохраняются.
set -Eeuo pipefail
trap 'echo; echo "Установка остановилась на строке $LINENO. Скопируйте последние 30 строк и пришлите их."' ERR

main() {
  local repo=https://github.com/weart1/iianaliz.git node=22.21.1 port=3107
  local base=/opt/iianaliz data=/var/lib/iianaliz conf=/etc/iianaliz
  say() { printf '\n== %s\n' "$*"; }
  stop() { trap - ERR; printf '\nСтоп: %s\n' "$*"; exit 1; }
  as() { runuser -u iianaliz -- env HOME="$data" PATH="$base/node/bin:/usr/bin:/bin" PLAYWRIGHT_BROWSERS_PATH="$base/browsers" "$@"; }

  [ "$(id -u)" = 0 ] || stop 'запустите от root'
  . /etc/os-release; [ "${ID:-}" = ubuntu ] || stop 'нужен сервер с Ubuntu'
  [ "$(uname -m)" = x86_64 ] || stop 'нужен процессор x86_64'

  say 'Проверяю, не занято ли место'
  local busy web=caddy listen; listen=$(ss -Hltnp '( sport = :80 or sport = :443 )')
  if grep -q '"nginx"' <<< "$listen" && command -v nginx >/dev/null && systemctl is-active -q nginx; then web=nginx; echo 'На сервере уже есть nginx. Добавлю сайт рядом, остальные сайты не меняю'; fi
  busy=$(grep -v "\"$web\"" <<< "$listen" || true)
  [ -z "$busy" ] || { echo "$busy"; stop 'порты 80 или 443 уже заняты другой программой. Ничего не изменено'; }
  if [ $web = caddy ] && [ -s /etc/caddy/Caddyfile ] && ! grep -q '^# iianaliz' /etc/caddy/Caddyfile && ! grep -q 'The Caddyfile is an easy way' /etc/caddy/Caddyfile; then stop 'на сервере уже настроен Caddy для другого сайта. Ничего не изменено'; fi
  if ! systemctl cat iianaliz.service >/dev/null 2>&1 && [ -n "$(ss -Hltn "( sport = :$port )")" ]; then stop "порт $port уже занят. Ничего не изменено"; fi

  local ip host=${1:-}; ip=$(curl -4fsS --max-time 10 https://api.ipify.org)
  if [ -z "$host" ] && [ -f "$conf/host" ]; then host=$(cat "$conf/host"); fi
  host=${host:-${ip//./-}.sslip.io}
  [[ $host =~ ^[A-Za-z0-9.-]+$ ]] || stop 'в адресе сайта лишние знаки'
  points() { getent ahostsv4 "$1" 2>/dev/null | awk '{print $1}' | grep -qxF "$ip"; }
  local site=/etc/nginx/conf.d/iianaliz.conf acme=/var/www/iianaliz-acme
  if [ $web = nginx ]; then
    nginx -t 2>/dev/null || { nginx -t || true; stop 'в настройках nginx уже есть ошибка. Ничего не изменено'; }
    local dump; dump=$(nginx -T 2>/dev/null)
    grep -qE '^[^#]*include[[:space:]]+(/etc/nginx/)?conf\.d/\*\.conf;' <<< "$dump" || stop 'nginx настроен необычно: папка conf.d не подключена. Ничего не изменено'
    if [ ! -f $site ] && grep -E '^[[:space:]]*server_name' <<< "$dump" | tr ' ;' '\n\n' | grep -qxF "$host"; then stop "$host уже настроен в nginx. Ничего не изменено"; fi
  fi
  say "Проверяю, что $host ведёт на этот сервер ($ip)"
  local try=0
  until points "$host"; do
    try=$((try + 1)); [ "$try" -le 30 ] || stop "$host пока не ведёт на $ip. Проверьте в Cloudflare запись A и что облачко серое (DNS only), затем запустите команду ещё раз. Ничего не изменено"
    [ "$try" != 1 ] || echo 'Запись ещё не видна, жду до 5 минут'
    resolvectl flush-caches 2>/dev/null || true; sleep 10
  done

  say 'Ставлю программы'
  # NEEDRESTART_MODE=l: не перезапускать чужие программы после установки пакетов.
  export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l
  apt-get -o DPkg::Lock::Timeout=300 update -q
  apt-get -o DPkg::Lock::Timeout=300 install -yq git curl ca-certificates xz-utils openssl
  if [ $web = caddy ]; then apt-get install -yq caddy; elif ! command -v certbot >/dev/null; then apt-get install -yq certbot; fi
  local swap=/swapfile-iianaliz
  if [ "$(awk '/^(MemAvailable|SwapFree)/{n+=$2} END{print n}' /proc/meminfo)" -lt 3500000 ] && [ ! -e $swap ]; then
    say 'Свободной памяти мало, добавляю файл подкачки 3 ГБ'
    fallocate -l 3G $swap; chmod 600 $swap; mkswap $swap >/dev/null; swapon $swap; echo "$swap none swap sw 0 0" >> /etc/fstab
  fi

  id iianaliz >/dev/null 2>&1 || useradd --system --home-dir "$data" --shell /usr/sbin/nologin iianaliz
  install -d -o iianaliz -g iianaliz -m 750 "$data"; install -d -o iianaliz -g iianaliz "$base" "$base/browsers"; install -d -m 700 "$conf"

  if [ "$("$base/node/bin/node" -v 2>/dev/null || true)" != "v$node" ]; then
    say "Ставлю Node.js $node"
    local tmp f="node-v$node-linux-x64.tar.xz"; tmp=$(mktemp -d)
    curl -fsSL -o "$tmp/$f" "https://nodejs.org/dist/v$node/$f"
    curl -fsSL "https://nodejs.org/dist/v$node/SHASUMS256.txt" | grep " $f\$" > "$tmp/sum"; (cd "$tmp" && sha256sum -c sum)
    install -d "$base/node"; tar -xJf "$tmp/$f" -C "$base/node" --strip-components=1 --no-same-owner
  fi

  say 'Скачиваю проект'
  systemctl stop iianaliz 2>/dev/null || true
  if [ -d "$base/app/.git" ]; then as git -C "$base/app" pull --ff-only; else as git clone --depth 1 "$repo" "$base/app"; fi
  cd "$base/app"
  say 'Собираю, это несколько минут'
  # Сборка уступает остальным программам, а если память кончится, остановится она, а не они.
  echo 800 > /proc/$BASHPID/oom_score_adj; renice -n 15 -p $BASHPID >/dev/null
  as npm ci --no-audit --no-fund
  as env NODE_OPTIONS=--max-old-space-size=1536 NEXT_TELEMETRY_DISABLED=1 npm run build
  say 'Ставлю браузер для анализа страниц'
  env PATH="$base/node/bin:$PATH" node_modules/.bin/playwright install-deps chromium
  as npm run browser

  echo "$host" > "$conf/host"

  # Свои настройки, например ANTHROPIC_API_KEY, пишите в /etc/iianaliz/env: обновление его не трогает.
  [ -f "$conf/env" ] || { (umask 077; echo '# ANTHROPIC_API_KEY=' > "$conf/env"); }
  # Свои ключи не трогаем, только подсказываем названия новых.
  local k; for k in RUNWARE_API_KEY GOOGLE_CLIENT_ID GOOGLE_CLIENT_SECRET GITHUB_CLIENT_ID GITHUB_CLIENT_SECRET RESEND_API_KEY MAIL_FROM STRIPE_SECRET_KEY OPENAI_ADS_KEY; do grep -q "$k=" "$conf/env" || echo "# $k=" >> "$conf/env"; done
  [ -f "$conf/password" ] || { (umask 077; openssl rand -hex 12 > "$conf/password"); }

  cat > /etc/systemd/system/iianaliz.service <<UNIT
[Unit]
Description=iianaliz
After=network-online.target
Wants=network-online.target

[Service]
User=iianaliz
WorkingDirectory=$base/app
Environment=NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOME=$data DATA_DIR=$data/data PLAYWRIGHT_BROWSERS_PATH=$base/browsers APP_HOST=$host
EnvironmentFile=$conf/env
ExecStart=$base/node/bin/node node_modules/next/dist/bin/next start -H 127.0.0.1 -p $port
Restart=on-failure
RestartSec=5
OOMScoreAdjust=500
MemoryMax=1200M
Nice=0
NoNewPrivileges=yes
PrivateTmp=yes
ProtectSystem=strict
ProtectHome=yes
ReadWritePaths=$data $base/app/.next
IPAddressDeny=169.254.0.0/16 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16

[Install]
WantedBy=multi-user.target
UNIT

  if [ $web = caddy ]; then
  local hash; hash=$(caddy hash-password --plaintext "$(cat "$conf/password")")
  cat > /etc/caddy/Caddyfile <<CADDY
# iianaliz: файл перезаписывается установщиком
$host {
	@admin path /admin /admin/* /api/admin/*
	basicauth @admin {
		admin $hash
	}
	reverse_proxy 127.0.0.1:$port
}
CADDY
  if points "www.$host"; then printf 'www.%s {\n\tredir https://%s{uri}\n}\n' "$host" "$host" >> /etc/caddy/Caddyfile; fi
  caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || stop 'Caddy не принял настройки'
  else
    [ -z "$(ss -Hltn '( sport = :443 )' | grep -F '[::]' || true)" ] || local v6=1
    http() { cat <<NGINX
# iianaliz: файл перезаписывается установщиком
server {
	listen 80;
${v6:+	listen [::]:80;}
	server_name $names;
	location ^~ /.well-known/acme-challenge/ { root $acme; default_type text/plain; }
	location / { return 301 https://$host\$request_uri; }
}
NGINX
    }
    tls() { cat <<NGINX
server {
	listen 443 ssl;
${v6:+	listen [::]:443 ssl;}
	server_name $1;
	ssl_certificate /etc/letsencrypt/live/$cert/fullchain.pem;
	ssl_certificate_key /etc/letsencrypt/live/$cert/privkey.pem;
NGINX
    }
    apply() { nginx -t 2>/dev/null && systemctl reload nginx && sleep 1 && return 0; nginx -t || true; undo; stop 'nginx не принял настройки. Файл сайта убран, остальные сайты работают как раньше'; }
    undo() { if [ -f "$conf/nginx.old" ]; then cp "$conf/nginx.old" $site; else rm -f $site; fi; if nginx -t 2>/dev/null; then systemctl reload nginx; fi; }
    local names=$host cert=iianaliz; if points "www.$host"; then names="$host www.$host"; fi
    if [ -f $site ]; then cp $site "$conf/nginx.old"; fi
    install -d $acme; printf 'admin:%s\n' "$(openssl passwd -apr1 -stdin < "$conf/password")" > /etc/nginx/iianaliz.htpasswd
    if [ ! -f $site ]; then http > $site; apply; fi
    say 'Получаю бесплатный сертификат HTTPS'
    certbot certonly --webroot -w $acme --cert-name $cert $(printf -- '-d %s ' $names) --non-interactive --agree-tos --register-unsafely-without-email --keep-until-expiring --expand --deploy-hook 'systemctl reload nginx' || { undo; stop 'сертификат не выдан, причина выше. Файл сайта убран, остальные сайты работают как раньше'; }
    {
      http; tls "$host"; cat <<NGINX
	client_max_body_size 5m;
	# Клиенты входят в кабинет сами. Общим паролем закрыта только админка.
	location / {
		proxy_pass http://127.0.0.1:$port;
		proxy_http_version 1.1;
		proxy_set_header Host \$host;
		proxy_set_header Authorization "";
		proxy_set_header X-Forwarded-Proto https;
		proxy_set_header X-Forwarded-For \$remote_addr;
		proxy_read_timeout 300s;
	}
	# Claude входит по своему ключу, поэтому здесь заголовок с ключом доходит до платформы.
	location = /mcp {
		proxy_pass http://127.0.0.1:$port;
		proxy_http_version 1.1;
		proxy_set_header Host \$host;
		proxy_set_header X-Forwarded-Proto https;
		proxy_set_header X-Forwarded-For \$remote_addr;
		proxy_buffering off;
		proxy_read_timeout 300s;
	}
	location ~ ^/(admin|api/admin)(/|\$) {
		auth_basic "Upvertly";
		auth_basic_user_file /etc/nginx/iianaliz.htpasswd;
		proxy_pass http://127.0.0.1:$port;
		proxy_http_version 1.1;
		proxy_set_header Host \$host;
		proxy_set_header Authorization "";
		proxy_set_header X-Forwarded-Proto https;
		proxy_set_header X-Forwarded-For \$remote_addr;
		proxy_read_timeout 300s;
	}
}
NGINX
      if [ "$names" != "$host" ]; then tls "www.$host"; printf '\treturn 301 https://%s$request_uri;\n}\n' "$host"; fi
    } > $site
    apply
  fi
  if ufw status 2>/dev/null | grep -q '^Status: active'; then ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; fi

  say 'Запускаю'
  systemctl daemon-reload; systemctl enable -q iianaliz; systemctl restart iianaliz
  if [ $web = caddy ]; then systemctl enable -q caddy; systemctl restart caddy; fi
  local up= me=; for _ in $(seq 45); do if me=$(curl -fsS -H "Host: $host" "http://127.0.0.1:$port/api/admin/me" 2>/dev/null); then up=1; break; fi; sleep 2; done
  [ -n "$up" ] || { journalctl -u iianaliz -n 30 --no-pager; stop 'платформа не запустилась, причина выше'; }
  local open= auth; auth="admin:$(cat "$conf/password")"
  for _ in $(seq 30); do if curl -fsS -o /dev/null --max-time 5 -K - "https://$host/" 2>/dev/null <<< "user = \"$auth\""; then open=1; break; fi; sleep 3; done
  local code; code=$(journalctl -u iianaliz --since '-10 min' --no-pager -o cat | sed -n 's/^Код для создания владельца админки: //p' | tail -1)

  printf '\n========================================\nСайт:    https://%s\nАдминка: https://%s/admin\nИмя:     admin\nПароль:  %s\n' "$host" "$host" "$(cat "$conf/password")"
  [ -z "$code" ] || printf 'Код для создания владельца: %s\n' "$code"
  printf '========================================\n'
  grep -Eq '^(GOOGLE_CLIENT_ID|GITHUB_CLIENT_ID|RESEND_API_KEY)=.' "$conf/env" || echo "Регистрация пока закрыта: добавьте ключи Google, GitHub или Resend в $conf/env, затем systemctl restart iianaliz"
  [ -n "$open" ] || echo "Платформа работает, но снаружи сайт пока не открылся. Откройте порты 80 и 443 в Networking → Firewalls и посмотрите: journalctl -u $web -n 30"
}
main "$@"
