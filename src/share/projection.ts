// Equal Earth (equal-area; Šavrič, Patterson and Jenny, 2018): the projection of the saved image's world map.
const A1 = 1.340264, A2 = -0.081106, A3 = 0.000893, A4 = 0.003796, EM = Math.sqrt(3) / 2;

/** Equal Earth: latitude and longitude (radians) to map x, y (globe units, about the size of radians). */
export function equalEarth(lat: number, lon: number): [number, number] {
  const t = Math.asin(EM * Math.sin(lat));
  const t2 = t * t, t6 = t2 * t2 * t2;
  return [(lon * Math.cos(t)) / (EM * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2))), t * (A1 + A2 * t2 + t6 * (A3 + A4 * t2))];
}
