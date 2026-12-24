// What the viewer shows, kept free of the DOM so check-viewer.mjs can run it in Node on a loaded GLB.
// 'three' is the npm package: the page's import map resolves it to /node_modules/three/build/three.module.js, the
// same URL app.js gets, so both share one module; in Node it resolves through node_modules/ to the same file.
import * as THREE from 'three';

// A job path is repository-relative: no leading slash, scheme, backslash, colon, or empty segment, and no
// segment that starts with a dot. Returns the normalised path, or null. The server independently enforces
// the dot and encoded-slash rules on its own segment parser; jobPath adds the scheme and colon check.
export function jobPath(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().replace(/\/+$/, '');
  const segments = trimmed.split('/');
  if (!trimmed || trimmed.startsWith('/') || /[\\:]/.test(trimmed) || segments.some(s => !s || s.startsWith('.'))) return null;
  return trimmed;
}

// The server URL of a repository-relative path.
export const href = relative => '/' + relative.split('/').map(encodeURIComponent).join('/');

// Interfaces from node extras: 'interface:<id>' carries featureType 'interface', its parent is the
// 'instance:<id>' group, and contact meshes carry featureType 'contact', interfaceId and contactPosition.
// Returns a Map ordered by interface ID; each entry's contacts are ordered by contactPosition.
export function indexInterfaces(root) {
  root.updateMatrixWorld(true);
  const found = new Map();
  root.traverse(o => {
    if (o.userData?.featureType === 'interface') found.set(o.userData.interfaceId, {node: o, instance: o.parent ?? o, contacts: []});
  });
  root.traverse(o => {
    if (o.userData?.featureType === 'contact') found.get(o.userData.interfaceId)?.contacts.push(o);
  });
  const interfaces = new Map([...found.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  for (const entry of interfaces.values()) entry.contacts.sort((a, b) => a.userData.contactPosition - b.userData.contactPosition);
  return interfaces;
}

// The interface whose instance group holds a clicked object, or null.
export function interfaceAt(object, interfaces) {
  for (let o = object; o; o = o.parent) {
    for (const [id, entry] of interfaces) if (entry.instance === o) return id;
  }
  return null;
}

// What the side panel shows for one interface. Contact centres are world vertex-bounds centres in millimetres,
// the same measure the measured gate uses.
export function describeInterface(id, entry) {
  let housing;
  let inferredContacts = 0;
  entry.instance.traverse(o => {
    if (o.userData.featureType === 'inferredContact' && o.isMesh) inferredContacts++;
    if (o.userData.featureType === 'connectorHousing') {
      const {connectorFamily, contactGender, nominalPositions, populatedContacts, pinGeometryBasis} = o.userData;
      housing = {connectorFamily, contactGender, nominalPositions, populatedContacts, pinGeometryBasis};
    }
  });
  const frame = entry.node.userData;
  if (frame.contactEvidence) {
    housing = {connectorFamily: frame.connectorFamily, contactGender: frame.contactGender?.replaceAll('_', ' '),
      nominalPositions: frame.nominalPositions, populatedContacts: frame.populatedContacts, pinGeometryBasis: frame.contactEvidence.locator};
  }
  return {
    id,
    component: entry.node.userData.component ?? 'unknown',
    matingRole: entry.node.userData.matingRole ?? 'unknown',
    ...(housing && {housing}),
    contactCount: entry.contacts.length + inferredContacts,
    contacts: entry.contacts.map(c => ({
      position: c.userData.contactPosition,
      centreMm: new THREE.Box3().setFromObject(c, true).getCenter(new THREE.Vector3()).multiplyScalar(1000).toArray()
    }))
  };
}
