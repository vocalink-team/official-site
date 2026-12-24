// VOCALINK ACCOUNT: sign-up, sign-in, profile, and the OAuth consent screen that
// other VOCALINK-TEAM services send people to ("VOCALINK ACCOUNTでログイン").
// Supabase Auth issues the codes and tokens; this page only asks the person.
(function () {
  'use strict';
  const byId = id => document.getElementById(id);
  const views = ['login', 'signup', 'forgot', 'recovery', 'consent', 'home'];
  // The versions (制定日・改定日) of terms.html and privacy.html that the sign-up checkbox agrees to.
  // The database records them with the server's time (supabase/sql/account_consents.sql).
  // Update both when those pages change.
  const POLICY_VERSIONS = {terms_version: '2027-01-01', privacy_version: '2027-01-01'};
  const notice = byId('notice');

  function say(text, isError = false) {
    notice.textContent = text;
    notice.classList.toggle('error', isError);
  }
  function show(name) {
    for (const view of views) byId('view-' + view).hidden = view !== name;
  }

  // The consent button must not be clickable from inside another site's frame.
  if (window.top !== window.self) {
    say('安全のため、この画面は他のページの中では表示できません。', true);
    return;
  }
  if (!window.supabase) {
    say('画面を読み込めませんでした。ページを再読み込みしてください。', true);
    return;
  }

  const authorizationId = new URLSearchParams(location.search).get('authorization_id');
  const validRequest = /^[A-Za-z0-9_-]{8,128}$/.test(authorizationId || '');
  // Read the e-mail link result before the SDK removes it from the address bar.
  const landing = new URLSearchParams(location.hash.slice(1));
  const landingToken = landing.get('access_token');
  const recovering = landing.get('type') === 'recovery' && !!landingToken;
  const linkFailed = landing.has('error') || landing.has('error_code');

  const sb = window.supabase.createClient(
    'https://qvxoxrzvxyyribqjnpkb.supabase.co', 'sb_publishable_1zOA0YpTtJkNYsmm4zXxsA_wSJpdHKe'
  );

  const pageUrl = keepRequest => {
    const url = new URL(location.pathname, location.origin);
    if (keepRequest && validRequest) url.searchParams.set('authorization_id', authorizationId);
    return url.href;
  };
  const scopeLabels = {
    openid: 'アカウントを識別するID', email: 'メールアドレス', profile: '表示名', phone: '電話番号'
  };

  // Disables the pressed button while the request runs, so it is sent only once.
  async function run(button, task) {
    if (button.disabled) return;
    button.disabled = true;
    try {
      await task();
    } catch (error) {
      console.error('account request failed', error);
      say('通信に失敗しました。時間をおいてもう一度お試しください。', true);
    } finally {
      button.disabled = false;
    }
  }
  function onSubmit(id, task) {
    const form = byId(id);
    form.addEventListener('submit', event => {
      event.preventDefault();
      void run(form.querySelector('button[type="submit"]'), () => task(form));
    });
  }
  function follow(target) {
    const url = new URL(target);
    if (url.protocol !== 'https:') throw new Error('Unexpected redirect');
    location.assign(url.href);
  }

  async function openConsent() {
    const {data, error} = await sb.auth.oauth.getAuthorizationDetails(authorizationId);
    if (error || !data) {
      show(null);
      say('ログインの受付期限が切れたか、無効なリンクです。元のサービスからやり直してください。', true);
      return;
    }
    if (!('authorization_id' in data)) {
      // Already approved earlier: return to the service without asking again.
      show(null);
      say('元のサービスに戻ります。');
      follow(data.redirect_url);
      return;
    }
    byId('consent-client').textContent = data.client.name;
    byId('consent-email').textContent = data.user.email;
    byId('consent-host').textContent = new URL(data.redirect_uri).host;
    byId('consent-scopes').replaceChildren(...data.scope.split(' ').filter(Boolean).map(scope => {
      const item = document.createElement('li');
      item.textContent = scopeLabels[scope] || scope;
      return item;
    }));
    show('consent');
  }

  async function loadGrants() {
    const status = byId('grants-status');
    const list = byId('grants');
    list.replaceChildren();
    status.textContent = '読み込んでいます。';
    const {data, error} = await sb.auth.oauth.listGrants();
    if (error) {
      status.textContent = '連携中のサービスを取得できませんでした。';
      return;
    }
    status.textContent = data.length ? '' : '連携中のサービスはありません。';
    for (const grant of data) {
      const item = document.createElement('li');
      const name = document.createElement('strong');
      name.textContent = grant.client.name;
      const revoke = document.createElement('button');
      revoke.type = 'button';
      revoke.className = 'link';
      revoke.textContent = '連携を解除';
      revoke.setAttribute('aria-label', grant.client.name + ' の連携を解除');
      revoke.addEventListener('click', () => run(revoke, async () => {
        const result = await sb.auth.oauth.revokeGrant({clientId: grant.client.id});
        if (result.error) return say('連携を解除できませんでした。', true);
        say(grant.client.name + ' の連携を解除しました。');
        await loadGrants();
      }));
      item.append(name, revoke);
      list.append(item);
    }
  }

  const withdrawBlocks = {
    employee: '「従業員」ロールが付いているため、退会できません。先に、最高管理者に従業員ポータルの利用を止めてもらってください。',
    admin: '管理者のアカウントは、この画面では退会できません。ほかの最高管理者に依頼してください。',
    signatures: '電子署名の書類が残っているため、退会できません。お問い合わせください。',
    signin: 'ログインの期限が切れました。もう一度ログインしてください。'
  };
  // Ends this person's access to the staff portal, which has its own database.
  async function leavePortal(token) {
    const response = await fetch('https://cmlafkiwveixvrctnnlx.supabase.co/functions/v1/vocalink-members', {
      method: 'POST', body: JSON.stringify({action: 'leave'}),
      headers: {'content-type': 'application/json', authorization: 'Bearer ' + token}
    });
    if (response.ok) return null;
    const {code} = await response.json().catch(() => ({}));
    return code === 'owner' ? '従業員ポータルのOwnerは退会できません。先に、ポータルのOwnerをほかの人に移してください。'
      : '従業員ポータルの利用を止められなかったため、退会を中止しました。時間をおいてもう一度お試しください。';
  }

  function toggleWithdraw(open) {
    byId('withdraw-form').reset();
    byId('withdraw-form').hidden = !open;
    byId('withdraw-open').hidden = open;
    byId('withdraw-open').setAttribute('aria-expanded', String(open));
  }

  async function openHome(user) {
    byId('home-email').textContent = user.email;
    byId('withdraw-self').hidden = byId('withdraw-blocked').hidden = true;
    toggleWithdraw(false);
    byId('services').hidden = byId('home-roles').hidden = true;
    show('home');
    const [profile, role, mine, block] = await Promise.all([
      sb.from('profiles').select('display_name').eq('id', user.id).maybeSingle(),
      sb.rpc('current_official_role'),
      sb.rpc('my_account_services'),
      sb.rpc('my_withdrawal_block'),
      loadGrants()
    ]);
    byId('profile-name').value = profile.data?.display_name || user.user_metadata?.display_name || '';
    // Only decides which links to show. Each service checks access itself.
    byId('service-admin').hidden = !['admin', 'super_admin'].includes(role.data);
    renderServices(mine);
    // The database checks again; this only avoids a pointless form.
    byId('withdraw-blocked').textContent = withdrawBlocks[block.data] || '';
    byId('withdraw-blocked').hidden = !block.data;
    byId('withdraw-self').hidden = !!block.data;
  }

  function renderServices({data, error}) {
    const list = byId('service-list');
    for (const item of [...list.children]) if (item.id !== 'service-admin') item.remove();
    const roles = (data?.roles || []).map(role => {
      const item = document.createElement('li');
      const dot = document.createElement('i');
      dot.style.background = role.color;
      item.append(dot, role.name);
      return item;
    });
    byId('home-roles').replaceChildren(...roles);
    byId('home-roles').hidden = !roles.length;
    for (const service of data?.services || []) {
      if (!/^https:\/\//i.test(service.url)) continue;
      const item = document.createElement('li');
      const link = document.createElement('a');
      const about = document.createElement('span');
      link.href = service.url;
      link.textContent = service.name;
      about.textContent = service.description;
      item.append(link, about);
      list.insertBefore(item, byId('service-admin'));
    }
    byId('services-error').hidden = !error;
    byId('services').hidden = !error && byId('service-admin').hidden && list.children.length === 1;
  }

  async function refresh() {
    const {data, error} = await sb.auth.getUser();
    if (error || !data.user) {
      show('login');
      return;
    }
    if (validRequest) await openConsent();
    else await openHome(data.user);
  }

  for (const button of document.querySelectorAll('[data-view]')) {
    button.addEventListener('click', () => {
      say('');
      show(button.dataset.view);
    });
  }

  onSubmit('login-form', async form => {
    say('');
    const {error} = await sb.auth.signInWithPassword({
      email: byId('login-email').value.trim(), password: byId('login-password').value
    });
    if (error) {
      byId('login-password').value = '';
      say(error.code === 'email_not_confirmed'
        ? 'メールアドレスの確認が済んでいません。届いた確認メールのリンクを開いてください。'
        : 'ログインできませんでした。メールアドレスとパスワードを確認してください。', true);
      return;
    }
    form.reset();
    await refresh();
  });

  onSubmit('signup-form', async form => {
    const name = byId('signup-name').value.trim();
    if (!name) return say('表示名を入力してください。', true);
    if (!byId('signup-consent').checked) return say('利用規約とプライバシーポリシーへの同意が必要です。', true);
    const {data, error} = await sb.auth.signUp({
      email: byId('signup-email').value.trim(),
      password: byId('signup-password').value,
      options: {data: {display_name: name, name, ...POLICY_VERSIONS}, emailRedirectTo: pageUrl(true)}
    });
    if (error) {
      say(error.code === 'weak_password' ? 'より推測されにくいパスワードにしてください。'
        : error.code === 'signup_disabled' ? '現在、新規登録を受け付けていません。'
        : 'アカウントを作成できませんでした。時間をおいてもう一度お試しください。', true);
      return;
    }
    form.reset();
    if (data.session) return refresh();
    show('login');
    // Same text whether or not the address is registered, so it cannot be probed.
    say('確認メールを送りました。メール内のリンクを開くと登録が完了します。届かない場合は、登録済みでないかログインやパスワードの再設定をお試しください。');
  });

  onSubmit('forgot-form', async form => {
    const {error} = await sb.auth.resetPasswordForEmail(byId('forgot-email').value.trim(), {redirectTo: pageUrl(true)});
    if (error) return say('再設定メールを送れませんでした。時間をおいてもう一度お試しください。', true);
    form.reset();
    show('login');
    say('登録済みのメールアドレスの場合、再設定メールが届きます。');
  });

  onSubmit('recovery-form', async form => {
    const password = byId('recovery-password').value;
    if (password !== byId('recovery-repeat').value) return say('確認用のパスワードが一致しません。', true);
    const {error} = await sb.auth.updateUser({password});
    if (error) {
      say(error.code === 'same_password' ? '今までと違うパスワードを入力してください。'
        : 'パスワードを設定できませんでした。リンクの期限を確認してください。', true);
      return;
    }
    form.reset();
    await sb.auth.signOut({scope: 'others'});
    say('パスワードを設定しました。');
    await refresh();
  });

  onSubmit('profile-form', async () => {
    const name = byId('profile-name').value.trim();
    if (!name) return say('表示名を入力してください。', true);
    const {data, error} = await sb.auth.updateUser({data: {display_name: name, name}});
    if (error) return say('保存できませんでした。', true);
    const saved = await sb.from('profiles').update({display_name: name, updated_at: new Date().toISOString()}).eq('id', data.user.id);
    say(saved.error ? '保存できませんでした。もう一度お試しください。' : '表示名を保存しました。', !!saved.error);
  });

  byId('withdraw-open').addEventListener('click', () => {
    say('');
    toggleWithdraw(true);
    byId('withdraw-password').focus();
  });
  byId('withdraw-cancel').addEventListener('click', () => {
    toggleWithdraw(false);
    byId('withdraw-open').focus();
  });
  onSubmit('withdraw-form', async () => {
    say('');
    const current = await sb.auth.getUser();
    if (current.error || !current.data.user) {
      show('login');
      return say('ログインの期限が切れました。もう一度ログインしてください。', true);
    }
    // A fresh password sign-in proves who is asking. The database checks its time.
    const signIn = await sb.auth.signInWithPassword({
      email: current.data.user.email, password: byId('withdraw-password').value
    });
    if (signIn.error) {
      byId('withdraw-password').value = '';
      return say(signIn.error.code === 'invalid_credentials' ? 'パスワードが違います。退会は完了していません。'
        : '本人確認ができませんでした。退会は完了していません。時間をおいてもう一度お試しください。', true);
    }
    // Check first, so nobody loses the portal over a withdrawal that would be refused.
    const block = await sb.rpc('my_withdrawal_block');
    if (block.error) return say('退会できませんでした。時間をおいてもう一度お試しください。', true);
    if (block.data) return say(withdrawBlocks[block.data] || '退会できませんでした。', true);
    const portalError = await leavePortal(signIn.data.session.access_token);
    if (portalError) return say(portalError, true);
    const {error} = await sb.rpc('withdraw_my_account');
    if (error) {
      console.error('withdraw failed', error);
      return say({
        ...withdrawBlocks,
        reauth: '本人確認の期限が切れました。もう一度パスワードを入力してください。'
      }[error.details] || '退会できませんでした。時間をおいてもう一度お試しください。', true);
    }
    toggleWithdraw(false);
    // The account is gone, so only this browser's copy of the session is left to clear.
    await sb.auth.signOut({scope: 'local'}).catch(() => {});
    show('login');
    say('退会しました。ご利用ありがとうございました。');
  });

  async function signOut() {
    const {error} = await sb.auth.signOut({scope: 'local'});
    if (error) return say('ログアウトできませんでした。', true);
    show('login');
    say('ログアウトしました。');
  }
  byId('logout').addEventListener('click', event => run(event.currentTarget, signOut));
  byId('consent-switch').addEventListener('click', event => run(event.currentTarget, signOut));

  async function decide(method) {
    const {data, error} = await sb.auth.oauth[method](authorizationId, {skipBrowserRedirect: true});
    if (error || !data?.redirect_url) {
      return say('処理を完了できませんでした。元のサービスからやり直してください。', true);
    }
    follow(data.redirect_url);
  }
  byId('consent-approve').addEventListener('click', event => run(event.currentTarget, () => decide('approveAuthorization')));
  byId('consent-deny').addEventListener('click', event => run(event.currentTarget, () => decide('denyAuthorization')));

  async function start() {
    const {data} = await sb.auth.getSession();
    if (recovering && data.session?.access_token === landingToken) {
      show('recovery');
      return;
    }
    if (linkFailed || recovering) say('リンクが無効か、期限が切れています。もう一度お試しください。', true);
    else if (authorizationId && !validRequest) say('無効なリンクです。元のサービスからやり直してください。', true);
    await refresh();
  }
  start().catch(error => {
    console.error('account start failed', error);
    show('login');
    say('通信に失敗しました。ページを再読み込みしてください。', true);
  });
})();
