// Maintenance screen for public pages.
// Switch: admin.html → サービス提供状況 → "Vocalink-team Official Site" = メンテナンス.
// Reads the public service_statuses row (anon SELECT, same as status.html).
// Fails open: if the status cannot be read, the page stays usable.
//
// Preview: opening any public page with ?preview=<key> lets that browser see
// the real site during maintenance for 7 days (?preview=off ends it). Only the
// SHA-256 of the key is stored here. This skips a client-side screen; it is
// not access control, the pages themselves stay public.
(function(){
  'use strict';
  var KEY='vl-maintenance',PREVIEW='vl-preview',PREVIEW_DAYS=7;
  var PREVIEW_HASH='ef9644a367a52588a9e1f87f3714a7b02b2da51ddcdf30ec5a568d18efe4d3c4';
  var overlay=null,badge=null;

  function previewActive(){try{var p=JSON.parse(localStorage.getItem(PREVIEW)||'null');return !!p&&p.h===PREVIEW_HASH&&p.exp>Date.now()}catch(e){return false}}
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
    if(key==='off'){try{localStorage.removeItem(PREVIEW)}catch(e){}return Promise.resolve()}
    return sha256(key).then(function(h){
      if(h===PREVIEW_HASH){try{localStorage.setItem(PREVIEW,JSON.stringify({h:h,exp:Date.now()+PREVIEW_DAYS*864e5}))}catch(e){}}
    }).catch(function(){});
  }
  function showBadge(){
    if(badge||!document.body)return;
    badge=el('div','mnt-preview');badge.setAttribute('role','status');
    badge.append(el('b',null,'プレビュー表示中'),el('span',null,'一般の方にはメンテナンス画面が表示されています'));
    var end=el('a',null,'終了');end.href='?preview=off';badge.append(end);
    document.body.append(badge);
  }

  function store(value){try{value?sessionStorage.setItem(KEY,JSON.stringify(value)):sessionStorage.removeItem(KEY)}catch(e){}}
  function cached(){try{return JSON.parse(sessionStorage.getItem(KEY)||'null')}catch(e){return null}}

  function el(tag,cls,text){var n=document.createElement(tag);if(cls)n.className=cls;if(text!=null)n.textContent=text;return n}

  function show(message){
    if(!document.body)return;
    if(!overlay){
      overlay=el('div','mnt');overlay.setAttribute('role','alertdialog');overlay.setAttribute('aria-modal','true');overlay.setAttribute('aria-labelledby','mntTitle');
      var card=el('div','mnt-card');
      card.append(el('span','mnt-kicker','MAINTENANCE'));
      var h=el('h1','mnt-title');h.id='mntTitle';h.append(el('span',null,'ただいま'),el('span',null,'メンテナンス中です'));card.append(h);
      card.append(el('p','mnt-lead','ご不便をおかけして申し訳ありません。作業が完了するまで、しばらくお待ちください。'));
      card.append(el('p','mnt-msg'));
      var actions=el('div','mnt-actions');
      var status=el('a','btn primary','提供状況を確認する');status.href='/status.html';
      var mail=el('a','btn','お問い合わせ（メール）');mail.href='mailto:contact@vocalink-team.com';
      actions.append(status,mail);card.append(actions);
      overlay.append(card);
      document.body.append(overlay);
    }
    var msg=overlay.querySelector('.mnt-msg');msg.textContent=message||'';msg.hidden=!message;
    for(var i=0;i<document.body.children.length;i++){var c=document.body.children[i];if(c!==overlay)c.inert=true}
    document.documentElement.classList.add('mnt-on');
    if(document.title.indexOf('【メンテナンス中】')!==0)document.title='【メンテナンス中】'+document.title;
  }
  function hide(){
    if(overlay){overlay.remove();overlay=null}
    for(var i=0;i<document.body.children.length;i++)document.body.children[i].inert=false;
    document.documentElement.classList.remove('mnt-on');
    document.title=document.title.replace(/^【メンテナンス中】/,'');
  }

  function check(){
    var preview=previewActive();
    var prev=cached();
    if(prev&&prev.on){if(preview)showBadge();else show(prev.message)}
    if(!window.supabase||typeof window.supabase.createClient!=='function')return;
    var sb=window.supabase.createClient('https://qvxoxrzvxyyribqjnpkb.supabase.co','sb_publishable_1zOA0YpTtJkNYsmm4zXxsA_wSJpdHKe',{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
    var timer=new Promise(function(_,reject){setTimeout(function(){reject(new Error('timeout'))},5000)});
    Promise.race([sb.from('service_statuses').select('status,message').eq('service_key','official-site').maybeSingle(),timer])
      .then(function(r){
        if(r.error||!r.data)return; // unknown: keep the page as it is
        if(r.data.status==='maintenance'){store({on:true,message:r.data.message||''});if(preview)showBadge();else show(r.data.message||'')}
        else{store(null);if(prev&&prev.on)hide();if(badge){badge.remove();badge=null}}
      })
      .catch(function(){});
  }
  function start(){handlePreviewParam().then(check,check)}
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start);else start();
})();
