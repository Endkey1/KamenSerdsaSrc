import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

// Note: models.js can be imported directly under Node because look.js/seasons.js only call THREE constructors
import {
  vcMat, bldMat, rockMat, heartMat,
  createUnitModel, createBuildingModel, createCarriageModel,
  addFoundation, disposeObject3D
} from '../public/js/models.js';

test('disposeObject3D frees per-instance geometries/materials without disposing shared caches', () => {
  const freedGeos = new Set();
  const freedMats = new Set();

  const origGeoDispose = THREE.BufferGeometry.prototype.dispose;
  const origMatDispose = THREE.Material.prototype.dispose;
  THREE.BufferGeometry.prototype.dispose = function () { freedGeos.add(this); return origGeoDispose.call(this); };
  THREE.Material.prototype.dispose = function () { freedMats.add(this); return origMatDispose.call(this); };

  try {
    const unit = createUnitModel('#4aa3df', 'normal', 1);
    const bld = createBuildingModel('wh_stone', { color: '#4aa3df', level: 1, seed: 7 });
    addFoundation(bld.group, 'wh_stone', { shape: 'rect', w: 5, d: 4 });
    const ram = createCarriageModel('ram_iron', '#4aa3df');

    const unitRingMat = unit.ringMat;
    const bldMainGeo = bld.parts.main.geometry;
    const ramRingGeo = ram.parts.ring.geometry;
    const ramRingMat = ram.parts.ringMat;
    const sharedSkinGeo = unit.skin.geometry;

    disposeObject3D(unit.root);
    disposeObject3D(bld.group);
    disposeObject3D(ram.group);

    assert.equal(freedMats.has(vcMat), false, 'vcMat must stay shared');
    assert.equal(freedMats.has(bldMat), false, 'bldMat must stay shared');
    assert.equal(freedMats.has(rockMat), false, 'rockMat must stay shared');
    assert.equal(freedMats.has(heartMat), false, 'heartMat must stay shared');
    assert.equal(freedGeos.has(sharedSkinGeo), false, 'unit skinCache geometry must stay shared');

    assert.equal(freedMats.has(unitRingMat), true, 'per-unit ringMat must be disposed');
    assert.equal(freedGeos.has(bldMainGeo), true, 'building-specific main geometry must be disposed');
    assert.equal(freedGeos.has(ramRingGeo), true, 'carriage ring geometry must be disposed');
    assert.equal(freedMats.has(ramRingMat), true, 'carriage ringMat must be disposed');
  } finally {
    THREE.BufferGeometry.prototype.dispose = origGeoDispose;
    THREE.Material.prototype.dispose = origMatDispose;
  }
});
