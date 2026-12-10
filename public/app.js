const main = document.querySelector('#main');
const dialog = document.querySelector('#dialog');
const nav = document.querySelector('#nav');
const toast = document.querySelector('#toast');
const money = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 2, minimumFractionDigits: 0 });
const number = new Intl.NumberFormat('es-AR');
const date = new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Argentina/Buenos_Aires' });
const dayKey = new Intl.DateTimeFormat('en-CA', { dateStyle: 'short', timeZone: 'America/Argentina/Buenos_Aires' });
const weekday = new Intl.DateTimeFormat('es-AR', { weekday: 'short', timeZone: 'America/Argentina/Buenos_Aires' });

const routes = {
  resumen: { label: 'Resumen', icon: 'grid', draw: dashboard },
  inventario: { label: 'Inventario', icon: 'box', draw: inventory },
  ventas: { label: 'Ventas', icon: 'bag', draw: () => salesPage(false) },
  facturacion: { label: 'Facturación', icon: 'receipt', draw: () => salesPage(true) }
};
const filters = {
  inventario: { search: '', category: '', status: '' },
  ventas: { search: '', channel: '' },
  facturacion: { search: '', fiscal: '' }
};
let state;
let toastTimer;

const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[character]));
const icon = name => `<svg aria-hidden="true"><use href="/icons.svg#${name}"/></svg>`;
const cash = cents => money.format(cents / 100);
const total = sale => sale.items.reduce((sum, line) => sum + line.price * line.quantity, 0);
const orderId = sale => sale.reference ?? `#${String(sale.id).padStart(4, '0')}`;
const stockStatus = product => product.stock === 0 ? 'out' : product.stock <= product.minimum ? 'low' : 'ok';
const stockLabels = { out: 'Sin stock', low: 'Stock bajo', ok: 'En stock' };
const tile = (name, tone = '') => `<span class="tile-icon ${tone}">${icon(name)}</span>`;
const badge = (label, tone = '') => `<span class="status ${tone}">${escape(label)}</span>`;
const btn = (label, action, glyph, primary = false) =>
  `<button class="button${primary ? ' primary' : ''}" data-action="${action}">${glyph ? icon(glyph) : ''}${escape(label)}</button>`;
const iconButton = (action, label, glyph, value = '') =>
  `<button type="button" class="icon-button" data-action="${action}" data-value="${escape(value)}" title="${escape(label)}" aria-label="${escape(label)}">${icon(glyph)}</button>`;
const link = (label, route) => `<a class="link" href="#${route}">${escape(label)} ${icon('arrow')}</a>`;
const lowProducts = () => state.products.filter(product => stockStatus(product) !== 'ok').sort((a, b) => a.stock - b.stock);
const empty = text => `<p class="empty">${escape(text)}</p>`;

function route() {
  const name = location.hash.split('?')[0].slice(1);
  return Object.hasOwn(routes, name) ? name : 'resumen';
}

function pageHead(title, caption, actions) {
  return `<div class="page-head"><div><h1>${title}</h1><p class="subtitle">${caption}</p></div><div class="actions">${actions}</div></div>`;
}

function metric(label, value, detail, glyph, tone) {
  return `<article class="metric"><div class="metric-label"><span>${label}</span>${tile(glyph, tone)}</div>
    <strong>${escape(value)}</strong><p>${detail}</p></article>`;
}

