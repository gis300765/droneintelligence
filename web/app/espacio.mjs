const byId = (id) => document.getElementById(id);
const status = byId('estado');
const spaces = byId('espacios');
const projects = byId('proyectos');
const config = window.DRONEINTELLIGENCE_SUPABASE;
const activationKey = 'droneintelligence-password-setup';
const callback = new URLSearchParams(location.hash.slice(1));
const callbackType = callback.get('type');
let setup = ['invite', 'recovery'].includes(callbackType) || sessionStorage.getItem(activationKey) === '1';
if (setup) sessionStorage.setItem(activationKey, '1');

function show(mode) {
  if (document.body) document.body.dataset.view = mode;
  for (const id of ['acceso', 'activacion', 'recuperacion', 'panel']) byId(id).hidden = id !== mode;
}

function options(select, rows, emptyLabel) {
  select.replaceChildren(new Option(emptyLabel, ''));
  for (const row of rows) select.add(new Option(row.name, row.id));
}

async function run(action, button) {
  if (button) button.disabled = true;
  try {
    status.textContent = '';
    await action();
  } catch (error) {
    status.textContent = error.message || 'No se pudo completar la operación.';
  } finally {
    if (button) button.disabled = false;
  }
}

function checked(response) {
  if (response.error) throw response.error;
  return response.data;
}

