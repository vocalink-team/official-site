// VOCALINK-TEAM news publisher (admin only).
// Data rules are enforced by Supabase RLS; this page adds safe HTML,
// optimistic locking, JST scheduling and a busy lock against double writes.
import {createClient} from './news-client.js?v=2.25.12';
const sb=createClient('https://qvxoxrzvxyyribqjnpkb.supabase.co','sb_publishable_1zOA0YpTtJkNYsmm4zXxsA_wSJpdHKe');
const $=id=>document.getElementById(id);

let currentUser=null,currentId=null,currentUpdatedAt=null,currentArticle=null;
let articles=[],categories=[],busy=false,dirty=false,filter='all';

/* ---------- safe HTML ---------- */
const allowed=new Set(['P','DIV','BR','STRONG','B','EM','I','U','UL','OL','LI','H2','H3','BLOCKQUOTE','A']);
const dropped=new Set(['SCRIPT','STYLE','IFRAME','OBJECT','EMBED','SVG','MATH','FORM','IMG','TEMPLATE','LINK','META']);
function safeHtml(input){
 const parsed=new DOMParser().parseFromString('<div>'+String(input||'')+'</div>','text/html');
 const root=document.createElement('div');
 (function walk(src,dst){
  for(const node of src.childNodes){
   if(node.nodeType===Node.TEXT_NODE){dst.appendChild(document.createTextNode(node.textContent));continue}
   if(node.nodeType!==Node.ELEMENT_NODE||dropped.has(node.tagName))continue;
   const el=allowed.has(node.tagName)?document.createElement(node.tagName.toLowerCase()):document.createDocumentFragment();
   if(node.tagName==='A'){
    try{const u=new URL(node.getAttribute('href')||'',location.href);if(u.protocol==='https:'||u.protocol==='http:'){el.setAttribute('href',u.href);el.setAttribute('rel','noopener noreferrer');el.setAttribute('target','_blank')}}catch{}
   }
   walk(node,el);dst.appendChild(el);
  }
 })(parsed.body.firstElementChild,root);
 return root.innerHTML;
}
const plainText=html=>html.replace(/<[^>]*>/g,'').replace(/&nbsp;/g,' ').trim();

/* ---------- time (JST) ---------- */
const jstFmt=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Tokyo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function dateLocal(value){if(!value)return '';const d=new Date(value);return Number.isNaN(d.getTime())?'':jstFmt.format(d).replace(' ','T')}
function localToIso(value){if(!value)return null;const d=new Date(value+':00+09:00');if(Number.isNaN(d.getTime()))throw Error('公開日時が正しくありません');return d.toISOString()}
const showDate=v=>v?dateLocal(v).replace('T',' ').replace(/-/g,'.'):'';

/* ---------- state helpers ---------- */
function articleState(a){
 if(a.status==='draft')return 'draft';
 if(a.status==='published'&&a.published_at&&new Date(a.published_at)>new Date())return 'scheduled';
 if(a.status==='published')return 'live';
 return a.status||'draft';
}
const stateLabel={draft:'下書き',scheduled:'予約',live:'公開中',archived:'アーカイブ'};
function setChip(state){$('stateChip').className='chip '+state;$('stateChip').textContent=state==='new'?'未保存':stateLabel[state]||state}
function nextUpdatedAt(){const prev=currentUpdatedAt?Date.parse(currentUpdatedAt):0;return new Date(Math.max(Date.now(),prev+1)).toISOString()}
function assertEditableVersion(){if(currentId&&(!currentUpdatedAt||!Number.isFinite(Date.parse(currentUpdatedAt))))throw Error('更新情報を取得できません。一覧を更新して記事を開き直してください')}
function assertWriteResult(r){if(r.error)throw r.error;if(!r.data)throw Error('記事が更新・削除されたか、編集権限が変更されました。入力内容を控え、一覧を更新して記事を開き直してください')}
function message(text,kind=''){$('saveMessage').textContent=text;$('saveMessage').className='save-msg '+kind}
function setDirty(v){dirty=v;$('dirtyMark').hidden=!v}
function setBusy(value){
 busy=value;
 $('workspace').setAttribute('aria-busy',String(value));
 $('workspace').querySelectorAll('button,input,select,textarea').forEach(el=>el.disabled=value);
 $('editor').contentEditable=String(!value);
 $('archiveBtn').disabled=value||!currentId;
}
function slugSuggestion(){const d=jstFmt.format(new Date()).slice(0,10).replace(/-/g,'');return 'news-'+d+'-'+Math.random().toString(36).slice(2,6)}