function salesChart(days) {
  const data = days.map(day => {
    const figures = { web: 0, local: 0 };
    for (const sale of state.sales) {
      if (dayKey.format(new Date(sale.date)) === dayKey.format(day)) figures[sale.channel] += total(sale) / 100;
    }
    return figures;
  });
  const peak = Math.max(1, ...data.flatMap(day => [day.web, day.local]));
  const unit = 10 ** Math.floor(Math.log10(peak / 4));
  const ceiling = Math.ceil(peak / (4 * unit)) * 4 * unit;
  const formatAxis = value => value >= 1e6 ? `${number.format(value / 1e6)} M` : value >= 1000 ? `${number.format(value / 1000)}k` : number.format(value);
  return `<section class="panel chart-panel"><div class="panel-head"><div><h2>Actividad de ventas</h2><p class="subtitle">Importe vendido por canal</p></div><span class="period">${icon('calendar')} Últimos 7 días</span></div>
    <div class="chart" role="img" aria-label="${escape(days.map((day, index) => `${date.format(day)}, web ${cash(data[index].web * 100)}, local ${cash(data[index].local * 100)}`).join('. '))}">
      <div class="y-axis">${[1, .75, .5, .25, 0].map(ratio => `<span>${formatAxis(ceiling * ratio)}</span>`).join('')}</div>
      <div class="plot">${data.map(({ web, local }) => `<div class="bars" title="Web ${cash(web * 100)} · Local ${cash(local * 100)}">
        <i class="bar" style="height:${web / ceiling * 100}%"></i><i class="bar local" style="height:${local / ceiling * 100}%"></i></div>`).join('')}</div>
      <div class="days">${days.map(day => `<span>${weekday.format(day).replace('.', '')}</span>`).join('')}</div>
    </div><div class="legend"><span><i></i>Tienda web</span><span><i class="local"></i>Local</span></div></section>`;
}

function dashboard() {
  const days = Array.from({ length: 7 }, (_, index) => new Date(Date.now() - (6 - index) * 86400000));
  const firstDay = dayKey.format(days[0]);
  const weeklySales = state.sales.filter(sale => dayKey.format(new Date(sale.date)) >= firstDay);
  const low = lowProducts();
  const out = low.filter(product => product.stock === 0).length;
  return `${pageHead('Resumen', 'Stock, ventas y facturación de Río & Fuego.', btn('Nueva venta', 'new-sale', 'plus', true))}
    <section class="metrics" aria-label="Indicadores de la tienda">
      ${metric('Productos', number.format(state.products.length), 'En el catálogo', 'box')}
      ${metric('Unidades en stock', number.format(state.products.reduce((sum, p) => sum + p.stock, 0)), 'Disponibles para la venta', 'layers', 'blue')}
      ${metric('Productos por reponer', number.format(low.length), `${number.format(out)} sin stock`, 'alert', 'warm')}
      ${metric('Ventas de la semana', cash(weeklySales.reduce((sum, sale) => sum + total(sale), 0)), `${weeklySales.length} operaciones en 7 días`, 'trend')}
    </section>
    <div class="overview">
      ${salesChart(days)}
      <section class="panel low-panel"><div class="panel-head"><div><h2>Para reponer</h2><p class="subtitle">Productos que alcanzaron su mínimo</p></div>${tile('alert', 'warm')}</div>
        ${low.length ? `<ul class="low-list">${low.slice(0, 3).map(product => `<li>${tile('box')}<span class="low-info"><strong>${escape(product.name)}</strong><small>${escape(product.sku)} · Mínimo ${product.minimum}</small></span>
            ${badge(product.stock === 0 ? 'Sin stock' : `${product.stock} u.`, stockStatus(product))}</li>`).join('')}</ul>` : empty('Todos los productos están por encima de su mínimo.')}
        ${link('Ver productos por reponer', 'inventario?estado=reponer')}
      </section>
    </div>
    <section class="panel table-panel"><div class="panel-head"><div><h2>Movimientos recientes</h2><p class="subtitle">Últimas ventas que descontaron stock</p></div>${link('Ver ventas', 'ventas')}</div>
      ${salesTable(state.sales.slice(0, 4), false)}</section>`;
}

function categories() {
  return [...new Set(state.products.map(product => product.category))].sort((a, b) => a.localeCompare(b, 'es'));
}

function options(values, selected) {
  return values.map(([value, label]) => `<option value="${escape(value)}"${selected === value ? ' selected' : ''}>${escape(label)}</option>`).join('');
}

function searchField(value, label) {
  return `<label class="search">${icon('search')}<input data-filter="search" type="search" aria-label="${label}" placeholder="${label}" value="${escape(value)}"></label>`;
}

