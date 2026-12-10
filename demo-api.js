'use strict';

(() => {
  const storageKey = 'rio-y-fuego:demo:v1';
  const initialData = fetch('./demo-data.json').then(response => {
    if (!response.ok) throw new Error('No se pudieron cargar los datos de ejemplo.');
    return response.json();
  });

  async function getState() {
    const stored = localStorage.getItem(storageKey);
    if (stored) return JSON.parse(stored);
    const state = await initialData;
    const latest = Math.max(...state.sales.map(sale => Date.parse(sale.date)));
    const shift = Date.now() - latest;
    const initial = {
      ...state,
      sales: state.sales.map(sale => ({ ...sale, date: new Date(Date.parse(sale.date) + shift).toISOString() }))
    };
    localStorage.setItem(storageKey, JSON.stringify(initial));
    return initial;
  }

  function productValues(body) {
    if (!body.name.trim() || !body.category.trim()) throw new Error('Ingresá un nombre y una categoría.');
    return {
      name: body.name.trim(), category: body.category.trim(),
      price: body.price, stock: body.stock, minimum: body.minimum
    };
  }

  function saveSale(state, body, web) {
    const customer = body.customer.trim();
    const reference = web ? body.reference.trim() : null;
    if (!customer || (web && !reference)) throw new Error('Completá los datos del pedido.');
    if (new Set(body.items.map(item => item.sku)).size !== body.items.length) {
      throw new Error('Agregá cada SKU una sola vez.');
    }
    const existing = web && state.sales.find(sale => sale.channel === 'web' && sale.reference === reference);
    if (existing) {
      const same = existing.customer === customer && existing.items.length === body.items.length &&
        existing.items.every(line => body.items.some(item => item.sku === line.sku && item.quantity === line.quantity && item.price === line.price));
      if (!same) throw new Error('El pedido ya está registrado con datos diferentes.');
      return { id: existing.id, duplicate: true };
    }
    const items = body.items.map(item => {
      const product = state.products.find(entry => entry.sku === item.sku);
      if (!product) throw new Error('El producto seleccionado no existe.');
      if (!Number.isSafeInteger(item.quantity) || item.quantity < 1) throw new Error('Ingresá una cantidad válida.');
      if (product.stock < item.quantity) throw new Error(`Stock insuficiente para ${product.name}. Disponibles: ${product.stock}.`);
      product.stock -= item.quantity;
      return { sku: product.sku, name: product.name, quantity: item.quantity, price: web ? item.price : product.price };
    });
    const id = Math.max(0, ...state.sales.map(sale => sale.id)) + 1;
    state.sales.unshift({ id, channel: web ? 'web' : 'local', reference, customer, date: new Date().toISOString(), fiscal: null, items });
    return { id, duplicate: false };
  }

  function update(state, path, method, body) {
    if (method === 'POST' && path === '/api/products') {
      const sku = body.sku.trim();
      if (!sku) throw new Error('Ingresá un SKU.');
      if (state.products.some(product => product.sku === sku)) throw new Error('Ese SKU ya existe.');
      state.products.push({ sku, ...productValues(body) });
      state.products.sort((a, b) => a.sku.localeCompare(b.sku));
      return { sku };
    }
    if (method === 'PUT' && path.startsWith('/api/products/')) {
      const sku = decodeURIComponent(path.slice('/api/products/'.length));
      const product = state.products.find(entry => entry.sku === sku);
      if (!product) throw new Error('Producto no encontrado.');
      if (product.stock !== body.originalStock) throw new Error('El stock cambió. Volvé a abrir el producto para ver el saldo actual.');
      Object.assign(product, productValues(body));
      return { sku };
    }
    if (method === 'POST' && (path === '/api/sales' || path === '/api/demo-web-order')) {
      return saveSale(state, body, path === '/api/demo-web-order');
    }
    const invoice = path.match(/^\/api\/sales\/(\d+)\/invoice$/);
    if (method === 'PUT' && invoice) {
      const sale = state.sales.find(entry => entry.id === Number(invoice[1]));
      if (!sale) throw new Error('Venta no encontrada.');
      const fiscal = body.fiscal.trim();
      if (!fiscal) throw new Error('Ingresá el número de factura.');
      sale.fiscal = fiscal;
      return { fiscal };
    }
    throw new Error('Operación no disponible en la demo.');
  }

  window.rioDemoRequest = async (path, method, body) => {
    const state = await getState();
    if (path === '/api/state' && method === 'GET') return state;
    const result = update(state, path, method, body);
    localStorage.setItem(storageKey, JSON.stringify(state));
    return result;
  };
})();