/* ---------- form ---------- */
function updateCounters(){
 $('titleCount').textContent=$('title').value.length;
 $('excerptCount').textContent=$('excerpt').value.length;
 $('slugPreview').textContent=$('slug').value||'—';
}
function updatePublishUi(){
 const scheduled=document.querySelector('input[name=when]:checked').value==='schedule';
 $('scheduleBox').hidden=!scheduled;
 const future=scheduled&&$('publishAt').value&&new Date($('publishAt').value+':00+09:00')>new Date();
 $('publishBtn').textContent=future?'予約する':(currentArticle&&articleState(currentArticle)==='live'?'更新して公開':'公開する');
}
function setWhen(mode){document.querySelector(`input[name=when][value=${mode}]`).checked=true;updatePublishUi()}
function clearForm(){
 $('articleForm').reset();$('editor').replaceChildren();
 currentId=null;currentUpdatedAt=null;currentArticle=null;
 $('formHeading').textContent='新規記事';setChip('new');
 $('slug').value=slugSuggestion();
 $('archiveBtn').disabled=true;message('');
 $('historyPanel').hidden=true;$('mediaList').replaceChildren();$('imageStatus').textContent='';
 setWhen('now');updateCounters();setDirty(false);renderList();
}
function populate(a){
 if(busy)return;
 if(dirty&&a.id!==currentId&&!confirm('保存していない変更があります。破棄して開きますか？'))return;
 currentId=a.id;currentUpdatedAt=a.updated_at;currentArticle=a;
 $('formHeading').textContent='記事を編集';setChip(articleState(a));
 $('title').value=a.title;$('slug').value=a.slug;$('excerpt').value=a.excerpt||'';
 $('category').value=a.category_id||'';$('pinned').checked=!!a.is_pinned;
 $('publishAt').value=dateLocal(a.scheduled_at||a.published_at);
 setWhen(articleState(a)==='scheduled'?'schedule':'now');
 $('editor').innerHTML=safeHtml(a.body_json?.html||'');
 $('archiveBtn').disabled=false;message('');updateCounters();setDirty(false);renderList();
 void Promise.all([loadHistory(),loadMedia()]);
 if(matchMedia('(max-width:1080px)').matches)$('articleForm').scrollIntoView({behavior:'smooth'});
}