function selectFilter(field, label, values, current) {
  return `<label><select data-filter="${field}" aria-label="${label}">${options(values, current)}</select></label>`;
}

function inventory() {
  const filter = filters.inventario;
  return `${pageHead('Inventario', 'Consultá y actualizá el stock por producto.', btn('Nuevo producto', 'new-product', 'plus', true))}
    <section class="panel table-panel"><div class="panel-head"><h2>Productos</h2></div>
      <div class="filters">${searchField(filter.search, 'Buscar nombre o SKU')}
        ${selectFilter('category', 'Categoría', [['', 'Todas las categorías'], ...categories().map(category => [category, category])], filter.category)}
        ${selectFilter('status', 'Estado del stock', [['', 'Todos los estados'], ['reponer', 'Para reponer'], ...Object.entries(stockLabels)], filter.status)}
      </div>
      <div id="rows">${filteredInventory()}</div>
    </section>`;
}

function matches(query, ...values) {
  const normalize = value => String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  return values.some(value => normalize(value).includes(normalize(query.trim())));
}

function recordTable(columns, rows) {
  return `<div class="table-scroll"><table class="record-table" role="table">
    <thead role="rowgroup"><tr role="row">${columns.map(label => `<th scope="col" role="columnheader">${label}</th>`).join('')}</tr></thead>
    <tbody role="rowgroup">${rows.join('')}</tbody></table></div>`;
}

function recordCell(content, { label = '', className = '' } = {}) {
  const heading = label ? `<span class="cell-label" aria-hidden="true">${label}</span>` : '';
  return `<td role="cell"${className ? ` class="${className}"` : ''}>${heading}${content}</td>`;
}

function filteredInventory() {
  const f = filters.inventario;
  const products = state.products.filter(product => {
    const status = stockStatus(product);
    return matches(f.search, product.name, product.sku) && (!f.category || product.category === f.category) &&
      (!f.status || f.status === status || (f.status === 'reponer' && status !== 'ok'));
  });
  if (!products.length) return empty(f.search || f.category || f.status ? 'No hay productos con esos filtros.' : 'Agregá un producto para empezar.');
  return recordTable(['Producto', 'Categoría', 'Precio', 'Stock', 'Mínimo', 'Estado', 'Acciones'], products.map(product => {
    const status = stockStatus(product);
    const identity = `<div class="product">${tile('box')}<span><strong>${escape(product.name)}</strong><small>${escape(product.sku)}</small></span></div>`;
    return `<tr role="row">
      ${recordCell(identity, { className: 'record-title' })}
      ${recordCell(escape(product.category), { label: 'Categoría' })}
      ${recordCell(cash(product.price), { label: 'Precio' })}
      ${recordCell(`<strong>${number.format(product.stock)}</strong>`, { label: 'Stock' })}
      ${recordCell(number.format(product.minimum), { label: 'Mínimo' })}
      ${recordCell(badge(stockLabels[status], status), { className: 'record-status' })}
      ${recordCell(iconButton('edit-product', 'Editar ' + product.name, 'edit', product.sku), { className: 'record-action' })}
    </tr>`;
  }));
}

function salesPage(billing) {
  const filter = filters[billing ? 'facturacion' : 'ventas'];
  const actions = billing ? '' : `${state.demo ? btn('Simular venta web', 'web-sale', 'web') : ''}${btn('Nueva venta', 'new-sale', 'plus', true)}`;
  return `${pageHead(billing ? 'Facturación' : 'Ventas', billing ? 'Registrá y consultá las facturas asociadas a tus ventas.' : 'Revisá los pedidos de la tienda web y las ventas del local.', actions)}
    <section class="panel table-panel"><div class="panel-head"><h2>${billing ? 'Facturas por venta' : 'Historial de ventas'}</h2></div>
      <div class="filters">${searchField(filter.search, billing ? 'Buscar cliente, pedido o factura' : 'Buscar cliente o pedido')}
        ${billing ? selectFilter('fiscal', 'Estado de facturación', [['', 'Cualquier estado'], ['issued', 'Registradas'], ['pending', 'Pendientes']], filter.fiscal)
          : selectFilter('channel', 'Canal', [['', 'Todos los canales'], ['web', 'Tienda web'], ['local', 'Local']], filter.channel)}
      </div><div id="rows">${filteredSales(billing)}</div>
    </section>`;
}

