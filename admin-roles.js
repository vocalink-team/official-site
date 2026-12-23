// Admin console: VOCALINK ACCOUNT roles, and which services each role sees.
// Every value is placed with textContent. The database only accepts changes from administrators.
window.createAccountRoles = function (sb) {
  'use strict';
  const byId = id => document.getElementById(id);
  let roles = [], services = [], counts = {};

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
  function chip(role) {
    const node = el('span', null, 'role-chip');
    const dot = el('i');
    dot.style.background = role.color;
    node.append(dot, role.name);
    return node;
  }
  function roleChecks(box, selected) {
    box.replaceChildren(...roles.map(role => {
      const label = el('label', null, 'role-check');
      const input = el('input');
      input.type = 'checkbox';
      input.value = role.id;
      input.checked = selected.includes(role.id);
      label.append(input, chip(role));
      return label;
    }));
    if (!roles.length) box.append(el('p', 'ロールがまだありません。「ロールとサービス」で作成してください。', 'msg'));
  }
  const checkedRoles = box => [...box.querySelectorAll('input:checked')].map(input => input.value);
  function failure(error) {
    console.error('account roles error:', error);
    if (error.code === '23505') return '同じ名前のロールがすでにあります。';
    if (error.code === '23514') return '入力内容を確認してください。URLは https:// で始まる必要があります。';
    return '処理できませんでした。 ' + (error.message || '');
  }

  async function load() {
    const status = byId('rolesStatus');
    status.textContent = '読み込み中...';
    const [r, m, s, a] = await Promise.all([
      sb.from('account_roles').select('id,name,color').order('name'),
      sb.from('account_role_members').select('role_id'),
      sb.from('account_services').select('id,name,url,description,for_everyone,enabled,sort_order').order('sort_order').order('name'),
      sb.from('account_service_roles').select('service_id,role_id')
    ]);
    const failed = [r, m, s, a].find(x => x.error);
    if (failed) {
      status.textContent = failure(failed.error);
      return false;
    }
    roles = r.data;
    counts = {};
    for (const x of m.data) counts[x.role_id] = (counts[x.role_id] || 0) + 1;
    services = s.data.map(x => ({...x, roles: a.data.filter(y => y.service_id === x.id).map(y => y.role_id)}));
    status.textContent = '';
    renderRoles();
    renderServices();
    return true;
  }

  function renderRoles() {
    byId('roleList').replaceChildren(...roles.map(role => {
      const row = el('div', null, 'pk-row');
      const info = el('div', null, 'pk-info');
      info.append(chip(role), el('span', (counts[role.id] || 0) + '人'));
      row.append(info, button('編集', () => editRole(role)), button('削除', () => removeRole(role), 'btn danger'));
      return row;
    }));
    if (!roles.length) byId('roleList').append(el('p', 'ロールはまだありません。', 'msg'));
  }
  function editRole(role) {
    byId('roleForm').dataset.id = role?.id || '';
    byId('roleName').value = role?.name || '';
    byId('roleColor').value = role?.color || '#2457d6';
    byId('roleSave').textContent = role ? '変更を保存' : 'ロールを作成';
    byId('roleCancel').hidden = !role;
    if (role) byId('roleName').focus();
  }
  async function removeRole(role) {
    const used = services.filter(s => !s.for_everyone && s.roles.includes(role.id)).map(s => s.name);
    if (!confirm(`ロール「${role.name}」を削除します。付いている${counts[role.id] || 0}人から外れます。` +
      (used.length ? `\n次のサービスは、このロールの人に表示されなくなります：${used.join('、')}` : '') + '\n続行しますか？')) return;
    const {error} = await sb.from('account_roles').delete().eq('id', role.id);
    if (error) return void (byId('rolesStatus').textContent = failure(error));
    editRole(null);
    if (await load()) editService(null);
  }

  function renderServices() {
    byId('serviceList').replaceChildren(...services.map(service => {
      const row = el('div', null, 'pk-row');
      const info = el('div', null, 'pk-info');
      const audience = el('div', null, 'role-chips');
      if (service.for_everyone) audience.append(el('span', '全員に表示', 'badge ok'));
      else audience.append(...roles.filter(r => service.roles.includes(r.id)).map(chip));
      if (!audience.childNodes.length) audience.append(el('span', '表示するロールが未選択（だれにも表示されません）', 'badge medium'));
      if (!service.enabled) audience.prepend(el('span', '非表示中', 'badge medium'));
      info.append(el('strong', service.name), el('span', service.url), audience);
      row.append(info, button('編集', () => editService(service)), button('削除', () => removeService(service), 'btn danger'));
      return row;
    }));
    if (!services.length) byId('serviceList').append(el('p', 'サービスはまだありません。', 'msg'));
  }
  function editService(service) {
    byId('serviceForm').dataset.id = service?.id || '';
    byId('serviceName').value = service?.name || '';
    byId('serviceUrl').value = service?.url || '';
    byId('serviceDescription').value = service?.description || '';
    byId('serviceOrder').value = service?.sort_order ?? 0;
    byId('serviceEnabled').checked = service?.enabled ?? true;
    byId('serviceEveryone').checked = !!service?.for_everyone;
    roleChecks(byId('serviceRoles'), service?.roles || []);
    byId('serviceRolesField').hidden = byId('serviceEveryone').checked;
    byId('serviceSave').textContent = service ? '変更を保存' : 'サービスを追加';
    byId('serviceCancel').hidden = !service;
    if (service) byId('serviceName').focus();
  }
  async function removeService(service) {
    if (!confirm(`「${service.name}」をサービス一覧から削除します。続行しますか？`)) return;
    const {error} = await sb.from('account_services').delete().eq('id', service.id);
    if (error) return void (byId('rolesStatus').textContent = failure(error));
    if (await load()) editService(null);
  }

  function onSubmit(formId, statusId, save) {
    byId(formId).onsubmit = async event => {
      event.preventDefault();
      const submit = event.target.querySelector('[type=submit]');
      submit.disabled = true;
      byId(statusId).textContent = '保存中...';
      const {error} = await save(event.target.dataset.id);
      submit.disabled = false;
      byId(statusId).textContent = error ? failure(error) : '保存しました。';
      return !error;
    };
  }
  onSubmit('roleForm', 'roleFormStatus', async id => {
    const values = {name: byId('roleName').value.trim(), color: byId('roleColor').value.toLowerCase()};
    const result = await (id ? sb.from('account_roles').update(values).eq('id', id) : sb.from('account_roles').insert(values));
    if (!result.error) {
      const picked = checkedRoles(byId('serviceRoles'));
      editRole(null);
      // Keep a half-filled service form, and offer the new role in it.
      if (await load()) roleChecks(byId('serviceRoles'), picked);
    }
    return result;
  });
  onSubmit('serviceForm', 'serviceFormStatus', async id => {
    const result = await sb.rpc('admin_save_account_service', {
      p_id: id || null, p_name: byId('serviceName').value.trim(), p_url: byId('serviceUrl').value.trim(),
      p_description: byId('serviceDescription').value.trim(), p_for_everyone: byId('serviceEveryone').checked,
      p_enabled: byId('serviceEnabled').checked, p_sort_order: Number(byId('serviceOrder').value) || 0,
      p_roles: checkedRoles(byId('serviceRoles'))
    });
    if (!result.error && await load()) editService(null);
    return result;
  });
  byId('roleCancel').onclick = () => editRole(null);
  byId('serviceCancel').onclick = () => editService(null);
  byId('serviceEveryone').onchange = event => { byId('serviceRolesField').hidden = event.target.checked; };

  // Roles column of the account list.
  const modal = byId('accountRoleModal');
  const close = () => modal.classList.remove('open');
  byId('closeAccountRoles').onclick = close;
  modal.onclick = event => { if (event.target === modal) close(); };
  function openAccount(account, reload) {
    byId('accountRoleWho').textContent = account.display_name ? `${account.display_name}（${account.email}）` : account.email;
    byId('accountRoleStatus').textContent = '';
    roleChecks(byId('accountRoleChecks'), account.role_ids);
    byId('saveAccountRoles').disabled = !roles.length;
    byId('saveAccountRoles').onclick = async event => {
      event.target.disabled = true;
      byId('accountRoleStatus').textContent = '保存中...';
      const {error} = await sb.rpc('admin_set_account_roles', {p_user: account.id, p_roles: checkedRoles(byId('accountRoleChecks'))});
      event.target.disabled = false;
      if (error) return void (byId('accountRoleStatus').textContent = failure(error));
      close();
      await reload();
    };
    modal.classList.add('open');
  }
  function fillCell(cell, account, reload) {
    const chips = el('div', null, 'role-chips');
    chips.append(...roles.filter(r => account.role_ids.includes(r.id)).map(chip), button('変更', () => openAccount(account, reload)));
    cell.replaceChildren(chips);
  }

  return {
    fillCell, load,
    async open() {
      byId('roleFormStatus').textContent = byId('serviceFormStatus').textContent = '';
      editRole(null);
      if (await load()) editService(null);
    }
  };
};
