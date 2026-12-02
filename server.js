const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = __dirname;
const dataDir = path.join(root, 'data');
const dataFile = path.join(dataDir, 'roadsathi.json');
const env = loadEnv();
const port = Number(env.PORT || 3000);
const sessionTtl = Number(env.SESSION_TTL_HOURS || 24) * 60 * 60 * 1000;
const sessionSecret = env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

function loadEnv() {
  const file = path.join(root, '.env');
  if (!fs.existsSync(file)) return process.env;
  const values = { ...process.env };
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match && !match[1].startsWith('#')) values[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
  }
  return values;
}

function emptyDb() { return { users: [], vehicles: [], providers: [], requests: [], messages: [], notifications: [], invoices: [], reviews: [], sessions: [] }; }
function readDb() { if (!fs.existsSync(dataFile)) return emptyDb(); return JSON.parse(fs.readFileSync(dataFile, 'utf8')); }
function writeDb(db) { fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(dataFile, JSON.stringify(db, null, 2)); }
function id(prefix) { return `${prefix}_${crypto.randomBytes(8).toString('hex')}`; }
function now() { return new Date().toISOString(); }
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) { return `${salt}:${crypto.scryptSync(password, salt, 64).toString('hex')}`; }
function passwordMatches(password, stored) { const [salt, hash] = stored.split(':'); return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(hashPassword(password, salt).split(':')[1], 'hex')); }
function safeUser(user) { const { passwordHash, ...safe } = user; return safe; }
function requireFields(value, fields) { for (const field of fields) if (!String(value[field] || '').trim()) throw new Error(`${field} is required`); }
function validateEmail(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email); }
function validRole(role) { return ['customer', 'provider', 'admin'].includes(role); }
function cookieValue(request, key) { return (request.headers.cookie || '').split(';').map(v => v.trim()).find(v => v.startsWith(`${key}=`))?.slice(key.length + 1); }
function sessionFor(request, db) { const token = cookieValue(request, 'roadsathi_session'); if (!token) return null; const signature = crypto.createHmac('sha256', sessionSecret).update(token).digest('hex'); const session = db.sessions.find(item => item.token === token && item.signature === signature && new Date(item.expiresAt) > new Date()); return session ? db.users.find(user => user.id === session.userId) : null; }
function send(response, status, body, headers = {}) { response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...headers }); response.end(JSON.stringify(body)); }
function error(response, status, message) { send(response, status, { error: message }); }
async function body(request) { let raw = ''; for await (const chunk of request) { raw += chunk; if (raw.length > 1_000_000) throw new Error('Payload too large'); } try { return raw ? JSON.parse(raw) : {}; } catch { throw new Error('Invalid JSON'); } }
function notification(db, userId, title, detail) { db.notifications.unshift({ id: id('note'), userId, title, detail, read: false, createdAt: now() }); }
function providerSummary(provider, db) { const user = db.users.find(item => item.id === provider.userId); return { ...provider, name: user?.name || 'Provider', phone: user?.phone || '', email: user?.email || '' }; }
function requestView(request, db) { const customer = db.users.find(user => user.id === request.customerId); const provider = request.providerId && db.providers.find(item => item.id === request.providerId); return { ...request, customer: customer && safeUser(customer), provider: provider && providerSummary(provider, db), messages: db.messages.filter(item => item.requestId === request.id) }; }
function routeEstimate(origin, destination) { const distanceKm = origin?.lat && destination?.lat ? Math.max(.3, Math.hypot((origin.lat - destination.lat) * 111, (origin.lng - destination.lng) * 88)) : 3.2; return { distanceKm: Number(distanceKm.toFixed(1)), durationMinutes: Math.max(5, Math.round(distanceKm * 4.5)), source: 'estimated' }; }