function filteredSales(billing) {
  const f = filters[billing ? 'facturacion' : 'ventas'];
  return salesTable(state.sales.filter(sale => matches(f.search, sale.customer, orderId(sale), billing ? sale.fiscal : '') &&
    (!f.channel || sale.channel === f.channel) && (!f.fiscal || (f.fiscal === 'issued') === Boolean(sale.fiscal))), billing);
}

function salesTable(sales, billing) {
  if (!sales.length) return empty(billing ? 'No hay facturas ni ventas pendientes con esos filtros.' : 'No hay ventas para mostrar.');
  const columns = ['Pedido', 'Cliente', 'Canal', 'Fecha', 'Total', ...(billing ? ['Factura'] : []), 'Acciones'];
  return recordTable(columns, sales.map(sale => {
    const web = sale.channel === 'web';
    const action = `<button class="button" data-action="${billing ? 'invoice' : 'sale-detail'}" data-value="${sale.id}">${billing ? (sale.fiscal ? 'Editar' : 'Registrar') : 'Ver detalle'}</button>`;
    return `<tr role="row">
      ${recordCell(`<strong>${escape(orderId(sale))}</strong>`, { className: 'sale-id' })}
      ${recordCell(escape(sale.customer), { className: 'record-title sale-customer' })}
      ${recordCell(badge(web ? 'Tienda web' : 'Local', web ? '' : 'neutral'), { className: 'sale-channel' })}
      ${recordCell(date.format(new Date(sale.date)), { label: 'Fecha' })}
      ${recordCell(`<strong>${cash(total(sale))}</strong>`, { label: 'Total' })}
      ${billing ? recordCell(sale.fiscal ? escape(sale.fiscal) : badge('Pendiente', 'low'), { label: 'Factura' }) : ''}
      ${recordCell(action, { className: 'record-action' })}
    </tr>`;
  }));
}

async function api(path, method = 'GET', body) {
  const response = await fetch(path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'No se pudo completar la operación.');
  return result;
}

function render() {
  const current = route();
  document.querySelector('#crumb').textContent = routes[current].label;
  document.querySelector('#demo').hidden = !state.demo;
  nav.innerHTML = Object.entries(routes).map(([key, item]) => `<a href="#${key}" aria-label="${item.label}"${key === current ? ' aria-current="page"' : ''}>${icon(item.icon)}<span class="nav-label">${item.label}</span></a>`).join('');
  main.innerHTML = routes[current].draw();
}

async function refresh(force = false) {
  const next = await api('/api/state');
  if (!force && JSON.stringify(next) === JSON.stringify(state)) return;
  state = next;
  const active = document.activeElement;
  const field = active?.dataset.filter;
  const start = active?.selectionStart;
  render();
  if (field) {
    const replacement = main.querySelector(`[data-filter="${field}"]`);
    replacement?.focus();
    if (typeof start === 'number') replacement?.setSelectionRange(start, start);
  }
}

function notice(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, 4500);
}

function modal(title, content) {
  dialog.innerHTML = `<div class="modal-body"><div class="panel-head"><h2 id="dialog-title">${title}</h2>
    ${iconButton('close', 'Cerrar', 'close')}</div>${content}</div>`;
  if (!dialog.open) dialog.showModal();
  const firstField = dialog.querySelector('input, select') ?? dialog.querySelector('[data-action="close"]');
  firstField?.focus();
}

function formFooter(label, extra = '') {
  return `<p class="form-error" role="alert" hidden></p><div class="modal-footer">${extra}<button class="button primary" type="submit">${label}</button></div>`;
}