/* ---------- list ---------- */
function renderList(){
 const box=$('articles'),q=$('articleSearch').value.trim().toLowerCase();
 const counts={all:articles.length,live:0,scheduled:0,draft:0};
 for(const a of articles){const s=articleState(a);if(s in counts)counts[s]++}
 document.querySelectorAll('[data-count]').forEach(el=>el.textContent=counts[el.dataset.count]??'');
 const rows=articles.filter(a=>(filter==='all'||articleState(a)===filter)&&(!q||a.title.toLowerCase().includes(q)));
 box.replaceChildren();
 if(!rows.length){const p=document.createElement('p');p.className='empty';p.textContent=articles.length?'該当する記事はありません':'記事はありません';box.append(p);return}
 for(const a of rows){
  const s=articleState(a);
  const btn=document.createElement('button');btn.type='button';btn.className='article-row'+(a.id===currentId?' current':'');btn.disabled=busy;
  btn.setAttribute('aria-label','編集: '+a.title);
  const top=document.createElement('span');top.className='row-top';
  const chip=document.createElement('span');chip.className='chip '+s;chip.textContent=stateLabel[s]||s;top.append(chip);
  if(a.is_pinned){const pin=document.createElement('span');pin.className='chip pin';pin.textContent='重要';top.append(pin)}
  const title=document.createElement('strong');title.textContent=a.title;
  const meta=document.createElement('small');meta.textContent=s==='draft'?'未公開':(s==='scheduled'?'公開予定 ':'')+showDate(a.published_at);
  btn.append(top,title,meta);btn.addEventListener('click',()=>populate(a));box.append(btn);
 }
}
async function refresh(){
 const {data,error}=await sb.from('news_articles').select('id,title,slug,status,published_at,scheduled_at,is_pinned,category_id,excerpt,body_json,deleted_at,updated_at').is('deleted_at',null).order('created_at',{ascending:false}).limit(100);
 if(error){$('articles').textContent='一覧の取得に失敗しました: '+error.message;return}
 articles=data||[];renderList();
}
async function loadCategories(){
 const {data,error}=await sb.from('news_categories').select('id,name,slug,sort_order').order('sort_order');
 if(error){message('カテゴリの取得に失敗しました: '+error.message,'error');return}
 categories=data||[];const keep=$('category').value;
 $('category').replaceChildren(new Option('指定なし',''));
 for(const c of categories)$('category').append(new Option(c.name,c.id));
 $('category').value=keep;
}

/* ---------- categories ---------- */
const catSlugOk=v=>/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v);
function catSlugFrom(name){
 const ascii=name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,60);
 return ascii||'category-'+Math.random().toString(36).slice(2,6);
}
let catSlugTouched=false;
function openCatBox(open){
 $('catBox').hidden=!open;$('catToggle').setAttribute('aria-expanded',String(open));
 if(open){$('catName').value='';$('catSlug').value='';$('catMsg').textContent='';$('catMsg').className='msg';catSlugTouched=false;$('catName').focus()}
}
$('catToggle').addEventListener('click',()=>openCatBox($('catBox').hidden));
$('catCancel').addEventListener('click',()=>openCatBox(false));
$('catName').addEventListener('input',()=>{if(!catSlugTouched)$('catSlug').value=$('catName').value.trim()?catSlugFrom($('catName').value.trim()):''});
$('catSlug').addEventListener('input',()=>{catSlugTouched=true});
for(const id of ['catName','catSlug'])$(id).addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$('catAdd').click()}});
$('catAdd').addEventListener('click',async()=>{
 if(busy||!currentUser)return;
 const name=$('catName').value.trim(),slug=$('catSlug').value.trim();
 const say=(t,kind='')=>{$('catMsg').textContent=t;$('catMsg').className='msg '+kind};
 if(!name){say('カテゴリ名を入力してください','error');$('catName').focus();return}
 if(!catSlugOk(slug)){say('URL用の名前は英小文字・数字・ハイフンで入力してください','error');$('catSlug').focus();return}
 if(categories.some(c=>c.name.trim().toLowerCase()===name.toLowerCase())){say('同じ名前のカテゴリがすでにあります','error');return}
 if(categories.some(c=>c.slug===slug)){say('このURL用の名前はすでに使われています','error');return}
 const sort_order=categories.reduce((m,c)=>Math.max(m,Number(c.sort_order)||0),0)+1;
 setBusy(true);say('追加しています…');
 try{
  const {data,error}=await sb.from('news_categories').insert({name,slug,sort_order,is_active:true}).select('id,name,slug,sort_order').single();
  if(error)throw error;if(!data)throw Error('追加結果を確認できませんでした');
  await loadCategories();
  $('category').value=data.id;setDirty(true);
  openCatBox(false);message('カテゴリ「'+data.name+'」を追加しました','success');
 }catch(err){say(err.code==='23505'?'このURL用の名前はすでに使われています':'追加に失敗しました: '+(err.message||'不明なエラー'),'error')}
 finally{setBusy(false)}
});

