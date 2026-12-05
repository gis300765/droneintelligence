const MAX_UPLOAD = 95_000_000;
const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });
}

class RequestError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

async function supabase(env, path, { auth, service = false, method = 'GET', data, headers = {} } = {}) {
  const key = service ? env.SUPABASE_SERVICE_ROLE_KEY : env.SUPABASE_PUBLISHABLE_KEY;
  return fetch(new URL(path, env.SUPABASE_URL), {
    method,
    headers: {
      apikey: key,
      Authorization: service ? 'Bearer ' + key : auth,
      ...(data === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...headers,
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
}

function requireOk(response) {
  if (!response.ok) throw new RequestError(502, 'El servicio de almacenamiento no respondió correctamente.');
  return response;
}

async function authorizedProject(env, auth, projectId) {
  const response = await supabase(env, '/rest/v1/workspace_projects?id=eq.' + projectId + '&select=id,workspace_id', { auth });
  if (response.status === 401) throw new RequestError(401, 'Inicia sesión nuevamente.');
  const [project] = await requireOk(response).json();
  if (!project) throw new RequestError(404, 'Proyecto no disponible.');
  return project;
}

function cors(response, origin) {
  response.headers.set('Access-Control-Allow-Origin', origin);
  response.headers.set('Vary', 'Origin');
  response.headers.set('Access-Control-Expose-Headers', 'Accept-Ranges, Content-Range, Content-Length, Content-Disposition');
  return response;
}

async function upload(request, env, auth, project) {
  const size = Number(request.headers.get('Content-Length'));
  if (!request.body || !Number.isSafeInteger(size) || size < 1 || size > MAX_UPLOAD) {
    throw new RequestError(413, 'La carga debe pesar entre 1 byte y 95 MB.');
  }
  const rawName = new URL(request.url).searchParams.get('name') ?? '';
  const filename = rawName.replace(/[\x00-\x1f\x7f/\\]/g, '_').trim().slice(0, 180);
  if (!filename) throw new RequestError(400, 'Se necesita un nombre de archivo.');
  const identity = await supabase(env, '/auth/v1/user', { auth });
  if (identity.status === 401 || identity.status === 403) throw new RequestError(401, 'Inicia sesión nuevamente.');
  const user = await requireOk(identity).json();

  const id = crypto.randomUUID();
  const reserved = await supabase(env, '/rest/v1/rpc/reserve_workspace_upload', {
    service: true, method: 'POST',
    data: { actor_id: user.id, project_id: project.id, upload_id: id, requested_bytes: size },
  });
  if (!reserved.ok) {
    const error = await reserved.json().catch(() => ({}));
    if (error.code === 'P0001') throw new RequestError(409, 'La carga supera el espacio disponible.');
    if (error.code === '42501') throw new RequestError(403, 'Tu cuenta no puede subir archivos a este proyecto.');
    requireOk(reserved);
  }
  const reservation = await reserved.json();
  const ledger = Array.isArray(reservation) ? reservation[0] : reservation;
  const path = project.workspace_id + '/' + project.id + '/' + id;
  if (ledger?.object_path !== path) throw new RequestError(502, 'La reserva de espacio no se pudo confirmar.');

  const { readable, writable } = new FixedLengthStream(size);
  try {
    await Promise.all([
      request.body.pipeTo(writable),
      env.DRONE_FILES.put(path, readable, { httpMetadata: { contentType: 'application/octet-stream' } }),
    ]);
  } catch {
    // Keep the reservation on an uncertain write. A later reconciliation can
    // release it after confirming whether the object exists.
    throw new RequestError(502, 'La carga quedó pendiente de comprobación.');
  }
  requireOk(await supabase(env, '/rest/v1/workspace_upload_ledger?id=eq.' + id, {
    service: true, method: 'PATCH', data: { committed: true, filename },
  }));
  return json({ id, filename, byte_count: size }, 201);
}

async function readFiles(request, env, project, id) {
  const query = new URLSearchParams({
    workspace_id: 'eq.' + project.workspace_id,
    object_path: 'like.' + project.workspace_id + '/' + project.id + '/*',
    committed: 'eq.true',
    select: 'id,filename,byte_count,object_path',
    order: 'created_at.desc',
    limit: id ? '1' : '100',
  });
  if (id) query.set('id', 'eq.' + id);
  const rows = await requireOk(await supabase(env, '/rest/v1/workspace_upload_ledger?' + query, { service: true })).json();
  if (!id) return json(rows.map(({ id, filename, byte_count }) => ({ id, filename, byte_count })));
  if (!rows.length) throw new RequestError(404, 'Archivo no disponible.');

  const [{ object_path: path, filename }] = rows;
  const range = request.headers.get('Range');
  if (range && !/^bytes=\d+-\d*$|^bytes=-\d+$/.test(range)) {
    throw new RequestError(416, 'Rango de lectura inválido.');
  }
  let object;
  try {
    object = await env.DRONE_FILES.get(path, range ? { range: request.headers } : undefined);
  } catch (error) {
    if (range && /range/i.test(error.message)) throw new RequestError(416, 'Rango de lectura no disponible.');
    throw error;
  }
  if (!object) throw new RequestError(404, 'Archivo no disponible.');
  const name = encodeURIComponent(filename ?? id).replace(/['()*]/g, (char) => '%' + char.charCodeAt(0).toString(16));
  const headers = new Headers({
    'Accept-Ranges': 'bytes',
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': "attachment; filename*=UTF-8''" + name,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  if (range && object.range) {
    const { suffix, offset, length } = object.range;
    const start = suffix === undefined ? offset ?? 0 : Math.max(object.size - suffix, 0);
    const count = Math.min(length ?? suffix ?? object.size - start, object.size - start);
    headers.set('Content-Range', 'bytes ' + start + '-' + (start + count - 1) + '/' + object.size);
    headers.set('Content-Length', String(count));
    return new Response(object.body, { status: 206, headers });
  }
  headers.set('Content-Length', String(object.size));
  return new Response(object.body, { headers });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    if (origin && origin !== env.APP_ORIGIN) return json({ error: 'Origen no autorizado.' }, 403);
    if (request.method === 'OPTIONS') {
      return cors(new Response(null, { status: 204, headers: {
        'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, Range',
      } }), env.APP_ORIGIN);
    }

    try {
      const [, root, projectId, collection, fileId, extra] = new URL(request.url).pathname.split('/');
      if (root !== 'projects' || collection !== 'files' || !UUID.test(projectId ?? '')
        || (fileId && !UUID.test(fileId)) || extra !== undefined) {
        throw new RequestError(404, 'Ruta no disponible.');
      }
      const auth = request.headers.get('Authorization') ?? '';
      if (!/^Bearer [^\s]+$/.test(auth)) throw new RequestError(401, 'Inicia sesión.');
      const project = await authorizedProject(env, auth, projectId);
      if (request.method === 'PUT' && !fileId) return cors(await upload(request, env, auth, project), env.APP_ORIGIN);
      if (request.method === 'GET') return cors(await readFiles(request, env, project, fileId), env.APP_ORIGIN);
      throw new RequestError(405, 'Operación no disponible.');
    } catch (error) {
      const expected = error instanceof RequestError;
      return cors(json({ error: expected ? error.message : 'No se pudo completar la operación.' }, expected ? error.status : 502), env.APP_ORIGIN);
    }
  },
};