function seed(db) {
  if (db.users.length) return;
  const admin = { id: id('user'), name: 'RoadSathi Admin', email: 'admin@roadsathi.test', phone: '9800000000', role: 'admin', passwordHash: hashPassword('Admin123!'), createdAt: now() };
  const providerUser = { id: id('user'), name: 'Baneshwor Auto Care', email: 'provider@roadsathi.test', phone: '9811111111', role: 'provider', passwordHash: hashPassword('Provider123!'), createdAt: now() };
  const customer = { id: id('user'), name: 'Demo Customer', email: 'customer@roadsathi.test', phone: '9822222222', role: 'customer', passwordHash: hashPassword('Customer123!'), createdAt: now() };
  const provider = { id: id('provider'), userId: providerUser.id, businessName: 'Baneshwor Auto Care', services: ['Flat tyre', 'Battery issue', 'Engine problem', 'Towing'], serviceRadiusKm: 12, latitude: 27.6915, longitude: 85.3420, isVerified: true, availability: 'online', rating: 4.8, reviewCount: 36, verificationStatus: 'approved', documents: [] };
  db.users.push(admin, providerUser, customer); db.providers.push(provider); db.vehicles.push({ id: id('vehicle'), customerId: customer.id, nickname: 'My Honda', make: 'Honda', model: 'City', year: 2022, registrationNumber: 'BA 2 CHA 1234', type: 'Car', createdAt: now() }); writeDb(db);
}

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, `http://${request.headers.host}`);
  const pathname = url.pathname;
  try {
    if (request.method === 'GET' && !pathname.startsWith('/api/')) return serveStatic(pathname, response);
    const db = readDb(); seed(db);
    const user = sessionFor(request, db);
    if (pathname === '/api/health' && request.method === 'GET') return send(response, 200, { ok: true });
    if (pathname === '/api/auth/register' && request.method === 'POST') {
      const value = await body(request); requireFields(value, ['name', 'email', 'phone', 'password', 'role']);
      if (!validRole(value.role) || value.role === 'admin') throw new Error('Choose customer or provider registration');
      if (!validateEmail(value.email)) throw new Error('Enter a valid email address');
      if (String(value.password).length < 8) throw new Error('Password must be at least 8 characters');
      if (db.users.some(item => item.email.toLowerCase() === value.email.toLowerCase())) return error(response, 409, 'An account already uses this email');
      const newUser = { id: id('user'), name: value.name.trim(), email: value.email.toLowerCase(), phone: value.phone.trim(), role: value.role, passwordHash: hashPassword(value.password), createdAt: now() }; db.users.push(newUser);
      if (newUser.role === 'provider') db.providers.push({ id: id('provider'), userId: newUser.id, businessName: value.businessName?.trim() || newUser.name, services: [], serviceRadiusKm: 10, isVerified: false, availability: 'offline', rating: 0, reviewCount: 0, verificationStatus: 'pending', documents: [] });
      writeDb(db); return createSession(response, db, newUser);
    }
    if (pathname === '/api/auth/login' && request.method === 'POST') {
      const value = await body(request); requireFields(value, ['email', 'password']); const found = db.users.find(item => item.email === value.email.toLowerCase());
      if (!found || !passwordMatches(value.password, found.passwordHash)) return error(response, 401, 'Incorrect email or password'); return createSession(response, db, found);
    }
    if (pathname === '/api/auth/logout' && request.method === 'POST') { if (user) { db.sessions = db.sessions.filter(item => item.userId !== user.id); writeDb(db); } return send(response, 200, { ok: true }, { 'set-cookie': 'roadsathi_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' }); }
    if (pathname === '/api/auth/me' && request.method === 'GET') return user ? send(response, 200, { user: safeUser(user), provider: db.providers.find(item => item.userId === user.id) || null }) : send(response, 200, { user: null });
    if (!user) return error(response, 401, 'Please sign in');
    if (pathname === '/api/vehicles' && request.method === 'GET') return send(response, 200, db.vehicles.filter(item => item.customerId === user.id));
    if (pathname === '/api/vehicles' && request.method === 'POST') { if (user.role !== 'customer') return error(response, 403, 'Customer account required'); const value = await body(request); requireFields(value, ['make', 'model', 'type']); const vehicle = { id: id('vehicle'), customerId: user.id, nickname: value.nickname?.trim() || `${value.make} ${value.model}`, make: value.make.trim(), model: value.model.trim(), year: Number(value.year) || null, registrationNumber: value.registrationNumber?.trim() || '', type: value.type, createdAt: now() }; db.vehicles.push(vehicle); writeDb(db); return send(response, 201, vehicle); }
    if (pathname.startsWith('/api/vehicles/') && request.method === 'DELETE') { const vehicleId = pathname.split('/').pop(); const vehicle = db.vehicles.find(item => item.id === vehicleId && item.customerId === user.id); if (!vehicle) return error(response, 404, 'Vehicle not found'); db.vehicles = db.vehicles.filter(item => item.id !== vehicleId); writeDb(db); return send(response, 200, { ok: true }); }
    if (pathname === '/api/providers' && request.method === 'GET') return send(response, 200, db.providers.filter(item => item.isVerified).map(item => providerSummary(item, db)));
    if (pathname === '/api/provider/profile' && request.method === 'PATCH') { if (user.role !== 'provider') return error(response, 403, 'Provider account required'); const value = await body(request); const provider = db.providers.find(item => item.userId === user.id); Object.assign(provider, { businessName: value.businessName?.trim() || provider.businessName, services: Array.isArray(value.services) ? value.services.slice(0, 8) : provider.services, serviceRadiusKm: Math.max(1, Math.min(100, Number(value.serviceRadiusKm) || provider.serviceRadiusKm)), availability: ['online', 'offline'].includes(value.availability) ? value.availability : provider.availability }); writeDb(db); return send(response, 200, provider); }
    if (pathname === '/api/requests' && request.method === 'POST') { if (user.role !== 'customer') return error(response, 403, 'Customer account required'); const value = await body(request); requireFields(value, ['issue', 'locationText', 'vehicleId']); const vehicle = db.vehicles.find(item => item.id === value.vehicleId && item.customerId === user.id); if (!vehicle) return error(response, 400, 'Select one of your vehicles'); const requestItem = { id: `RS-${new Date().getFullYear()}-${String(db.requests.length + 1).padStart(4, '0')}`, customerId: user.id, vehicleId: vehicle.id, issue: value.issue, locationText: value.locationText.trim(), location: value.location || null, description: String(value.description || '').trim().slice(0, 1000), status: 'searching', providerId: null, quoteNpr: Number(value.quoteNpr) || 1200, paymentStatus: 'unpaid', createdAt: now(), updatedAt: now(), tracking: [] }; db.requests.unshift(requestItem); notification(db, user.id, 'Request created', 'We are notifying verified nearby providers.'); writeDb(db); return send(response, 201, requestView(requestItem, db)); }
    if (pathname === '/api/requests' && request.method === 'GET') { const records = user.role === 'customer' ? db.requests.filter(item => item.customerId === user.id) : user.role === 'provider' ? db.requests.filter(item => !item.providerId || item.providerId === db.providers.find(provider => provider.userId === user.id)?.id) : db.requests; return send(response, 200, records.map(item => requestView(item, db))); }
    if (pathname.match(/^\/api\/requests\/[^/]+\/accept$/) && request.method === 'POST') { if (user.role !== 'provider') return error(response, 403, 'Provider account required'); const provider = db.providers.find(item => item.userId === user.id); if (!provider.isVerified || provider.availability !== 'online') return error(response, 403, 'A verified online provider account is required'); const requestItem = db.requests.find(item => item.id === pathname.split('/')[3]); if (!requestItem || requestItem.providerId) return error(response, 409, 'This request is no longer available'); requestItem.providerId = provider.id; requestItem.status = 'accepted'; requestItem.updatedAt = now(); requestItem.tracking.push({ latitude: provider.latitude, longitude: provider.longitude, at: now() }); notification(db, requestItem.customerId, 'Provider accepted your request', `${provider.businessName} is preparing to assist you.`); writeDb(db); return send(response, 200, requestView(requestItem, db)); }
    if (pathname.match(/^\/api\/requests\/[^/]+\/status$/) && request.method === 'PATCH') { const value = await body(request); const requestItem = db.requests.find(item => item.id === pathname.split('/')[3]); if (!requestItem) return error(response, 404, 'Request not found'); const allowed = ['accepted', 'en_route', 'arrived', 'in_progress', 'completed', 'cancelled']; if (!allowed.includes(value.status)) return error(response, 400, 'Invalid request status'); const provider = db.providers.find(item => item.id === requestItem.providerId); if (user.role !== 'admin' && (!provider || provider.userId !== user.id)) return error(response, 403, 'Only the assigned provider can update this request'); requestItem.status = value.status; requestItem.updatedAt = now(); if (value.location?.lat) requestItem.tracking.push({ latitude: value.location.lat, longitude: value.location.lng, at: now() }); if (value.status === 'completed') { requestItem.paymentStatus = 'due'; const invoice = { id: id('invoice'), requestId: requestItem.id, customerId: requestItem.customerId, providerId: requestItem.providerId, amountNpr: requestItem.quoteNpr, status: 'issued', createdAt: now() }; db.invoices.push(invoice); } notification(db, requestItem.customerId, 'Service update', `Your request is now ${value.status.replace('_', ' ')}.`); writeDb(db); return send(response, 200, requestView(requestItem, db)); }
    if (pathname.match(/^\/api\/requests\/[^/]+\/messages$/) && request.method === 'POST') { const value = await body(request); requireFields(value, ['text']); const requestItem = db.requests.find(item => item.id === pathname.split('/')[3]); if (!requestItem || (user.id !== requestItem.customerId && db.providers.find(provider => provider.id === requestItem.providerId)?.userId !== user.id)) return error(response, 403, 'You cannot message on this request'); const message = { id: id('message'), requestId: requestItem.id, senderId: user.id, text: value.text.trim().slice(0, 500), createdAt: now() }; db.messages.push(message); writeDb(db); return send(response, 201, message); }
    if (pathname === '/api/route' && request.method === 'POST') { const value = await body(request); return send(response, 200, routeEstimate(value.origin, value.destination)); }
    if (pathname === '/api/notifications' && request.method === 'GET') return send(response, 200, db.notifications.filter(item => item.userId === user.id).slice(0, 20));
    if (pathname === '/api/invoices' && request.method === 'GET') return send(response, 200, db.invoices.filter(item => user.role === 'admin' || item.customerId === user.id || db.providers.find(provider => provider.id === item.providerId)?.userId === user.id));
    if (pathname === '/api/reviews' && request.method === 'POST') { if (user.role !== 'customer') return error(response, 403, 'Customer account required'); const value = await body(request); const requestItem = db.requests.find(item => item.id === value.requestId && item.customerId === user.id && item.status === 'completed'); if (!requestItem) return error(response, 400, 'You can review completed requests only'); const rating = Number(value.rating); if (!Number.isInteger(rating) || rating < 1 || rating > 5) return error(response, 400, 'Rating must be 1 to 5'); if (db.reviews.some(item => item.requestId === requestItem.id)) return error(response, 409, 'A review already exists'); const review = { id: id('review'), requestId: requestItem.id, providerId: requestItem.providerId, customerId: user.id, rating, comment: String(value.comment || '').slice(0, 500), createdAt: now() }; db.reviews.push(review); const provider = db.providers.find(item => item.id === review.providerId); const ratings = db.reviews.filter(item => item.providerId === provider.id); provider.reviewCount = ratings.length; provider.rating = Number((ratings.reduce((total, item) => total + item.rating, 0) / ratings.length).toFixed(1)); writeDb(db); return send(response, 201, review); }
    if (pathname === '/api/admin/providers' && request.method === 'GET') { if (user.role !== 'admin') return error(response, 403, 'Admin account required'); return send(response, 200, db.providers.map(item => providerSummary(item, db))); }
    if (pathname.match(/^\/api\/admin\/providers\/[^/]+\/verify$/) && request.method === 'PATCH') { if (user.role !== 'admin') return error(response, 403, 'Admin account required'); const provider = db.providers.find(item => item.id === pathname.split('/')[4]); if (!provider) return error(response, 404, 'Provider not found'); const value = await body(request); provider.isVerified = Boolean(value.approved); provider.verificationStatus = provider.isVerified ? 'approved' : 'rejected'; notification(db, provider.userId, 'Verification updated', provider.isVerified ? 'Your provider profile is verified.' : 'Your verification was not approved.'); writeDb(db); return send(response, 200, provider); }
    return error(response, 404, 'Endpoint not found');
  } catch (cause) { return error(response, cause.message === 'Payload too large' ? 413 : 400, cause.message || 'Unexpected error'); }
});

function createSession(response, db, user) { const token = crypto.randomBytes(32).toString('hex'); db.sessions = db.sessions.filter(item => item.userId !== user.id); db.sessions.push({ userId: user.id, token, signature: crypto.createHmac('sha256', sessionSecret).update(token).digest('hex'), expiresAt: new Date(Date.now() + sessionTtl).toISOString() }); writeDb(db); send(response, 200, { user: safeUser(user), provider: db.providers.find(item => item.userId === user.id) || null }, { 'set-cookie': `roadsathi_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(sessionTtl / 1000)}` }); }
function serveStatic(pathname, response) { const file = pathname === '/' ? 'index.html' : pathname.slice(1); const resolved = path.resolve(root, file); if (!resolved.startsWith(root) || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) return response.writeHead(404).end('Not found'); const type = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css' }[path.extname(resolved)] || 'application/octet-stream'; response.writeHead(200, { 'content-type': `${type}; charset=utf-8`, 'x-content-type-options': 'nosniff' }); fs.createReadStream(resolved).pipe(response); }
server.listen(port, () => console.log(`RoadSathi is running at http://localhost:${port}`));