/* ---------- auth ---------- */
async function checkAuth(){
 const {data:{user},error}=await sb.auth.getUser();
 const role=!error&&user?await sb.rpc('current_official_role'):{data:null,error:true};
 currentUser=!error&&!role.error&&['admin','super_admin'].includes(role.data)?user:null;
 $('workspace').hidden=!currentUser;$('login').hidden=!!currentUser;$('logout').hidden=!currentUser;
 $('identity').textContent=currentUser?(currentUser.email||'管理者'):'';
 $('status').textContent='';$('status').hidden=true;
 if(currentUser){clearForm();await Promise.all([refresh(),loadCategories()])}
}
$('loginForm').addEventListener('submit',async e=>{
 e.preventDefault();
 const {error}=await sb.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value});
 if(error){$('status').hidden=false;$('status').textContent='ログインに失敗しました';return}
 await checkAuth();
});
$('logout').addEventListener('click',async()=>{if(dirty&&!confirm('保存していない変更があります。ログアウトしますか？'))return;setDirty(false);await sb.auth.signOut();location.reload()});
sb.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){currentUser=null;$('workspace').hidden=true;$('login').hidden=false;$('logout').hidden=true}});

/* ---------- editor ---------- */
document.querySelectorAll('[data-command]').forEach(b=>b.addEventListener('click',()=>{$('editor').focus();document.execCommand(b.dataset.command,false,null);setDirty(true)}));
document.querySelectorAll('[data-block]').forEach(b=>b.addEventListener('click',()=>{$('editor').focus();document.execCommand('formatBlock',false,b.dataset.block);setDirty(true)}));
$('linkBtn').addEventListener('click',()=>{
 const url=prompt('リンク先URL（https:// から入力）');if(!url)return;
 try{const u=new URL(url);if(!['http:','https:'].includes(u.protocol))throw Error();$('editor').focus();document.execCommand('createLink',false,u.href);setDirty(true)}
 catch{message('http / https のURLのみ指定できます','error')}
});
$('editor').addEventListener('paste',e=>{e.preventDefault();document.execCommand('insertText',false,e.clipboardData?.getData('text/plain')||'')});
$('editor').addEventListener('input',()=>setDirty(true));
for(const id of ['title','excerpt','slug','category','pinned','publishAt'])$(id).addEventListener('input',()=>{setDirty(true);updateCounters();updatePublishUi()});
document.querySelectorAll('input[name=when]').forEach(r=>r.addEventListener('change',()=>{
 if(r.value==='schedule'&&!$('publishAt').value){const d=new Date(Date.now()+3600e3);d.setMinutes(0,0,0);$('publishAt').value=dateLocal(d.toISOString())}
 setDirty(true);updatePublishUi();
}));
$('articleSearch').addEventListener('input',renderList);
document.querySelectorAll('[data-filter]').forEach(b=>b.addEventListener('click',()=>{filter=b.dataset.filter;document.querySelectorAll('[data-filter]').forEach(x=>x.classList.toggle('active',x===b));renderList()}));
$('newArticle').addEventListener('click',()=>{if(busy)return;if(dirty&&!confirm('保存していない変更があります。破棄して新規作成しますか？'))return;clearForm();$('title').focus()});
$('reload').addEventListener('click',refresh);
addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}});
addEventListener('keydown',e=>{
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'&&currentUser&&!$('workspace').hidden){e.preventDefault();$('draftBtn').click()}
 if(e.key==='Escape'&&!$('previewPanel').hidden)closePreview();
});