function input(label, name, value = '', extra = '') {
  return `<label>${label}<input name="${name}" value="${escape(value)}" required ${extra}></label>`;
}

function productForm(product) {
  modal(product ? 'Editar producto' : 'Nuevo producto', `<form data-form="product" data-sku="${escape(product?.sku)}" data-stock="${product?.stock ?? 0}">
    <div class="modal-row">${input('SKU', 'sku', product?.sku, product ? 'readonly' : 'maxlength="40"')}${input('Categoría', 'category', product?.category, 'maxlength="40" list="categories"')}</div>
    <datalist id="categories">${options(categories().map(category => [category, category]))}</datalist>
    ${input('Nombre', 'name', product?.name, 'maxlength="100"')}
    ${input('Precio en ARS', 'price', product ? product.price / 100 : '', 'type="number" min="0" max="999999999.99" step=".01"')}
    <div class="modal-row">${input('Stock disponible', 'stock', product?.stock ?? 0, 'type="number" min="0" max="999999"')}${input('Stock mínimo', 'minimum', product?.minimum ?? 0, 'type="number" min="0" max="999999"')}</div>
    ${formFooter('Guardar producto')}</form>`);
}

function saleRow() {
  return `<div class="line-row"><label>Producto<select name="sku" aria-label="Producto" required>${options([['', 'Seleccioná un producto'], ...state.products.map(product => [product.sku, `${product.name} · ${product.stock} u.`])], '')}</select></label>
    ${input('Cantidad', 'quantity', 1, 'type="number" min="1" max="999999"')}${iconButton('remove-line', 'Quitar producto', 'close')}</div>`;
}

function saleForm(web) {
  if (!state.products.length) {
    modal('Agregá un producto', `<p class="summary-text">Para registrar una venta hace falta un producto en el inventario.</p>${btn('Nuevo producto', 'new-product', 'plus', true)}`);
    return;
  }
  modal(web ? 'Simular venta web' : 'Nueva venta', `<form data-form="${web ? 'web' : 'sale'}">
    ${web ? `<p class="summary-text">La simulación descuenta unidades del inventario de ejemplo.</p>${input('Número de pedido web', 'reference', 'WEB-' + Date.now().toString().slice(-8), 'maxlength="100"')}` : ''}
    ${input('Cliente', 'customer', '', 'maxlength="100"')}
    <div class="fieldset" id="items">${saleRow()}</div>
    <div><button class="button" type="button" data-action="add-line">${icon('plus')} Agregar producto</button></div>
    <p id="sale-total" class="total-row">Total ${cash(0)}</p>
    ${formFooter(web ? 'Simular y descontar stock' : 'Registrar y descontar stock')}</form>`);
  updateSaleTotal();
}

function saleItems(form) {
  return [...form.querySelectorAll('.line-row')].map(row => ({
    sku: row.querySelector('[name="sku"]').value,
    quantity: Number(row.querySelector('[name="quantity"]').value)
  }));
}

function updateSaleTotal() {
  const form = dialog.querySelector('form[data-form="sale"], form[data-form="web"]');
  const sum = saleItems(form).reduce((subtotal, item) => subtotal +
    (state.products.find(product => product.sku === item.sku)?.price ?? 0) * item.quantity, 0);
  form.querySelector('#sale-total').textContent = 'Total ' + cash(sum);
  const remove = form.querySelectorAll('[data-action="remove-line"]');
  for (const button of remove) button.disabled = remove.length === 1;
}

function saleDetail(sale) {
  modal('Pedido ' + escape(orderId(sale)), `<p class="summary-text">${escape(sale.customer)} · ${date.format(new Date(sale.date))} · ${sale.channel === 'web' ? 'Tienda web' : 'Local'}</p>
    <div class="table-scroll"><table><thead><tr><th>Producto</th><th>Cantidad</th><th>Subtotal</th></tr></thead>
    <tbody>${sale.items.map(item => `<tr><td>${escape(item.name)}</td><td>${number.format(item.quantity)}</td><td>${cash(item.price * item.quantity)}</td></tr>`).join('')}</tbody></table></div>
    <p class="total-row">Total ${cash(total(sale))}</p>`);
}

