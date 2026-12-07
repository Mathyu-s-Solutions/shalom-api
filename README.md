# shalom-api: la API de Shalom para Node.js y TypeScript

[![npm](https://img.shields.io/npm/v/shalom-api.svg)](https://www.npmjs.com/package/shalom-api)
[![licencia MIT](https://img.shields.io/badge/licencia-MIT-blue.svg)](./LICENSE)

Cliente de la **[API de Shalom de Mathyu's APIs](https://shalom.mathyusolutions.com/)** para conectar tu tienda online o tu sistema con Shalom: rastreo de guías, las más de 550 agencias de Shalom, cotización terrestre y aérea, creación de guías con tu cuenta de Shalom Pro y avisos por webhook cuando un envío cambia de estado.

- Sin dependencias: usa el `fetch` de Node 20+, Bun, Deno o el navegador.
- Tipado completo en TypeScript; funciona con `import` y con `require`.
- Reintenta solo ante `429` y `503` respetando `Retry-After`, y nunca repite la creación de una guía.

> No es un producto oficial de Shalom Empresarial S.A.C. ni está afiliado a ella. Es el cliente de la API que publica [Mathyu's Solutions](https://mathyusolutions.com) en [shalom.mathyusolutions.com](https://shalom.mathyusolutions.com/).

## Instalación

```bash
npm install shalom-api
```

Necesitas una API key: créala gratis en [shalom.mathyusolutions.com](https://shalom.mathyusolutions.com/pricing) (el plan de prueba trae 20 consultas al mes y las agencias no consumen cuota).

## Rastrear una guía de Shalom

```ts
import { Shalom } from 'shalom-api';

const shalom = new Shalom({ apiKey: process.env.MATHYU_API_KEY });

const envio = await shalom.track({ orderNumber: '12345678', orderCode: 'AB12' });
console.log(envio.status); // 'IN_TRANSIT', 'DELIVERED', ...
console.log(envio.events.at(-1)); // { status, description, location, at }
```

`orderNumber` es el número de orden de la guía y `orderCode` su clave de 4 caracteres. El estado llega normalizado (`REGISTERED`, `IN_TRANSIT`, `AT_DESTINATION`, `OUT_FOR_DELIVERY`, `DELIVERED`, `RETURNED`, `INCIDENT`), igual que en [olva-api](https://www.npmjs.com/package/olva-api), así que el mismo código sirve para los dos couriers.

Para varias guías, `trackMany` acepta una lista de cualquier tamaño y la manda en tandas de 20:

```ts
const resultados = await shalom.trackMany([
  { orderNumber: '12345678', orderCode: 'AB12' },
  { orderNumber: '87654321', orderCode: 'CD34' },
]);
// Mismo orden que la lista; null en las guías que Shalom no tiene con esa clave.
```

> Desde el 30 de noviembre de 2026 Shalom pide iniciar sesión en su rastreo público y a ratos rechaza las consultas automáticas. Cuando eso pasa, la API responde `503` con `Retry-After` y el SDK reintenta solo. Las guías que creas con `shipments.create` se rastrean con la cuenta de Shalom Pro que las creó (`source: "shalom-pro"`, solo la etapa actual). Más detalle en la [guía de rastreo de Shalom por API](https://shalom.mathyusolutions.com/guias/rastrear-envios-shalom-por-api).

## Agencias de Shalom

```ts
// Todas, o filtradas por texto o ubicación
const enArequipa = await shalom.agencies.list({ department: 'Arequipa' });

// Las más cercanas a un punto, con servicio aéreo
const cercanas = await shalom.agencies.search({
  near: { lat: -12.0464, lng: -77.0428 },
  radiusKm: 5,
  air: true,
  limit: 10,
});
// [{ code, name, address, district, distanceKm, schedule, airService, receiveLimit, ... }]
```

El `code` de cada agencia es el que usan `quote` y `shipments.create`. También puedes ver el [directorio de agencias de Shalom](https://shalom.mathyusolutions.com/agencias) por departamento y provincia.

## Cotizar un envío

```ts
const precio = await shalom.quote({ origin: '220', destination: '7', air: false });
console.log(precio.packages.xs, precio.leadTime); // precio de la caja XS en soles y tiempo de llegada
```

## Crear guías con Shalom Pro

Conecta una vez tu cuenta de Shalom Pro (pro.shalom.pe; la contraseña se guarda cifrada y nunca se devuelve) y crea guías desde tu sistema:

```ts
await shalom.pro.connect({ email: 'tienda@ejemplo.pe', password: process.env.SHALOM_PRO_PASSWORD! });

const guia = await shalom.shipments.create({
  origin: '220',
  destination: '7',
  package: 'xs',
  payer: 'sender',
  recipient: {
    document: '12345678',
    name: 'MARIA',
    paternalSurname: 'PEREZ',
    maternalSurname: 'GOMEZ',
    phone: '987654321',
  },
  declaration: 'clothes',
});

console.log(guia.orderNumber, guia.orderCode); // para rastrearla
console.log(guia.securityCode); // clave de recojo: entrégala solo al destinatario

import { writeFile } from 'node:fs/promises';
await writeFile('rotulo.pdf', await shalom.shipments.label(guia.oseId));
```

¿Varios negocios, cada uno con su cuenta? Pásale un identificador: `shalom.pro.connect(credenciales, 'tienda-2')` y `{ account: 'tienda-2' }` al crear la guía (planes Plataforma y Empresarial).

## Webhooks: avisos cuando cambia el estado

```ts
// Una vez: a dónde llegan los avisos. Al crearlo, la respuesta trae el secreto para verificar la firma.
await shalom.webhooks.set({ url: 'https://mitienda.pe/webhooks/envios' });

// Por cada guía que quieras seguir:
await shalom.tracking.subscribe({ orderNumber: '12345678', orderCode: 'AB12' });
// La API la revisa sin costo hasta que se entrega o se devuelve (máximo 60 días)
// y manda un evento `tracking.updated` a tu webhook en cada cambio.
```

En tu servidor, verifica la firma con el cuerpo tal como llegó:

```ts
import express from 'express';
import { verifyWebhook, type WebhookEvent, type TrackingUpdated } from 'shalom-api';

const app = express();
app.post('/webhooks/envios', express.text({ type: '*/*' }), async (req, res) => {
  const ok = await verifyWebhook({
    payload: req.body,
    signature: req.header('x-mathyu-signature'),
    secret: process.env.MATHYU_WEBHOOK_SECRET!,
  });
  if (!ok) return res.sendStatus(401);

  const event = JSON.parse(req.body) as WebhookEvent<TrackingUpdated>;
  if (event.type === 'tracking.updated') {
    console.log(event.data.trackingNumber, event.data.previousStatus, '→', event.data.status);
  }
  res.sendStatus(200);
});
```

## Errores

```ts
import { MathyuApiError } from 'shalom-api';

try {
  await shalom.track({ orderNumber: '12345678', orderCode: 'AB12' });
} catch (err) {
  if (err instanceof MathyuApiError) {
    console.log(err.status, err.message, err.retryAfter);
  }
}
```

## Opciones

| Opción       | Por defecto                    | Para qué                                     |
| ------------ | ------------------------------ | -------------------------------------------- |
| `apiKey`     | `process.env.MATHYU_API_KEY`   | Tu API key (cabecera `x-api-key`).           |
| `timeout`    | `30000`                        | Milisegundos por intento.                    |
| `maxRetries` | `2`                            | Reintentos ante `429` y `503`.               |
| `baseUrl`    | la API de producción           | Otro servidor, por ejemplo para pruebas.     |
| `fetch`      | `globalThis.fetch`             | Otro `fetch` (tests, proxy).                 |

## WooCommerce, n8n, ChatGPT y Claude

- **WooCommerce y n8n**: la API es REST con `x-api-key`, así que funciona igual desde un nodo HTTP Request de n8n o desde tu plugin de WordPress.
- **ChatGPT, Claude o Codex**: la misma API está disponible como servidor MCP para consultar Shalom desde tu asistente. Mira [cómo conectar Shalom con ChatGPT y Claude](https://shalom.mathyusolutions.com/mcp).

## Enlaces

- [API de Shalom](https://shalom.mathyusolutions.com/): qué hace, precios y API key gratis
- [Documentación de la API](https://shalom.mathyusolutions.com/docs) (OpenAPI)
- [Guías](https://shalom.mathyusolutions.com/guias) para integrar Shalom en tu ecommerce
- También: [olva-api](https://www.npmjs.com/package/olva-api) para la [API de Olva Courier](https://olva.mathyusolutions.com/) y [sunat-api](https://www.npmjs.com/package/sunat-api) para la [API de SUNAT](https://sunat.mathyusolutions.com/)

## Licencia

MIT © [Mathyu's Solutions](https://mathyusolutions.com)