/* ---------- preview ---------- */
function closePreview(){$('previewPanel').hidden=true}
$('closePreview').addEventListener('click',closePreview);
$('previewPanel').addEventListener('click',e=>{if(e.target===$('previewPanel'))closePreview()});
$('previewBtn').addEventListener('click',()=>{
 $('previewTitle').textContent=$('title').value||'無題';
 $('previewExcerpt').textContent=$('excerpt').value;
 $('previewBody').innerHTML=safeHtml($('editor').innerHTML);
 const when=document.querySelector('input[name=when]:checked').value==='schedule'&&$('publishAt').value?$('publishAt').value+':00+09:00':new Date().toISOString();
 $('previewDate').textContent=showDate(when);
 $('previewTag').textContent=$('pinned').checked?'重要':(categories.find(c=>c.id===$('category').value)?.name||'お知らせ');
 $('previewTag').className='news-tag'+($('pinned').checked?' important':'');
 $('previewPanel').hidden=false;$('closePreview').focus();
});

/* ---------- save ---------- */
$('articleForm').addEventListener('submit',async e=>{
 e.preventDefault();if(!currentUser||busy)return;
 const mode=e.submitter?.dataset.mode||'draft';
 const title=$('title').value.trim(),slug=$('slug').value.trim();
 if(!title){message('タイトルを入力してください','error');$('title').focus();return}
 if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)){message('URL識別子は英小文字・数字・ハイフンで入力してください','error');$('slug').focus();return}
 const clean=safeHtml($('editor').innerHTML);
 if(!plainText(clean)){message('本文を入力してください','error');$('editor').focus();return}
 const scheduleMode=document.querySelector('input[name=when]:checked').value==='schedule';
 let when=null;
 try{when=scheduleMode?localToIso($('publishAt').value):null}catch(err){message(err.message,'error');return}
 if(mode==='publish'&&scheduleMode&&!when){message('公開日時を指定してください','error');$('publishAt').focus();return}
 if(mode==='publish'&&!when)when=currentArticle&&articleState(currentArticle)==='live'&&currentArticle.published_at?currentArticle.published_at:new Date().toISOString();
 try{assertEditableVersion()}catch(err){message(err.message,'error');return}
 const scheduled=mode==='publish'&&new Date(when)>new Date();
 const payload={title,slug,excerpt:$('excerpt').value.trim(),body_json:{format:'safe-html-v1',html:clean},category_id:$('category').value||null,is_pinned:$('pinned').checked,status:mode==='draft'?'draft':'published',published_at:mode==='draft'?null:when,scheduled_at:scheduled?when:null,updated_by:currentUser.id,updated_at:nextUpdatedAt()};
 setBusy(true);message('保存しています…');
 try{
  const result=currentId
   ?await sb.from('news_articles').update(payload).eq('id',currentId).eq('updated_at',currentUpdatedAt).is('deleted_at',null).select('id,updated_at,published_at').maybeSingle()
   :await sb.from('news_articles').insert({...payload,created_by:currentUser.id}).select('id,updated_at,published_at').single();
  assertWriteResult(result);
  currentId=result.data.id;currentUpdatedAt=result.data.updated_at;
  // The database may adjust published_at (server clock for immediate publishes).
  currentArticle={...payload,id:currentId,updated_at:currentUpdatedAt,published_at:result.data.published_at??payload.published_at};
  $('formHeading').textContent='記事を編集';setChip(articleState(currentArticle));setDirty(false);
  message(mode==='draft'?'下書きを保存しました':scheduled?'予約投稿を保存しました':'記事を公開しました','success');
  await Promise.all([refresh(),loadHistory(),loadMedia()]);
 }catch(err){message('保存に失敗しました: '+(err.message||'不明なエラー'),'error')}
 finally{setBusy(false);updatePublishUi()}
});

