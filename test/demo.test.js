const test = require('node:test');
const assert = require('node:assert');
const { RACES } = require('../server/demo');
const R = require('../server/rules');

test('datos de prueba: 5 carreras y 12 ofertas válidas y señaladas como prueba', () => {
  assert.equal(RACES.length, 5);
  assert.equal(RACES.flatMap((r) => r.offers).length, 12);
  for (const r of RACES) {
    assert.match(r.name, /\(prueba\)$/);
    assert.ok(r.distances.every((d) => R.MODALITIES[r.modality].distances.includes(d)));
    for (const o of r.offers) {
      assert.ok(R.parseTime(o.target) > (o.margin || 0));
      if (r.modality === 'trail') assert.ok(o.distance === 'trail' && o.km >= 3);
      else assert.ok(r.distances.includes(o.distance));
    }
  }
});
