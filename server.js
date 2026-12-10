const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const db = new DatabaseSync(process.env.RIO_DB || path.join(__dirname, 'inventario.db'));
db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS products (
    sku TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL,
    price INTEGER NOT NULL CHECK(price >= 0), stock INTEGER NOT NULL CHECK(stock >= 0),
    minimum INTEGER NOT NULL CHECK(minimum >= 0)
  );
  CREATE TABLE IF NOT EXISTS sales (
    id INTEGER PRIMARY KEY, channel TEXT NOT NULL CHECK(channel IN ('local','web')),
    reference TEXT, customer TEXT NOT NULL, date TEXT NOT NULL, fiscal TEXT,
    UNIQUE(channel, reference)
  );
  CREATE TABLE IF NOT EXISTS lines (
    sale_id INTEGER NOT NULL REFERENCES sales(id), sku TEXT NOT NULL REFERENCES products(sku),
    name TEXT NOT NULL, quantity INTEGER NOT NULL CHECK(quantity > 0), price INTEGER NOT NULL,
    PRIMARY KEY(sale_id, sku)
  );
  CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY);
`);

function transaction(callback) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = callback();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function invalid(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}

function str(value, label, maximum = 100) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > maximum) {
    invalid(`Ingresá un valor válido para ${label}.`);
  }
  return value.trim();
}

function integer(value, label, min = 0, max = 100000000) {
  if (!Number.isSafeInteger(value) || value < min || value > max) invalid(`Revisá el valor de ${label}.`);
  return value;
}

function productValues(body) {
  return [
    str(body.name, 'el nombre'), str(body.category, 'la categoría', 40),
    integer(body.price, 'el precio', 0, 99999999999),
    integer(body.stock, 'el stock', 0, 999999), integer(body.minimum, 'el stock mínimo', 0, 999999)
  ];
}

const insertProduct = db.prepare('INSERT INTO products (sku, name, category, price, stock, minimum) VALUES (?, ?, ?, ?, ?, ?)');
const getProduct = db.prepare('SELECT * FROM products WHERE sku = ?');
const insertSale = db.prepare('INSERT INTO sales (channel, reference, customer, date) VALUES (?, ?, ?, ?)');
const insertLine = db.prepare('INSERT INTO lines (sale_id, sku, name, quantity, price) VALUES (?, ?, ?, ?, ?)');
const getLines = db.prepare('SELECT sku, name, quantity, price FROM lines WHERE sale_id = ? ORDER BY sku');

function saveSale(body, channel) {
  const customer = str(body.customer, 'el cliente');
  const reference = channel === 'web' ? str(body.reference, 'el número de pedido') : null;
  if (!Array.isArray(body.items) || body.items.length === 0 || body.items.length > 100) {
    invalid('Agregá entre 1 y 100 productos.');
  }
  const items = new Map();
  for (const raw of body.items) {
    const sku = str(raw?.sku, 'el SKU', 40);
    const quantity = integer(raw?.quantity, 'la cantidad', 1, 999999);
    const price = channel === 'web' ? integer(raw.price, 'el precio cobrado', 0, 99999999999) : null;
    if (items.has(sku)) invalid(`El SKU ${sku} aparece más de una vez.`);
    items.set(sku, { quantity, price });
  }
  return transaction(() => {
    const existing = reference && db.prepare('SELECT id, customer FROM sales WHERE channel = ? AND reference = ?').get(channel, reference);
    if (existing) {
      const oldLines = getLines.all(existing.id);
      const same = existing.customer === customer && oldLines.length === items.size &&
        oldLines.every(line => items.get(line.sku)?.quantity === line.quantity && items.get(line.sku)?.price === line.price);
      if (!same) invalid('El pedido ya está registrado con datos diferentes.', 409);
      return { id: existing.id, duplicate: true };
    }
    const lines = Array.from(items, ([sku, item]) => {
      const product = getProduct.get(sku);
      if (!product) invalid(`El SKU ${sku} no existe.`, 404);
      if (product.stock < item.quantity) invalid(`Stock insuficiente para ${product.name}. Disponibles: ${product.stock}.`, 409);
      return { ...item, sku, name: product.name, price: item.price ?? product.price };
    });
    const total = lines.reduce((sum, line) => sum + line.price * line.quantity, 0);
    if (!Number.isSafeInteger(total)) invalid('El total de la venta supera el máximo admitido.');
    const { lastInsertRowid: id } = insertSale.run(channel, reference, customer, new Date().toISOString());
    const decrement = db.prepare('UPDATE products SET stock = stock - ? WHERE sku = ?');
    for (const line of lines) {
      decrement.run(line.quantity, line.sku);
      insertLine.run(id, line.sku, line.name, line.quantity, line.price);
    }
    return { id, duplicate: false };
  });
}

if (!db.prepare("SELECT name FROM settings WHERE name = 'initialized'").get()) {
  transaction(() => {
    if (process.env.RIO_DEMO === '1') {
      const products = [
        ['RF-001', 'Mesa de comedor Roble', 'Mesas', 48500000, 12, 4],
        ['RF-002', 'Banco Patagonia', 'Bancos', 12900000, 3, 4],
        ['RF-003', 'Rack de TV Lenga', 'Racks', 27900000, 8, 3],
        ['RF-004', 'Mesa ratona Nativa', 'Mesas', 18500000, 0, 3],
        ['RF-005', 'Biblioteca Andina', 'Bibliotecas', 34500000, 6, 3],
        ['RF-006', 'Silla de madera Sur', 'Sillas', 9700000, 24, 6],
        ['RF-007', 'Consola de entrada Olmo', 'Consolas', 21200000, 2, 4],
        ['RF-008', 'Banco de comedor Algarrobo', 'Bancos', 16900000, 7, 3]
      ];
      for (const product of products) insertProduct.run(...product);
      const history = [
        [6, 5, 2, 'local', 'Julia Fernández'], [5, 2, 1, 'web', 'Martín Suárez'],
        [4, 1, 2, 'web', 'Camila González'], [3, 0, 1, 'local', 'Lucía Díaz'],
        [2, 3, 2, 'web', 'Valentina Ruiz'], [2, 5, 2, 'local', 'Nicolás Pérez'],
        [1, 4, 1, 'web', 'Joaquín Romero'], [0, 0, 1, 'web', 'Sofía Martínez'],
        [0, 5, 2, 'local', 'Paula Torres']
      ];
      for (const [index, [days, productIndex, quantity, channel, customer]] of history.entries()) {
        const date = new Date(Date.now() - days * 86400000);
        const [sku, name, , price] = products[productIndex];
        const { lastInsertRowid: id } = insertSale.run(channel, channel === 'web' ? `WEB-${801 + index}` : null, customer, date.toISOString());
        insertLine.run(id, sku, name, quantity, price);
        if (index < 6) db.prepare('UPDATE sales SET fiscal = ? WHERE id = ?').run(`0001-${String(51 + index).padStart(8, '0')}`, id);
      }
      db.prepare("INSERT INTO settings VALUES ('demo')").run();
    }
    db.prepare("INSERT INTO settings VALUES ('initialized')").run();
  });
}

const demo = Boolean(db.prepare("SELECT name FROM settings WHERE name = 'demo'").get());
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/styles.css', ['styles.css', 'text/css; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/marca.jpg', ['marca.jpg', 'image/jpeg']],
  ['/icons.svg', ['icons.svg', 'image/svg+xml']]
]);

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

async function readBody(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    invalid('Enviá la solicitud como application/json.', 415);
  }
  const buffers = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 128000) invalid('La solicitud supera el tamaño permitido.', 413);
    buffers.push(chunk);
  }
  let value;
  try { value = JSON.parse(Buffer.concat(buffers).toString('utf8')); } catch { invalid('Enviá un objeto JSON válido.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid('Enviá un objeto JSON válido.');
  return value;
}

const server = http.createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (req.method === 'GET' && assets.has(pathname)) {
      const [file, contentType] = assets.get(pathname);
      res.writeHead(200, { 'Content-Type': contentType, 'X-Content-Type-Options': 'nosniff' });
      return res.end(fs.readFileSync(path.join(__dirname, 'public', file)));
    }
    if (req.method === 'GET' && pathname === '/api/state') {
      const sales = db.prepare('SELECT * FROM sales ORDER BY date DESC, id DESC').all()
        .map(sale => ({ ...sale, items: getLines.all(sale.id) }));
      return send(res, 200, { demo, products: db.prepare('SELECT * FROM products ORDER BY sku').all(), sales });
    }
    if (req.method === 'POST' && pathname === '/api/products') {
      const body = await readBody(req);
      const sku = str(body.sku, 'el SKU', 40);
      if (getProduct.get(sku)) invalid('Ese SKU ya existe.', 409);
      insertProduct.run(sku, ...productValues(body));
      return send(res, 201, { sku });
    }
    if (req.method === 'PUT' && pathname.startsWith('/api/products/')) {
      const sku = decodeURIComponent(pathname.slice('/api/products/'.length));
      const body = await readBody(req);
      if (!getProduct.get(sku)) invalid('Producto no encontrado.', 404);
      const originalStock = integer(body.originalStock, 'el stock anterior', 0, 999999);
      const result = db.prepare('UPDATE products SET name = ?, category = ?, price = ?, stock = ?, minimum = ? WHERE sku = ? AND stock = ?')
        .run(...productValues(body), sku, originalStock);
      if (result.changes === 0) invalid('El stock cambió mientras editabas. Volvé a abrir el producto para ver el saldo actual.', 409);
      return send(res, 200, { sku });
    }
    if (req.method === 'POST' && pathname === '/api/sales') {
      return send(res, 201, saveSale(await readBody(req), 'local'));
    }
    const orderWebhook = req.method === 'POST' && pathname === '/api/web-orders';
    const webStock = req.method === 'GET' && pathname === '/api/web-stock';
    if (orderWebhook || webStock) {
      if (!process.env.RIO_WEBHOOK_TOKEN) invalid('La integración web todavía no está configurada.', 503);
      if (req.headers.authorization !== `Bearer ${process.env.RIO_WEBHOOK_TOKEN}`) invalid('Credenciales inválidas.', 401);
      if (webStock) {
        const items = db.prepare('SELECT sku, stock FROM products ORDER BY sku').all();
        return send(res, 200, { items });
      }
      const result = saveSale(await readBody(req), 'web');
      return send(res, result.duplicate ? 200 : 201, result);
    }
    if (req.method === 'POST' && pathname === '/api/demo-web-order' && demo) {
      const result = saveSale(await readBody(req), 'web');
      return send(res, result.duplicate ? 200 : 201, result);
    }
    const invoice = pathname.match(/^\/api\/sales\/(\d+)\/invoice$/);
    if (req.method === 'PUT' && invoice) {
      const body = await readBody(req);
      const fiscal = str(body.fiscal, 'el número de factura', 60);
      const result = db.prepare('UPDATE sales SET fiscal = ? WHERE id = ?').run(fiscal, Number(invoice[1]));
      if (!result.changes) invalid('Venta no encontrada.', 404);
      return send(res, 200, { fiscal });
    }
    invalid('Ruta inexistente.', 404);
  } catch (error) {
    if (!error.status) console.error(error);
    if (!res.headersSent) send(res, error.status || 500, { error: error.status ? error.message : 'Ocurrió un error al guardar.' });
  }
});

server.listen(Number(process.env.PORT || 3000), '0.0.0.0');
