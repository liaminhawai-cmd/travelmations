// Writes src/data/cities.txt: one "name|country|lat|lon|population in thousands|state|s" row per town.
// The state is only given where one name covers a dozen towns. A last "s" marks a suburb.
// Source: GeoNames (CC BY 4.0) through the all-the-cities package.
import cities from 'all-the-cities';
import { writeFileSync } from 'node:fs';

const STATES = {
  AU: { '01': 'ACT', '02': 'NSW', '03': 'NT', '04': 'Queensland', '05': 'South Australia', '06': 'Tasmania', '07': 'Victoria', '08': 'Western Australia' },
  CA: { '01': 'Alberta', '02': 'British Columbia', '03': 'Manitoba', '04': 'New Brunswick', '05': 'Newfoundland', '07': 'Nova Scotia', '08': 'Ontario', '09': 'Prince Edward Island', '10': 'Quebec', '11': 'Saskatchewan', '12': 'Yukon', '13': 'Northwest Territories', '14': 'Nunavut' },
};
const rows = cities
  .filter(c => c.featureCode === 'PPLC' || (c.population >= 1000 && !['PPLH', 'PPLCH', 'PPLQ', 'PPLW'].includes(c.featureCode)))
  .sort((a, b) => b.population - a.population)
  .map(c => {
    const [lon, lat] = c.loc.coordinates, state = c.country === 'US' ? c.adminCode : STATES[c.country]?.[c.adminCode] ?? '';
    return [c.name.replaceAll('|', ' '), c.country, lat.toFixed(2), lon.toFixed(2), Math.max(1, Math.round(c.population / 1000)), state, c.featureCode === 'PPLX' ? 's' : ''].join('|').replace(/\|+$/, '');
  });
writeFileSync(new URL('../app/src/data/cities.txt', import.meta.url), rows.join('\n'));
console.log(rows.length, 'towns');
