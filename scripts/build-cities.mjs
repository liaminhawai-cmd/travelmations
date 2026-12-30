// Writes src/data/cities.txt: one "name|country|lat|lon|population in thousands" row per town.
// Source: GeoNames (CC BY 4.0) through the all-the-cities package.
import cities from 'all-the-cities';
import { writeFileSync } from 'node:fs';

const rows = cities
  .filter(c => c.featureCode === 'PPLC' || (c.population >= 3000 && !['PPLX', 'PPLH', 'PPLCH', 'PPLQ', 'PPLW'].includes(c.featureCode)))
  .sort((a, b) => b.population - a.population)
  .map(c => {
    const [lon, lat] = c.loc.coordinates;
    return [c.name.replaceAll('|', ' '), c.country, lat.toFixed(2), lon.toFixed(2), Math.max(1, Math.round(c.population / 1000)), ...(c.country === 'US' ? [c.adminCode] : [])].join('|');
  });
writeFileSync(new URL('../app/src/data/cities.txt', import.meta.url), rows.join('\n'));
console.log(rows.length, 'towns');
