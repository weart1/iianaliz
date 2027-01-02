// Пиксель ChatGPT Ads. Работает только на нашем сайте. На странице входа его нет: там в адресе бывает одноразовый ключ.
(() => {
  if (!/^(www\.)?upvertly\.com$/.test(location.hostname)) return;
  const KEY = 'upvertly-ads', zone = Intl.DateTimeFormat().resolvedOptions().timeZone || '', read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const ask = /^Europe\/|^Atlantic\/(Reykjavik|Canary|Madeira|Azores|Faroe)|^Asia\/(Nicosia|Famagusta)|^Africa\/Ceuta|^Arctic\//.test(zone), off = navigator.globalPrivacyControl === true;
  const fresh = /(^|;\s*)upvertly_new=1/.test(document.cookie); let on = false;
  // В Европе ничего не загружаем, пока человек не согласился.
  const start = () => {
    if (on) { window.oaiq('consent', true); return; } on = true;
    !function(w,d,s,u){if(w.oaiq)return;var q=function(){q.q.push(arguments)};q.q=[];w.oaiq=q;var j=d.createElement(s);j.async=1;j.src=u;var f=d.getElementsByTagName(s)[0];f.parentNode.insertBefore(j,f);}(window,document,'script','https://bzrcdn.openai.com/sdk/oaiq.min.js');
    window.oaiq('init', { pixelId: 'XYvodv8gj5ESqwRQZ3cX82' });
    if (fresh) window.oaiq('measure', 'registration_completed', { type: 'customer_action' });
  };
  if (fresh) document.cookie = 'upvertly_new=; Path=/; Max-Age=0; SameSite=Lax; Secure';
  const said = read(); if (!off && (ask ? said === '1' : said !== '0')) start();
  if (!document.currentScript?.hasAttribute('data-ask') || off) return;
  const set = yes => { try { localStorage.setItem(KEY, yes ? '1' : '0'); } catch {} if (yes) start(); else if (on) window.oaiq('consent', false); document.getElementById('adbar')?.remove(); };
  const show = () => {
    if (document.getElementById('adbar')) return; const b = document.createElement('div'); b.id = 'adbar'; b.setAttribute('role', 'region'); b.setAttribute('aria-label', 'Ad measurement');
    b.innerHTML = '<p>May we use a cookie from OpenAI to see which of our ChatGPT ads bring people here?</p><div><button type="button">No</button><button type="button">Yes</button></div>';
    const [no, yes] = b.querySelectorAll('button'); no.onclick = () => set(false); yes.onclick = () => set(true); document.body.append(b);
  };
  addEventListener('DOMContentLoaded', () => { if (ask && said === null) show(); const c = document.getElementById('adset'); if (c) { c.hidden = false; c.onclick = show; } });
})();
