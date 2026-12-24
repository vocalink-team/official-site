// Member management. Every value is placed with textContent; the database decides what is allowed.
(async function () {
  'use strict';
  const byId = id => document.getElementById(id);
  if (!window.supabase) {
    byId('loginMsg').textContent = '画面を読み込めませんでした。ページを再読み込みしてください。';
    return;
  }
  const sb = window.supabase.createClient('https://qvxoxrzvxyyribqjnpkb.supabase.co', 'sb_publishable_1zOA0YpTtJkNYsmm4zXxsA_wSJpdHKe');
  const roleNames = {super_admin: '最高管理者', admin: '管理者', developer: '開発', viewer: '閲覧のみ', organizer: '運営'};
  const statusNames = {invited: '招待中', active: '有効', inactive: '無効', suspended: '停止'};
  const portalUrl = 'https://cmlafkiwveixvrctnnlx.supabase.co/functions/v1/vocalink-members';
  let members = [], roles = [], me = null, myRole = null, current = null;
  let portalMembers = null; // address -> {status, is_owner}; null while unknown

  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function button(text, onclick, className = 'btn') {
    const node = el('button', text, className);
    node.type = 'button';
    node.onclick = onclick;
    return node;
  }
  function row(...cells) {
    const tr = el('tr');
    tr.append(...cells.map(cell => {
      const td = el('td');
      td.append(cell ?? '—');
      return td;
    }));
    return tr;
  }
  function emptyRow(columns, text) {
    const td = el('td', text, 'empty');
    td.colSpan = columns;
    const tr = el('tr');
    tr.append(td);
    return tr;
  }
  const roleName = key => roleNames[key] || roles.find(r => r.role_key === key)?.name || key;
  const isSelf = member => member.user_id === me.id;
  const isSuper = () => myRole === 'super_admin';
  const locked = member => member.role_key === 'super_admin' && !isSuper();
  function failure(error) {
    console.error('member management error:', error);
    if (error.code === '23505') return 'このメールアドレスのメンバーはすでに登録されています。';
    if (error.code === '42501') return 'この操作を行う権限がありません。';
    return {
      self: '自分のアカウントは削除できません。',
      mismatch: '入力したメールアドレスが、このアカウントと一致しません。',
      signatures: '電子署名の書類があるため、このアカウントは削除できません。'
    }[error.details] || '処理できませんでした。 ' + (error.message || '');
  }

  // The portal has its own database. It checks this session with the official site.
  async function portal(body) {
    const messages = {
      forbidden: '従業員ポータルを使えるようにできるのは、最高管理者だけです。',
      owner: 'ポータルのOwnerは、この画面では変更できません。',
      not_member: '有効なメンバーではないため、ポータルに登録できません。'
    };
    try {
      const {data} = await sb.auth.getSession();
      const response = await fetch(portalUrl, {
        method: 'POST', body: JSON.stringify(body),
        headers: {'content-type': 'application/json', authorization: 'Bearer ' + data.session?.access_token}
      });
      const result = await response.json();
      if (response.ok) return result;
      return {error: messages[result.code] || '従業員ポータルに接続できませんでした。時間をおいてお試しください。'};
    } catch (error) {
      console.error('portal error:', error);
      return {error: '従業員ポータルに接続できませんでした。時間をおいてお試しください。'};
    }
  }
  async function loadPortal() {
    const {members: list, error} = await portal({action: 'list'});
    portalMembers = error ? null : new Map(list.map(m => [m.email.toLowerCase(), m]));
    return error;
  }
  const portalOf = member => portalMembers?.get(member.email.toLowerCase());

  // Roles that show the portal link follow portal access, so the link appears for the right people.
  async function setPortalRole(userId, enabled) {
    const {data, error} = await sb.from('account_services').select('url,account_service_roles(role_id)');
    if (error) return error;
    const ids = data.filter(s => s.url.startsWith('https://portal.vocalink-team.com')).flatMap(s => s.account_service_roles.map(r => r.role_id));
    if (!ids.length) return null;
    if (!enabled) return (await sb.from('account_role_members').delete().eq('user_id', userId).in('role_id', ids)).error;
    const has = await sb.from('account_role_members').select('role_id').eq('user_id', userId).in('role_id', ids);
    if (has.error || has.data.length) return has.error;
    return (await sb.from('account_role_members').insert({user_id: userId, role_id: ids[0]})).error;
  }
  async function setPortal(member, enabled) {
    const {error} = await portal({action: 'set', email: member.email, enabled});
    if (error) return error;
    const roleError = member.user_id && await setPortalRole(member.user_id, enabled);
    return roleError ? 'ポータルの設定は変わりましたが、ロールを変更できませんでした。「アカウント登録状況」で確認してください。' : null;
  }

  async function loadMembers() {
    const [{data, error}, portalError] = await Promise.all([
      sb.from('team_members').select('id,user_id,email,display_name,role_key,department,status,notes').order('created_at'),
      loadPortal()
    ]);
    byId('memberStatus').textContent = error ? failure(error) : portalError || '';
    if (error) return;
    members = data;
    const count = (...statuses) => members.filter(m => statuses.includes(m.status)).length;
    byId('countMembers').textContent = members.length;
    byId('countActive').textContent = count('active');
    byId('countInvited').textContent = count('invited');
    byId('countStopped').textContent = count('inactive', 'suspended');
    renderMembers();
  }
  function portalBadge(member) {
    if (!portalMembers) return el('span', '確認できません', 'badge medium');
    const status = portalOf(member)?.status;
    return status ? el('span', status === 'active' ? '利用可' : '停止', 'badge ' + (status === 'active' ? 'ok' : 'medium')) : el('span', 'なし', 'msg');
  }
  function renderMembers() {
    const query = byId('search').value.trim().toLowerCase();
    const list = members.filter(m => [m.display_name, m.email, m.department, roleName(m.role_key), statusNames[m.status]]
      .some(v => String(v ?? '').toLowerCase().includes(query)));
    byId('memberRows').replaceChildren(...list.map(member => {
      const actions = el('div', null, 'role-actions');
      if (locked(member)) actions.append(el('span', '最高管理者のみ変更可', 'msg'));
      else actions.append(button('編集', () => openMember(member)));
      if (!locked(member) && !isSelf(member)) actions.append(button('削除', () => openDelete(member), 'btn danger'));
      return row(
        el('strong', member.display_name + (isSelf(member) ? '（自分）' : '')), member.email,
        roleName(member.role_key), member.department,
        el('span', statusNames[member.status] || member.status, 'badge ' + (member.status === 'active' ? 'ok' : 'medium')),
        el('span', member.user_id ? 'あり' : '未登録', 'badge ' + (member.user_id ? 'ok' : 'medium')), portalBadge(member), actions);
    }));
    if (!list.length) byId('memberRows').append(emptyRow(8, '該当するメンバーはいません。'));
  }

  async function loadPermissions() {
    const [r, p, m] = await Promise.all([
      sb.from('team_roles').select('role_key,name').order('sort_order'),
      sb.from('team_permissions').select('permission_key,name,description').order('category').order('permission_key'),
      sb.from('team_role_permissions').select('*')
    ]);
    const failed = [r, p, m].find(x => x.error);
    byId('permissionStatus').textContent = failed ? failure(failed.error) : '';
    if (failed) return;
    roles = r.data;
    const head = el('tr');
    head.append(el('th', '権限'), ...roles.map(role => el('th', roleName(role.role_key))));
    byId('matrixHead').replaceChildren(head);
    byId('matrixRows').replaceChildren(...p.data.map(permission => {
      const name = el('div');
      name.append(el('strong', permission.name), el('div', permission.description, 'msg'));
      return row(name, ...roles.map(role => {
        const x = m.data.find(v => v.role_key === role.role_key && v.permission_key === permission.permission_key) || {};
        return [['can_view', '閲覧'], ['can_create', '作成'], ['can_update', '更新'], ['can_delete', '削除']]
          .filter(([key]) => x[key]).map(([, label]) => label).join('・') || '—';
      }));
    }));
  }

  async function loadAudit() {
    const {data, error} = await sb.from('team_audit_logs')
      .select('actor_id,action,target_type,details,created_at').order('created_at', {ascending: false}).limit(100);
    byId('auditStatus').textContent = error ? failure(error) : `新しい順に${data.length}件`;
    if (error) return;
    const actions = {INSERT: 'メンバーを追加', UPDATE: 'メンバーを変更', DELETE: 'メンバーから外した', DELETE_ACCOUNT: 'アカウントを削除', WITHDRAW_ACCOUNT: '本人が退会'};
    byId('auditRows').replaceChildren(...data.map(log => {
      const {email, role, status, ...rest} = log.details || {};
      const about = [role && '権限：' + roleName(role), status && '状態：' + (statusNames[status] || status),
        Object.keys(rest).length && JSON.stringify(rest)].filter(Boolean).join('　');
      const actor = members.find(m => m.user_id && m.user_id === log.actor_id);
      return row(new Date(log.created_at).toLocaleString('ja-JP'),
        actor ? actor.display_name : log.actor_id ? '登録のない人' : '自動処理・削除済みの人',
        actions[log.action] || log.action, email || log.target_type, about || '—');
    }));
    if (!data.length) byId('auditRows').append(emptyRow(5, '操作ログはありません。'));
  }

  function openMember(member) {
    current = member;
    const self = member && isSelf(member);
    byId('memberTitle').textContent = member ? 'メンバーを編集' : 'メンバーを招待';
    byId('memberHelp').textContent = !member
      ? '招待メールを送ります。相手がリンクからパスワードを設定すると、ログインできるようになります。すでにアカウントがある人は、すぐにメンバーになります。'
      : self ? '自分の権限と状態は変更できません。ほかの最高管理者に依頼してください。'
      : member.user_id ? '' : 'まだアカウントがありません。「設定メールを再送」で招待できます。';
    byId('mEmail').value = member?.email || '';
    // The address links the member to the sign-in account, so it is fixed once added.
    byId('mEmail').readOnly = !!member;
    byId('mName').value = member?.display_name || '';
    byId('mRole').replaceChildren(...roles.filter(r => r.role_key !== 'super_admin' || isSuper())
      .map(r => new Option(roleName(r.role_key), r.role_key)));
    byId('mRole').value = member?.role_key || 'viewer';
    byId('mRole').disabled = byId('mStatus').disabled = !!self;
    byId('mDept').value = member?.department || '';
    byId('mStatus').replaceChildren(...Object.entries(statusNames)
      .filter(([key]) => key !== 'invited' || member?.status === 'invited').map(([key, name]) => new Option(name, key)));
    byId('mStatus').value = member?.status || 'active';
    byId('mStatusField').hidden = !member;
    const access = member && portalOf(member);
    byId('mPortal').checked = member ? access?.status === 'active' : isSuper() && !!portalMembers;
    // Administrators may stop portal access; only super administrators may grant it.
    byId('mPortal').disabled = !portalMembers || !!access?.is_owner || (!isSuper() && access?.status !== 'active');
    byId('portalHelp').textContent = !portalMembers ? 'ポータルの状態を確認できないため、今は変更できません。'
      : access?.is_owner ? 'ポータルのOwnerは、この画面では変更できません。'
      : !isSuper() ? 'ポータルを使えるようにできるのは、最高管理者だけです。'
      : 'ポータルのアカウントを用意し、アカウント画面にリンクを表示します。状態を「無効」「停止」にすると、ポータルも使えなくなります。';
    byId('mNotes').value = member?.notes || '';
    byId('saveMember').textContent = member ? '変更を保存' : '招待メールを送信';
    byId('resendMember').hidden = !member || self || !['invited', 'active'].includes(member.status);
    byId('memberMsg').textContent = '';
    byId('memberModal').classList.add('open');
    byId(member ? 'mName' : 'mEmail').focus();
  }
  const memberValues = () => ({
    display_name: byId('mName').value.trim(), role_key: byId('mRole').value,
    department: byId('mDept').value.trim() || 'general', notes: byId('mNotes').value
  });
  async function invite() {
    const {data, error} = await sb.functions.invoke('team-member-invite', {body: {
      email: byId('mEmail').value.trim().toLowerCase(), ...memberValues(), redirect_to: new URL('auth-setup.html', location.href).href
    }});
    if (!error) return data?.error ? {error: {message: data.error}} : {};
    // The function explains a refusal in its response body.
    const body = await error.context?.json?.().catch(() => null);
    return {error: {message: body?.error || error.message}};
  }
  async function submitMember(action, done) {
    const email = byId('mEmail').value.trim().toLowerCase();
    const buttons = [byId('saveMember'), byId('resendMember')];
    for (const b of buttons) b.disabled = true;
    byId('memberMsg').textContent = '処理中...';
    const {error} = await action().catch(error => ({error}));
    for (const b of buttons) b.disabled = false;
    if (error) return void (byId('memberMsg').textContent = failure(error));
    byId('memberModal').classList.remove('open');
    const wanted = byId('mPortal').checked, known = !!portalMembers;
    await loadMembers();
    const member = members.find(m => m.email.toLowerCase() === email);
    const access = member && portalOf(member);
    const enabled = wanted && ['active', 'invited'].includes(member?.status);
    let portalError = null;
    if (member && known && !access?.is_owner && enabled !== (access?.status === 'active')) {
      byId('memberStatus').textContent = '従業員ポータルに反映しています...';
      portalError = await setPortal(member, enabled);
      await loadMembers();
    }
    byId('memberStatus').textContent = done + (portalError ? ' ただし、' + portalError : '');
  }
  byId('memberForm').onsubmit = event => {
    event.preventDefault();
    if (!byId('mName').value.trim()) return void (byId('memberMsg').textContent = '表示名を入力してください。');
    const email = byId('mEmail').value.trim().toLowerCase();
    if (!current) {
      if (members.some(m => m.email.toLowerCase() === email)) return void (byId('memberMsg').textContent = 'このメールアドレスのメンバーはすでに登録されています。');
      return submitMember(invite, email + ' に招待メールを送信しました。');
    }
    submitMember(async () => {
      const values = memberValues();
      if (isSelf(current)) delete values.role_key;
      else values.status = byId('mStatus').value;
      const {data, error} = await sb.from('team_members').update(values).eq('id', current.id).select('id');
      return {error: error || (data.length ? null : {code: '42501'})};
    }, '変更を保存しました。');
  };
  byId('resendMember').onclick = () => {
    if (byId('memberForm').reportValidity()) submitMember(invite, current.email + ' に設定メールを送信しました。');
  };

  function openDelete(member) {
    current = member;
    byId('deleteWho').textContent = `${member.display_name}（${member.email}）`;
    byId('deleteForm').hidden = !isSuper() || !member.user_id;
    byId('deleteEmail').value = '';
    byId('deleteMsg').textContent = '';
    byId('deleteModal').classList.add('open');
  }
  async function submitDelete(action, done) {
    const buttons = byId('deleteModal').querySelectorAll('.btn.danger');
    for (const b of buttons) b.disabled = true;
    byId('deleteMsg').textContent = '処理中...';
    // Portal access ends first, so nobody keeps it after leaving the member list.
    const portalError = await setPortal(current, false);
    const {error} = portalError ? {} : await action();
    for (const b of buttons) b.disabled = false;
    if (portalError || error) {
      byId('deleteMsg').textContent = portalError || failure(error);
      return void await loadMembers();
    }
    byId('deleteModal').classList.remove('open');
    await loadMembers();
    byId('memberStatus').textContent = done;
  }
  byId('removeMember').onclick = () => {
    if (!confirm(`${current.display_name} をメンバーから外します。続行しますか？`)) return;
    submitDelete(async () => {
      const {data, error} = await sb.from('team_members').delete().eq('id', current.id).select('id');
      return {error: error || (data.length ? null : {code: '42501'})};
    }, current.display_name + ' をメンバーから外しました。');
  };
  byId('deleteForm').onsubmit = event => {
    event.preventDefault();
    const email = byId('deleteEmail').value.trim();
    if (email.toLowerCase() !== current.email.toLowerCase()) return void (byId('deleteMsg').textContent = failure({details: 'mismatch'}));
    submitDelete(() => sb.rpc('admin_delete_account', {p_user: current.user_id, p_email: email}), current.email + ' のアカウントを削除しました。');
  };

  for (const modal of document.querySelectorAll('.modal')) {
    modal.onclick = event => { if (event.target === modal || event.target.closest('[data-close]')) modal.classList.remove('open'); };
  }
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') for (const modal of document.querySelectorAll('.modal.open')) modal.classList.remove('open');
  });
  byId('search').oninput = renderMembers;
  byId('addMember').onclick = () => openMember(null);
  byId('refreshAudit').onclick = loadAudit;
  for (const tab of document.querySelectorAll('[data-tab]')) {
    tab.onclick = () => {
      for (const b of document.querySelectorAll('[data-tab]')) b.classList.toggle('active', b === tab);
      for (const section of document.querySelectorAll('.tab')) section.hidden = section.id !== tab.dataset.tab;
      if (tab.dataset.tab === 'audit') loadAudit();
    };
  }

  async function start() {
    const {data, error} = await sb.auth.getUser();
    if (error || !data.user) return;
    const role = await sb.rpc('current_official_role');
    if (!['admin', 'super_admin'].includes(role.data)) {
      byId('loginMsg').textContent = role.error ? failure(role.error) : 'このアカウントには管理者の権限がありません。';
      return;
    }
    me = data.user;
    myRole = role.data;
    byId('who').textContent = `${me.email} / ${roleName(myRole)}`;
    byId('login').hidden = true;
    byId('app').hidden = false;
    await loadPermissions();
    await loadMembers();
  }
  byId('loginForm').onsubmit = async event => {
    event.preventDefault();
    byId('loginMsg').textContent = 'ログイン中...';
    const {error} = await sb.auth.signInWithPassword({email: byId('email').value.trim(), password: byId('password').value});
    byId('password').value = '';
    byId('loginMsg').textContent = error ? 'ログインできませんでした。メールアドレスとパスワードを確認してください。' : '';
    if (!error) await start();
  };
  byId('logout').onclick = async () => {
    await sb.auth.signOut();
    location.reload();
  };
  await start();
})();
