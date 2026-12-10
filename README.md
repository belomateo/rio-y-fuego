# Río & Fuego · Gestión

Panel interno de inventario, ventas y facturación. Guarda productos, operaciones y números de factura en SQLite.

## Inicio

Requiere Node.js 24. No tiene dependencias de npm.

```sh
node server.js
```

Abrí `http://localhost:3000`. Para iniciar con un catálogo ficticio, elegí un archivo nuevo y activá el modo de demostración.

```sh
RIO_DEMO=1 RIO_DB=demo.db node server.js
```

`RIO_DEMO` solo carga los datos la primera vez que se usa el archivo. `RIO_DB` indica dónde guardar la base y `PORT` permite cambiar el puerto. El panel usa ARS y la zona horaria de Buenos Aires.

## Conexión a la tienda

Configurá `RIO_WEBHOOK_TOKEN` con un secreto conocido por el servidor de la tienda. El adaptador de la tienda debe mapear sus variantes a los SKU del panel y enviar las ventas confirmadas a `POST /api/web-orders` con `Content-Type: application/json` y `Authorization: Bearer <token>`. El ejemplo registra una unidad a $485.000,00 ARS. El campo `price` usa centavos de peso argentino por unidad.

```json
{
  "reference": "PED-1234",
  "customer": "Nombre del cliente",
  "items": [
    { "sku": "RF-001", "quantity": 1, "price": 48500000 }
  ]
}
```

- `201` confirma que se registró la venta y se descontó su stock.
- `200` con `duplicate: true` confirma que el mismo pedido ya se procesó.
- `409` indica stock insuficiente o que el pedido ya existe con datos diferentes.
- `404` indica que un SKU todavía debe cargarse o corregirse.

Con el mismo encabezado de autorización, `GET /api/web-stock` devuelve `items` con el `sku` y el `stock` actual. El servidor de la tienda puede consultar esa ruta para actualizar la disponibilidad publicada. El token se conserva en el servidor de la tienda.

El adaptador concreto requiere identificar la plataforma de la tienda y probar sus eventos de pago. Para habilitar operaciones reales, serví el panel detrás del control de acceso del comercio y usá HTTPS para el tráfico de la integración.

## Facturación

Desde **Facturación** podés registrar el número de una factura ya emitida y asociarlo a la venta. La emisión fiscal requiere conectar el sistema de facturación del comercio.
