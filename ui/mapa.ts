export interface Caja { x: number; y: number; w: number; h: number }

/** Reparte un rectángulo en proporción a los pesos (de mayor a menor), buscando casillas lo más cuadradas posible */
export function repartir(pesos: number[], ancho: number, alto: number): Caja[] {
  const total = pesos.reduce((a, b) => a + b, 0), cajas: Caja[] = [];
  if (!total) return cajas;
  const areas = pesos.map(p => p / total * ancho * alto);
  let x = 0, y = 0, w = ancho, h = alto, i = 0;
  const peor = (fila: number[], lado: number) => { const s = fila.reduce((a, b) => a + b, 0); return Math.max(lado * lado * fila[0] / (s * s), s * s / (lado * lado * fila[fila.length - 1])); };
  while (i < areas.length) {
    const lado = Math.min(w, h), fila = [areas[i++]];
    while (i < areas.length && peor([...fila, areas[i]], lado) <= peor(fila, lado)) fila.push(areas[i++]);
    const s = fila.reduce((a, b) => a + b, 0), grueso = s / lado;
    let d = 0;
    for (const a of fila) {
      const largo = a / grueso;
      cajas.push(w >= h ? { x, y: y + d, w: grueso, h: largo } : { x: x + d, y, w: largo, h: grueso });
      d += largo;
    }
    if (w >= h) { x += grueso; w -= grueso; } else { y += grueso; h -= grueso; }
  }
  return cajas;
}

/** Reparte 100 casillas sin que la suma baile: primero los enteros y luego los restos más grandes */
export function cien(partes: number[]): number[] {
  const total = partes.reduce((a, b) => a + b, 0) || 1, justo = partes.map(p => p / total * 100), r = justo.map(Math.floor);
  const orden = justo.map((j, i) => [j - r[i], i]).sort((a, b) => b[0] - a[0]);
  for (let k = 0, faltan = 100 - r.reduce((a, b) => a + b, 0); k < faltan; k++) r[orden[k][1]]++;
  return r;
}
