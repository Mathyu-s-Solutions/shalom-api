// Rastrea guías de Shalom desde la terminal:
//   MATHYU_API_KEY=tu_key node examples/rastrear.mjs 12345678:AB12 87654321:CD34
import { Shalom, MathyuApiError } from 'shalom-api';

const shalom = new Shalom();
const guias = process.argv.slice(2).map((arg) => {
  const [orderNumber, orderCode] = arg.split(':');
  return { orderNumber, orderCode };
});
if (!guias.length) {
  console.error('Uso: node examples/rastrear.mjs <orden>:<clave> [...]');
  process.exit(1);
}

try {
  const resultados = await shalom.trackMany(guias);
  resultados.forEach((r, i) => {
    const g = guias[i];
    if (!r) return console.log(`${g.orderNumber}: Shalom no tiene esa guía con esa clave`);
    const ultimo = r.events.at(-1);
    console.log(`${g.orderNumber}: ${r.status}${ultimo ? ` · ${ultimo.description ?? ''} ${ultimo.location ?? ''} ${ultimo.at ?? ''}` : ''}`);
  });
} catch (err) {
  if (err instanceof MathyuApiError) console.error(`Error ${err.status}: ${err.message}`);
  else throw err;
}