function invoiceForm(sale) {
  modal(sale.fiscal ? 'Editar número de factura' : 'Registrar factura', `<form data-form="invoice" data-id="${sale.id}">
    <p class="summary-text">${escape(orderId(sale))} · ${escape(sale.customer)} · ${cash(total(sale))}</p>
    ${input('Número de factura emitida', 'fiscal', sale.fiscal, 'maxlength="60" placeholder="0001-00000000"')}
    ${formFooter('Guardar factura')}</form>`);
}

main.addEventListener('input', event => {
  const field = event.target.dataset.filter;
  if (!field) return;
  const view = route();
  filters[view][field] = event.target.value;
  document.querySelector('#rows').innerHTML = view === 'inventario' ? filteredInventory() : filteredSales(view === 'facturacion');
});

document.addEventListener('click', event => {
  const button = event.target.closest('[data-action]');
  if (!button) return;
  const { action, value } = button.dataset;
  switch (action) {
    case 'new-product': productForm(); break;
    case 'edit-product': productForm(state.products.find(product => product.sku === value)); break;
    case 'new-sale': saleForm(false); break;
    case 'web-sale': saleForm(true); break;
    case 'sale-detail': saleDetail(state.sales.find(sale => sale.id === Number(value))); break;
    case 'invoice': invoiceForm(state.sales.find(sale => sale.id === Number(value))); break;
    case 'close': dialog.close(); break;
    case 'add-line': dialog.querySelector('#items').insertAdjacentHTML('beforeend', saleRow()); updateSaleTotal(); break;
    case 'remove-line': button.closest('.line-row').remove(); updateSaleTotal(); break;
  }
});

dialog.addEventListener('input', event => {
  if (event.target.closest('.line-row')) updateSaleTotal();
});

dialog.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  const fields = Object.fromEntries(new FormData(form));
  const submit = form.querySelector('[type="submit"]');
  const error = form.querySelector('.form-error');
  submit.disabled = true;
  error.hidden = true;
  let message;
  try {
    if (form.dataset.form === 'product') {
      const sku = form.dataset.sku;
      const body = { ...fields, price: Math.round(Number(fields.price) * 100), stock: Number(fields.stock), minimum: Number(fields.minimum), originalStock: Number(form.dataset.stock) };
      await api(sku ? '/api/products/' + encodeURIComponent(sku) : '/api/products', sku ? 'PUT' : 'POST', body);
      message = 'Producto guardado.';
    } else if (form.dataset.form === 'invoice') {
      await api(`/api/sales/${form.dataset.id}/invoice`, 'PUT', fields);
      message = 'Factura registrada.';
    } else {
      const web = form.dataset.form === 'web';
      const items = saleItems(form);
      if (web) for (const item of items) item.price = state.products.find(product => product.sku === item.sku)?.price;
      const result = await api(web ? '/api/demo-web-order' : '/api/sales', 'POST', { customer: fields.customer, reference: fields.reference, items });
      message = result.duplicate ? 'El pedido ya estaba registrado.' : 'Venta registrada y stock actualizado.';
    }
  } catch (failure) {
    error.textContent = failure.message;
    error.hidden = false;
    submit.disabled = false;
    return;
  }
  dialog.close();
  notice(message);
  try { await refresh(true); } catch { notice(message + ' Recargá para ver los cambios.'); }
});

function applyRoute() {
  const [, query] = location.hash.split('?');
  if (route() === 'inventario') {
    const status = new URLSearchParams(query).get('estado');
    if (status) filters.inventario.status = status;
  }
  if (state) render();
}

window.addEventListener('hashchange', () => {
  applyRoute();
  window.scrollTo(0, 0);
});
applyRoute();
refresh(true).catch(error => { main.innerHTML = empty(error.message); });
setInterval(() => { if (!dialog.open) refresh().catch(() => {}); }, 12000);