/* ---------- history & media ---------- */
async function loadHistory(){
 if(!currentId)return;
 const [revisions,logs]=await Promise.all([
  sb.from('news_article_revisions').select('revision_no,edited_by,created_at').eq('article_id',currentId).order('revision_no',{ascending:false}).limit(30),
  sb.from('news_audit_logs').select('action,actor_id,created_at').eq('article_id',currentId).order('created_at',{ascending:false}).limit(30)
 ]);
 $('historyPanel').hidden=false;
 const stamp=v=>new Date(v).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'});
 for(const [target,result,render] of [['revisionList',revisions,r=>'改訂 '+r.revision_no+' — '+stamp(r.created_at)],['auditList',logs,r=>r.action+' — '+stamp(r.created_at)]]){
  $(target).replaceChildren();
  if(result.error){$(target).textContent='取得エラー: '+result.error.message;continue}
  for(const row of result.data||[]){const div=document.createElement('div');div.className='mini-item';div.textContent=render(row);$(target).append(div)}
  if(!result.data?.length)$(target).textContent='履歴はありません';
 }
}
async function loadMedia(){
 if(!currentId)return;
 const {data,error}=await sb.from('news_media').select('id,storage_path,mime_type,size_bytes').eq('article_id',currentId).order('created_at',{ascending:false});
 $('mediaList').replaceChildren();
 if(error){$('imageStatus').textContent='画像一覧の取得に失敗しました: '+error.message;return}
 for(const m of data||[]){
  const div=document.createElement('div');div.className='mini-item';
  const name=document.createElement('span');name.textContent=m.storage_path.split('/').pop()+' · '+Math.ceil(m.size_bytes/1024)+' KB';
  const btn=document.createElement('button');btn.type='button';btn.className='btn small';btn.textContent='確認';
  btn.addEventListener('click',async()=>{
   const {data:link,error:err}=await sb.storage.from('news-images').createSignedUrl(m.storage_path,60);
   if(err){$('imageStatus').textContent='画像を表示できません: '+err.message;return}
   div.querySelector('a')?.remove();const a=document.createElement('a');a.href=link.signedUrl;a.target='_blank';a.rel='noopener noreferrer';a.textContent='開く（60秒有効）';div.append(a);
  });
  div.append(name,btn);$('mediaList').append(div);
 }
 if(!data?.length)$('mediaList').textContent='添付画像はありません';
}
$('uploadImage').addEventListener('click',async()=>{
 if(busy||!currentUser)return;
 if(!currentId){$('imageStatus').textContent='先に記事を下書き保存してください';return}
 const file=$('imageUpload').files?.[0];
 if(!file){$('imageStatus').textContent='画像を選択してください';return}
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size<1||file.size>5242880){$('imageStatus').textContent='JPEG・PNG・WebP、5MB以下の画像のみアップロードできます';return}
 const articleId=currentId,path=articleId+'/'+crypto.randomUUID()+'.'+{'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[file.type];
 setBusy(true);$('imageStatus').textContent='アップロードしています…';
 try{
  const {error:upErr}=await sb.storage.from('news-images').upload(path,file,{contentType:file.type,upsert:false});if(upErr)throw upErr;
  const {error:dbErr}=await sb.from('news_media').insert({article_id:articleId,storage_path:path,mime_type:file.type,size_bytes:file.size});
  if(dbErr){await sb.storage.from('news-images').remove([path]);throw dbErr}
  $('imageStatus').textContent='画像を添付しました';$('imageUpload').value='';await loadMedia();
 }catch(err){$('imageStatus').textContent='アップロードに失敗しました: '+(err.message||'不明なエラー')}
 finally{setBusy(false)}
});

/* ---------- archive ---------- */
$('archiveBtn').addEventListener('click',async()=>{
 if(busy||!currentUser||!currentId||!confirm('この記事をアーカイブしますか？公開ページから非表示になります。'))return;
 setBusy(true);
 try{
  assertEditableVersion();
  const r=await sb.from('news_articles').update({status:'archived',deleted_at:new Date().toISOString(),updated_by:currentUser.id,updated_at:nextUpdatedAt()}).eq('id',currentId).eq('updated_at',currentUpdatedAt).is('deleted_at',null).select('id,updated_at').maybeSingle();
  assertWriteResult(r);
  setDirty(false);clearForm();await refresh();message('記事をアーカイブしました','success');
 }catch(err){message('アーカイブに失敗しました: '+(err.message||'不明なエラー'),'error')}
 finally{setBusy(false)}
});

await checkAuth();