async function start() {
  if (!config?.url || !/^sb_publishable_[\w-]+$/.test(config?.publishableKey ?? '')) {
    status.textContent = 'El acceso privado está pendiente de configurar.';
    return;
  }
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm');
  const client = createClient(config.url, config.publishableKey, { auth: { flowType: 'implicit' } });
  const storageUrl = config.storageApiUrl?.replace(/\/$/, '');
  let roles = new Map();
  let accountRequest = 0;
  let spaceRequest = 0;
  let projectRequest = 0;
  const writable = () => ['admin', 'editor'].includes(roles.get(spaces.value));
  let activeSession;

  async function storage(projectId, { id, file } = {}) {
    if (!storageUrl || !activeSession) throw new Error('No hay una sesión de almacenamiento disponible.');
    const session = checked(await client.auth.getSession()).session;
    if (!session) throw new Error('Inicia sesión nuevamente.');
    const url = new URL(storageUrl + '/projects/' + projectId + '/files' + (id ? '/' + id : ''));
    if (file) url.searchParams.set('name', file.name);
    const response = await fetch(url, {
      method: file ? 'PUT' : 'GET',
      headers: { Authorization: 'Bearer ' + session.access_token },
      body: file,
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(result.error ?? 'No se pudo completar la operación.');
    }
    return response;
  }
  const currentUrl = new URL(location.pathname, location.origin).href;

  async function loadFiles() {
    const request = ++projectRequest;
    const projectId = projects.value;
    byId('archivos').replaceChildren();
    byId('carga').hidden = !projectId || !storageUrl || !writable();
    byId('almacenamiento-pendiente').hidden = Boolean(storageUrl);
    if (!projectId || !storageUrl) return;
    const rows = await (await storage(projectId)).json();
    if (request !== projectRequest) return;
    for (const row of rows.filter((item) => item.id)) {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = row.filename ?? row.id;
      button.addEventListener('click', () => run(async () => {
        const data = await (await storage(projectId, { id: row.id })).blob();
        const url = URL.createObjectURL(data);
        const link = document.createElement('a');
        link.href = url;
        link.download = button.textContent;
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }, button));
      li.append(button);
      byId('archivos').append(li);
    }
    if (!byId('archivos').childElementCount) {
      const li = document.createElement('li');
      li.textContent = 'Este proyecto aún no tiene archivos.';
      byId('archivos').append(li);
    }
  }

  async function loadProjects(selected = '') {
    const request = ++spaceRequest;
    const spaceId = spaces.value;
    byId('cuota-espacio').textContent = '';
    byId('nuevo').hidden = !writable();
    options(projects, [], 'Selecciona un proyecto');
    await loadFiles();
    if (!spaceId) return;
    const [projectResult, quotaResult] = await Promise.all([
      client.from('workspace_projects').select('id,name').eq('workspace_id', spaceId).order('name'),
      client.rpc('workspace_storage_summary', { requested_workspace: spaceId }).maybeSingle(),
    ]);
    const rows = checked(projectResult);
    const quota = checked(quotaResult);
    if (request !== spaceRequest) return;
    if (quota) {
      const format = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 2 });
      const gb = (value) => format.format(Number(value) / 1e9) + ' GB';
      byId('cuota-espacio').textContent = gb(quota.used_bytes) + ' usados de ' + gb(quota.quota_bytes)
        + ' · ' + gb(quota.reserved_bytes) + ' en carga · ' + gb(quota.available_bytes) + ' disponibles';
    }
    options(projects, rows, 'Selecciona un proyecto');
    if (rows.some((row) => row.id === selected)) projects.value = selected;
    await loadFiles();
  }

  async function refresh(session) {
    activeSession = session;
    const request = ++accountRequest;
    ++spaceRequest;
    ++projectRequest;
    show('');
    roles.clear();
    options(spaces, [], 'Selecciona un espacio');
    options(projects, [], 'Selecciona un proyecto');
    byId('archivos').replaceChildren();
    if (!session) {
      show('acceso');
      if (setup) {
        setup = false;
        sessionStorage.removeItem(activationKey);
        status.textContent = 'El enlace venció o ya fue utilizado. Solicita uno nuevo.';
      }
      return;
    }
    if (setup) {
      show('activacion');
      return;
    }
    const rows = checked(await client.from('workspace_members').select('role,workspaces(id,name)').eq('user_id', session.user.id));
    if (request !== accountRequest) return;
    roles = new Map(rows.filter((row) => row.workspaces).map((row) => [row.workspaces.id, row.role]));
    options(spaces, rows.map((row) => row.workspaces).filter(Boolean), 'Selecciona un espacio');
    show('panel');
    if (!roles.size) status.textContent = 'Tu cuenta todavía no pertenece a ningún espacio.';
    if (roles.size === 1) spaces.value = roles.keys().next().value;
    await loadProjects();
  }

  function submit(id, action) {
    byId(id).addEventListener('submit', (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      run(() => action(new FormData(form), form), event.submitter);
    });
  }

  submit('sesion', async (values, form) => {
    const data = checked(await client.auth.signInWithPassword({ email: values.get('email').trim(), password: values.get('password') }));
    form.reset();
    if (data.session && !setup) {
      location.assign(byId("abrir-plataforma").href);
      return;
    }
    await refresh(data.session);
  });
  submit('clave', async (values, form) => {
    checked(await client.auth.updateUser({ password: values.get('password') }));
    setup = false;
    sessionStorage.removeItem(activationKey);
    form.reset();
    const { session } = checked(await client.auth.getSession());
    if (session) {
      location.assign(byId("abrir-plataforma").href);
      return;
    }
    await refresh(null);
  });
  byId('mostrar-clave').addEventListener('click', (event) => {
    const input = byId('login-password');
    const visible = input.type === 'password';
    input.type = visible ? 'text' : 'password';
    event.currentTarget.setAttribute('aria-pressed', String(visible));
    event.currentTarget.querySelector('span').textContent = visible ? 'Ocultar contraseña' : 'Mostrar contraseña';
  });
  byId('recuperar').addEventListener('click', () => {
    status.textContent = '';
    const email = byId('recuperar-form').elements.email;
    email.value = byId('sesion').elements.email.value;
    show('recuperacion');
    email.focus();
  });
  byId('volver-login').addEventListener('click', () => {
    status.textContent = '';
    show('acceso');
    byId('recuperar').focus();
  });
  submit('recuperar-form', async (values) => {
    checked(await client.auth.resetPasswordForEmail(values.get('email').trim(), { redirectTo: currentUrl }));
    status.textContent = 'Si la cuenta existe, recibirás un enlace por correo.';
  });
  byId('salir').addEventListener('click', (event) => run(async () => {
    checked(await client.auth.signOut());
    await refresh(null);
  }, event.currentTarget));
  spaces.addEventListener('change', () => run(loadProjects));
  projects.addEventListener('change', () => run(loadFiles));
  submit('nuevo', async (values, form) => {
    const workspaceId = spaces.value;
    const name = values.get('nombre').trim();
    if (!workspaceId || !name || !writable()) return;
    const row = checked(await client.from('workspace_projects').insert({ workspace_id: workspaceId, name }).select('id').single());
    form.reset();
    if (spaces.value === workspaceId) await loadProjects(row.id);
  });

  submit('carga', async (values, form) => {
    const projectId = projects.value;
    const file = values.get('archivo');
    if (!projectId || !file?.size || !writable()) return;
    if (file.size > 95_000_000) throw new Error('La carga inicial admite archivos de hasta 95 MB.');
    await storage(projectId, { file });
    form.reset();
    if (projects.value === projectId) await loadProjects(projectId);
  });

  client.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') setTimeout(() => run(() => refresh(null)), 0);
  });
  await refresh(checked(await client.auth.getSession()).session);
}

run(start);
