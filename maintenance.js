// Maintenance screen for public pages.
// Switch: admin.html → サービス提供状況 → "Vocalink-team Official Site" = メンテナンス.
// Reads the public service_statuses row (anon SELECT, same as status.html).
// Fails open: if the status cannot be read, the page stays usable.
//
// Scheduled maintenance: maintenance_starts_at / maintenance_ends_at on the same
// row. Inside the window the screen is shown (with the planned end time) and it
// lifts itself at the end; up to 7 days before, a notice bar is shown.
//
// Preview: admins issue and revoke preview URLs in admin.html (サービス提供状況).
// Opening a public page with ?preview=<key> lets that browser see the real site
// during maintenance; ?preview=off ends it. The browser keeps only the SHA-256
// of the key and re-checks it with check_maintenance_preview() on each page
// load during maintenance, so expiry and revocation apply at once. This skips a
// client-side screen; it is not access control, the pages stay public.
(function(){
  'use strict';
  var KEY='vl-maintenance',PREVIEW='vl-preview';
  var NOTICE='vl-mnt-notice-closed',NOTICE_DAYS=7;
  var overlay=null,badge=null,notice=null,sb=null,timer=null;

  function previewHash(){try{var p=JSON.parse(localStorage.getItem(PREVIEW)||'null');return p&&/^[0-9a-f]{64}$/.test(p.h)?p.h:null}catch(e){return null}}
  function setPreview(h){try{h?localStorage.setItem(PREVIEW,JSON.stringify({h:h})):localStorage.removeItem(PREVIEW)}catch(e){}}
  function withTimeout(p,ms){return Promise.race([p,new Promise(function(_,reject){setTimeout(function(){reject(new Error('timeout'))},ms)})])}
  // true / false from the database; null when it cannot be asked.
  function verify(h){
    if(!sb||!h)return Promise.resolve(null);
    return withTimeout(sb.rpc('check_maintenance_preview',{p_hash:h}),5000)
      .then(function(r){return r.error?null:r.data===true})
      .catch(function(){return null});
  }
  function sha256(text){
    if(!window.crypto||!crypto.subtle||!window.TextEncoder)return Promise.resolve('');
    return crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)).then(function(buf){
      return Array.prototype.map.call(new Uint8Array(buf),function(b){return ('0'+b.toString(16)).slice(-2)}).join('');
    });
  }
  function dropParam(){try{var u=new URL(location.href);u.searchParams.delete('preview');history.replaceState(history.state,'',u.pathname+u.search+u.hash)}catch(e){}}
  // Resolves once ?preview= (if any) has been handled.
  function handlePreviewParam(){
    var key=null;try{key=new URLSearchParams(location.search).get('preview')}catch(e){}
    if(key===null)return Promise.resolve();
    dropParam();
    if(key==='off'){setPreview(null);return Promise.resolve()}
    return sha256(key).then(function(h){return verify(h).then(function(ok){if(ok)setPreview(h)})}).catch(function(){});
  }
  function showBadge(){
    if(badge||!document.body)return;
    badge=el('div','mnt-preview');badge.setAttribute('role','status');
    badge.append(el('b',null,'プレビュー表示中'),el('span',null,'一般の方にはメンテナンス画面が表示されています'));
    var end=el('a',null,'終了');end.href='?preview=off';badge.append(end);
    document.body.append(badge);
  }
  function hideBadge(){if(badge){badge.remove();badge=null}}
  function showNotice(start,end){
    var id=String(start)+'-'+String(end);
    try{if(sessionStorage.getItem(NOTICE)===id)return}catch(e){}
    if(!document.body)return;
    if(!notice){
      notice=el('div','mnt-notice');notice.setAttribute('role','status');
      notice.append(el('b',null,'メンテナンスのお知らせ'),el('span'));
      var close=el('button',null,'×');close.type='button';close.setAttribute('aria-label','閉じる');
      close.addEventListener('click',function(){try{sessionStorage.setItem(NOTICE,notice.dataset.id)}catch(e){}hideNotice()});
      notice.append(close);document.body.append(notice);
    }
    notice.dataset.id=id;
    notice.querySelector('span').textContent=windowText(start,end)+'にメンテナンスを予定しています。この間はサイトをご利用いただけません。';
  }
  function hideNotice(){if(notice){notice.remove();notice=null}}
  // Re-check when the window starts or ends while the page stays open (within a day).
  function schedule(at){
    if(timer){clearTimeout(timer);timer=null}
    var wait=at!==null?at-Date.now()+1000:-1;
    if(wait>0&&wait<864e5)timer=setTimeout(check,wait);
  }

  function store(value){try{value?sessionStorage.setItem(KEY,JSON.stringify(value)):sessionStorage.removeItem(KEY)}catch(e){}}
  function cached(){try{return JSON.parse(sessionStorage.getItem(KEY)||'null')}catch(e){return null}}

  function ts(v){var t=v?Date.parse(v):NaN;return Number.isFinite(t)?t:null}
  function fmt(t,withDate){
    try{return new Intl.DateTimeFormat('ja-JP',withDate?{timeZone:'Asia/Tokyo',month:'numeric',day:'numeric',weekday:'short',hour:'2-digit',minute:'2-digit'}:{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit'}).format(new Date(t))}catch(e){return new Date(t).toLocaleString()}
  }
  function sameDay(a,b){return fmt(a,true).split(' ')[0]===fmt(b,true).split(' ')[0]}
  function windowText(s,e){return fmt(s,true)+(e?'〜'+(sameDay(s,e)?fmt(e,false):fmt(e,true)):'〜')+'（日本時間）'}
  // Planned window of a status row; manual status=maintenance always wins.
  function evaluate(row,now){
    var s=ts(row.maintenance_starts_at),e=ts(row.maintenance_ends_at);
    var inWindow=s!==null&&s<=now&&(e===null||now<e);
    return {on:row.status==='maintenance'||inWindow,until:inWindow?e:null,start:s,end:e,upcoming:s!==null&&now<s&&s-now<=NOTICE_DAYS*864e5};
  }
  function el(tag,cls,text){var n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n}

  function show(message,until){
    if(!document.body)return;
    if(!overlay){
      overlay=el('div','mnt');overlay.setAttribute('role','alertdialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-labelledby','mntTitle');
      var card=el('div','mnt-card');
      card.append(el('span','mnt-kicker','MAINTENANCE'));
      var h=el('h1','mnt-title');h.id='mntTitle';h.append(el('span',null,'ただいま'),el('span',null,'メンテナンス中です'));card.append(h);
      card.append(el('p','mnt-lead','ご不便をおかけして申し訳ありません。作業が完了するまで、しばらくお待ちください。'));
      card.append(el('p','mnt-until'));
      card.append(el('p','mnt-msg'));
      var actions=el('div','mnt-actions');
      var status=el('a','btn primary','提供状況を確認する');status.href='/status.html';
      var mail=el('a','btn','お問い合わせ（メール）');mail.href='mailto:contact@vocalink-team.com';
      actions.append(status,mail);card.append(actions);
      overlay.append(card);
      document.body.append(overlay);
    }
    var msg=overlay.querySelector('.mnt-msg');msg.textContent=message||'';msg.hidden=!message;
    var u=overlay.querySelector('.mnt-until');u.textContent=until?'終了予定：'+fmt(until,true)+' 頃（日本時間）':'';u.hidden=!until;
    for(var i=0;i<document.body.children.length;i++){var c=document.body.children[i];if(c!==overlay)c.inert=true}
    document.documentElement.classList.add('mnt-on');
    if(document.title.indexOf('【メンテナンス中】')!==0)document.title='【メンテナンス中】'+document.title;
  }
  function hide(){
    if(!overlay&&!document.documentElement.classList.contains('mnt-on'))return;
    if(overlay){overlay.remove();overlay=null}
    for(var i=0;i<document.body.children.length;i++)document.body.children[i].inert=false;
    document.documentElement.classList.remove('mnt-on');
    document.title=document.title.replace(/^【メンテナンス中】/,'');
  }

  // During maintenance: a browser holding a still-valid key sees the site.
  function maintenance(message,until){
    var h=previewHash();
    if(!h){hideBadge();show(message,until);return}
    verify(h).then(function(ok){
      if(ok===true){hide();showBadge()}
      else{if(ok===false)setPreview(null);hideBadge();show(message,until)}
    });
  }

  function check(){
    var prev=cached();
    if(prev&&prev.on&&!(prev.until&&prev.until<=Date.now())){if(previewHash())showBadge();else show(prev.message,prev.until)}
    if(!sb)return;
    // select('*') keeps working whether or not the schedule columns exist yet.
    withTimeout(sb.from('service_statuses').select('*').eq('service_key','official-site').maybeSingle(),5000)
      .then(function(r){
        if(r.error||!r.data)return; // unknown: keep the page as it is
        var st=evaluate(r.data,Date.now()),message=r.data.message||'';
        if(st.on){
          hideNotice();store({on:true,message:message,until:st.until});maintenance(message,st.until);schedule(st.until);
        }else{
          store(null);hide();hideBadge();
          if(st.upcoming)showNotice(st.start,st.end);else hideNotice();
          schedule(st.start!==null&&st.start>Date.now()?st.start:null);
        }
      })
      .catch(function(){});
  }
  function start(){
    if(window.supabase&&typeof window.supabase.createClient==='function'){
      sb=window.supabase.createClient('https://qvxoxrzvxyyribqjnpkb.supabase.co','sb_publishable_1zOA0YpTtJkNYsmm4zXxsA_wSJpdHKe',{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    }
    handlePreviewParam().then(check,check);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();
