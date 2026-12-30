// Browser viewer for any job: /viewer/?job=<repository-relative job path>[&interface=<id>]. Reads the job's
// output/model.json, loads the GLB it names (output/model.glb), lists interfaces from node extras and shows each
// interface's contacts. The job layout comes from paths.mjs. Uses three.js 0.180.0 from node_modules/three (npm ci).
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {jobPath, href, indexInterfaces, interfaceAt, describeInterface} from './model-index.js';
import {LAYOUT, exportsProductFacts, accessoryFile} from '../skills/pc-part-reconstruction/scripts/paths.mjs';
import {studioEquirect, inspectionViews} from '../skills/pc-part-reconstruction/scripts/render.mjs';

const siteRoot = new URL('../', import.meta.url);
const assetUrl = (relative, version) => {
  const url = new URL(href(relative).slice(1), siteRoot);
  if (version) url.searchParams.set('v', version);
  return url.href;
};
const $ = selector => document.querySelector(selector);
const stage = $('#stage'), canvas = $('canvas'), status = $('#status');

const renderer = new THREE.WebGLRenderer({canvas, antialias: true, alpha: true});
// part_render's studio (render.mjs STUDIO): an environment lit from the camera, which turns with it (draw), Khronos PBR
// Neutral tone mapping and sRGB output; a metal's edge reflection rises to its brightest base-colour channel, not to
// white, so a dark metal stays dark.
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
THREE.ShaderChunk.lights_physical_fragment = THREE.ShaderChunk.lights_physical_fragment.replaceAll('material.specularF90 = 1.0;', 'material.specularF90 = mix( 1.0 - 0.85 * roughnessFactor, max( max( diffuseColor.r, diffuseColor.g ), diffuseColor.b ), metalnessFactor );');
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(35, 1, 0.0005, 20);
let controls = new OrbitControls(camera, canvas);
const studio = studioEquirect(), map = new THREE.DataTexture(studio.data, studio.width, studio.height, THREE.RGBAFormat, THREE.FloatType), pmrem = new THREE.PMREMGenerator(renderer);
map.mapping = THREE.EquirectangularReflectionMapping;
map.needsUpdate = true;
scene.environment = pmrem.fromEquirectangular(map).texture;
pmrem.dispose();
map.dispose();

let model = null, interfaces = new Map(), selected = '', isolated = false, geometryOnly = false;
let caseAssembly = null, panelsHidden = false;
const interfaceContracts = new Map();
let cableNotes = {};
let accessoryId = '', fixedBodyBounds = null;
const accessoryOwners = new Map();
function modelUrl(accessory, interfaceId = '') {
  const url = new URL(location.href);
  for (const [key, value] of [['accessory', accessory], ['interface', interfaceId]]) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  return url.href;
}
const cableParts = new Set();
let cablesHidden = false, housingBounds = null;
const originals = new Map();
const clay = new THREE.MeshStandardMaterial({color: 0xa8a9ac, roughness: 0.8, metalness: 0});

// The environment is looked up in camera space: three.js turns the lookup by environmentRotation with its angles
// negated, so the camera's XYZ angles in ZYX order undo the camera's rotation.
const turn = new THREE.Euler();
const draw = () => {
  turn.setFromQuaternion(camera.quaternion, 'XYZ');
  scene.environmentRotation.set(turn.x, turn.y, turn.z, 'ZYX');
  renderer.render(scene, camera);
};
controls.addEventListener('change', draw);
function resize() {
  renderer.setSize(stage.clientWidth, stage.clientHeight, false);
  camera.aspect = stage.clientWidth / Math.max(stage.clientHeight, 1);
  camera.updateProjectionMatrix();
  draw();
}
new ResizeObserver(resize).observe(stage);

// Orbit around an object, far enough back to fit its bounding sphere. Models are in metres.
function frame(object, direction = caseAssembly ? new THREE.Vector3(-1, 0.45, 0.8) : new THREE.Vector3(-0.6, 0.9, 0.7), up, bounds) {
  const box = bounds ?? (object === model && cablesHidden && housingBounds ? housingBounds : new THREE.Box3().setFromObject(object));
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const vertical = THREE.MathUtils.degToRad(camera.fov / 2);
  const halfFov = Math.min(vertical, Math.atan(Math.tan(vertical) * camera.aspect));
  const distance = Math.max(sphere.radius, 0.002) / Math.sin(halfFov) * 1.1;
  const cameraUp = new THREE.Vector3(...(up ?? [0, 1, 0]));
  if (!camera.up.equals(cameraUp)) {
    // OrbitControls reads the up axis at construction. Recreate it when a face-on preset
    // changes that axis so dragging starts from the displayed orientation.
    controls.dispose();
    camera.up.copy(cameraUp);
    controls = new OrbitControls(camera, canvas);
    controls.addEventListener('change', draw);
  }
  controls.target.copy(sphere.center);
  camera.position.copy(sphere.center).addScaledVector(direction.normalize(), distance);
  camera.near = distance / 1000;
  camera.far = distance * 100;
  camera.updateProjectionMatrix();
  controls.update();
  draw();
}

function isInside(object, ancestor) {
  for (let o = object; o; o = o.parent) if (o === ancestor) return true;
  return false;
}

function applyVisibility() {
  const keep = isolated && selected ? interfaces.get(selected).instance : null;
  const hiddenPanels = panelsHidden ? (caseAssembly?.removablePanels ?? []).map(id => interfaces.get(id)?.instance).filter(Boolean) : [];
  model.traverse(o => {
    if (o.isMesh) o.visible = (!keep || isInside(o, keep)) && !hiddenPanels.some(panel => isInside(o, panel)) &&
      !(cablesHidden && cableParts.has(o));
  });
  draw();
}

function setGeometryOnly(flag) {
  geometryOnly = flag;
  model.traverse(o => {
    if (o.isMesh) o.material = flag ? clay : originals.get(o);
  });
  $('#geometry').setAttribute('aria-pressed', String(flag));
  draw();
}

function setIsolated(flag) {
  isolated = flag && !!selected;
  $('#isolate').setAttribute('aria-pressed', String(isolated));
  applyVisibility();
}

// The side panel: interface ID, component, mating role, contact count, then each contact's position and centre.
function show(description) {
  const info = $('#info');
  info.replaceChildren();
  const fields = [['Interface', description.id], ['Component', description.component]];
  const note = cableNotes[description.id];
  if (typeof note === 'string') fields.push(['Cable connection', note]);
  const contract = interfaceContracts.get(description.id);
  const housing = description.housing;
  if (housing) {
    fields.push(['Connector housing', housing.connectorFamily ?? 'Unknown'],
      ['Contact gender', housing.contactGender ?? 'Unknown'],
      ['Nominal positions', housing.nominalPositions ?? 'Unknown'],
      ['Fitted contacts', housing.populatedContacts ?? 'Unverified']);
  } else {
    fields.push(['Mating role', String(description.matingRole).replaceAll('_', ' ')]);
    if (contract && contract.contacts.positions.value > 0) {
      fields.push(['Nominal positions', contract.contacts.positions.value],
        ['Fitted contacts', contract.contacts.populated.value ?? 'Unverified']);
    }
  }
  if (contract?.identityStatus === 'estimated') fields.push(['Interface identification', 'Estimated']);
  if (contract?.contacts.pin1.locator) fields.push(['Pin 1', contract.contacts.pin1.locator]);
  fields.push(['Modeled contacts', description.contactCount]);
  if (housing?.pinGeometryBasis) fields.push(['Pin geometry', housing.pinGeometryBasis]);
  for (const [term, value] of fields) {
    const dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = term;
    dd.textContent = String(value);
    info.append(dt, dd);
  }
  const rows = description.contacts.map(c => String(c.position).padStart(4) + '  ' + c.centreMm.map(v => v.toFixed(2).padStart(9)).join(' '));
  $('#contacts').textContent = rows.length ? ' pos       x mm      y mm      z mm\n' + rows.join('\n') : '';
}

function caseDetails(id) {
  const info = $('#case-options');
  info.replaceChildren();
  if (!caseAssembly || !id) return;
  const location = caseAssembly.locations?.find(row => row.interfaceId === id);
  for (const option of location?.options ?? []) {
    const p = document.createElement('p');
    p.textContent = option.count + ' × ' + option.format + ' ' + option.kind +
      (option.conditions ? ' — ' + option.conditions : '') + (option.status === 'estimated' ? ' (estimated)' : '');
    info.append(p);
  }
  if (Array.isArray(location?.installed)) {
    const p = document.createElement('p');
    p.textContent = 'Factory-installed: ' + (location.installed.join(', ') || 'none');
    info.append(p);
  }
}

function setCablesHidden(hidden) {
  cablesHidden = hidden;
  const button = $('#cables');
  button.setAttribute('aria-pressed', String(hidden));
  button.textContent = hidden ? 'Show supplied cables' : 'Hide supplied cables';
}

function formatFactValue(value) {
  if (Array.isArray(value)) return value.map(formatFactValue).join(', ');
  if (value && typeof value === 'object') return Object.entries(value).map(([name, item]) => name + ' = ' + formatFactValue(item)).join(' · ');
  return value == null ? '' : String(value);
}

function showProduct(asset) {
  const facts = $('#product-facts'), cables = $('#cable-kit');
  for (const fact of asset.facts ?? []) {
    const entry = document.createElement('details'), title = document.createElement('summary'), detail = document.createElement('p');
    title.textContent = fact.predicate;
    const value = formatFactValue(fact.value);
    detail.textContent = [value, fact.status, fact.conditions, fact.locator].filter(v => v != null && v !== '').join(' · ');
    entry.append(title, detail);
    facts.querySelector('div').append(entry);
  }
  facts.hidden = !facts.querySelector('div').childElementCount;
  for (const cable of asset.cableAssemblies ?? []) {
    const entry = document.createElement('details'), title = document.createElement('summary');
    title.textContent = cable.label + (cable.lengthMm != null ? ' · '+cable.lengthMm+' mm' : '');
    entry.append(title);
    for (const end of cable.ends) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = (end.side === 'psu' ? 'PSU' : end.side === 'wall' ? 'Wall' : 'Device') + ' · ' + end.interfaceId;
      button.onclick = () => {
        const owner = accessoryOwners.get(end.interfaceId) ?? '';
        if (owner !== accessoryId) location.assign(modelUrl(owner, end.interfaceId));
        else select(end.interfaceId);
      };
      entry.append(button);
    }
    cables.querySelector('div').append(entry);
  }
  cables.hidden = !cables.querySelector('div').childElementCount;
  if (cables.hidden || asset.accessories?.length) return;
  for (const cable of asset.cableAssemblies) {
    const members = [...cable.ends.map(end => end.interfaceId), ...(cable.bodies ?? [])];
    for (const id of members) interfaces.get(id)?.instance.traverse(node => cableParts.add(node));
  }
  const button = $('#cables');
  button.hidden = false;
  model.updateMatrixWorld(true);
  housingBounds = new THREE.Box3();
  model.traverse(node => {
    if (!node.isMesh || cableParts.has(node)) return;
    if (!node.geometry.boundingBox) node.geometry.computeBoundingBox();
    housingBounds.union(node.geometry.boundingBox.clone().applyMatrix4(node.matrixWorld));
  });
  if (housingBounds.isEmpty()) housingBounds = null;
  button.onclick = () => {
    setCablesHidden(!cablesHidden);
    select('');
  };
}

function showCase() {
  if (!caseAssembly) return;
  const summary = $('#case-summary'), content = summary.querySelector('div');
  for (const limit of caseAssembly.limits ?? []) {
    const p = document.createElement('p');
    const value = limit.valueMm == null ? 'unknown' : limit.valueMm + ' mm' + (limit.status === 'estimated' ? ' (estimated)' : '');
    p.textContent = (limit.interfaceId ? limit.interfaceId + ' · ' : '') + limit.kind + ' ' + limit.dimension + ': ' + value + '. ' + limit.conditions;
    content.append(p);
  }
  for (const row of caseAssembly.locations ?? []) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = row.interfaceId;
    button.onclick = () => select(row.interfaceId);
    content.append(button);
  }
  summary.hidden = !content.childElementCount;
  const panels = $('#panels');
  panels.hidden = !caseAssembly.removablePanels?.length;
  panels.onclick = () => {
    panelsHidden = !panelsHidden;
    panels.setAttribute('aria-pressed', String(panelsHidden));
    panels.textContent = panelsHidden ? 'Show panels' : 'Hide panels';
    if (panelsHidden && caseAssembly.removablePanels.includes(selected)) select('');
    else applyVisibility();
  };
}

function select(id) {
  $('#view').value = '';
  selected = interfaces.has(id) ? id : '';
  if (panelsHidden && caseAssembly?.removablePanels?.includes(selected)) $('#panels').click();
  if (cablesHidden && cableParts.has(interfaces.get(selected)?.instance)) setCablesHidden(false);
  caseDetails(selected);
  $('#interfaces').value = selected;
  $('#isolate').disabled = !selected;
  if (!selected) {
    isolated = false;
    $('#isolate').setAttribute('aria-pressed', 'false');
    $('#info').replaceChildren();
    $('#contacts').textContent = '';
    applyVisibility();
    return frame(model);
  }
  const entry = interfaces.get(selected);
  const description = describeInterface(selected, entry);
  show(description);
  applyVisibility();
  const faceView = description.housing?.pinGeometryBasis
    ? new THREE.Vector3(0.30, 0.18, 1).applyQuaternion(entry.node.getWorldQuaternion(new THREE.Quaternion()))
    : undefined;
  frame(entry.instance, faceView);
}

async function start() {
  const query = new URLSearchParams(location.search), job = jobPath(query.get('job'));
  if (!job) throw Error('Open /viewer/?job=<repository-relative job path>, for example jobs/motherboard/<part slug>');
  $('#title').textContent = job;
  let bundle = job, entry;
  const catalog = document.documentElement.dataset.catalog;
  if (catalog) {
    const source = await fetch(assetUrl(catalog), {cache: 'no-cache'});
    if (!source.ok) throw Error('Cannot read the model catalog (HTTP ' + source.status + ')');
    entry = (await source.json())[job];
    bundle = jobPath(entry?.prefix);
    if (!bundle) throw Error('This job is outside the published catalog.');
    const review = document.createElement('p');
    review.textContent = entry.state + (entry.major ? ' · ' + entry.major + ' open fit or interface finding' + (entry.major === 1 ? '' : 's') : '');
    $('#title').after(review);
  }
  const response = await fetch(assetUrl(bundle + '/' + LAYOUT.model));
  if (!response.ok) throw Error('Cannot read ' + job + '/' + LAYOUT.model + ' (HTTP ' + response.status + ')');
  const descriptor = await response.json();
  cableNotes = descriptor.cableNotes ?? {};
  // The layout is fixed: the GLB is always the job's LAYOUT.glb, which model.json names too.
  if (descriptor.glb !== LAYOUT.glb) throw Error(LAYOUT.model + ' must name ' + LAYOUT.glb + ' as its glb');
  const kind = descriptor.generator?.id;
  const responseAsset = await fetch(assetUrl(bundle + '/' + LAYOUT.asset, entry?.asset));
  if (!responseAsset.ok && (responseAsset.status !== 404 || kind === 'case' || exportsProductFacts(kind)))
    throw Error('Cannot read the asset contract (HTTP ' + responseAsset.status + ')');
  const asset = responseAsset.ok ? await responseAsset.json() : {};
  const entries = asset.accessories ?? [], selector = $('#model');
  for (const item of entries) {
    if (item.glb !== accessoryFile(item.id)) throw Error('Invalid accessory path for ' + item.id);
    selector.add(new Option(item.label, item.id));
    for (const member of item.members) accessoryOwners.set(member, item.id);
  }
  const requestedInterface = query.get('interface');
  accessoryId = query.get('accessory') ?? accessoryOwners.get(requestedInterface) ?? '';
  const accessory = entries.find(i => i.id === accessoryId);
  if (accessoryId && !accessory) throw Error('Unknown accessory: ' + accessoryId);
  selector.value = accessoryId;
  selector.onchange = () => location.assign(modelUrl(selector.value));
  $('#model-choice').hidden = !entries.length;
  const file = accessory?.glb ?? descriptor.glb;
  const url = assetUrl(bundle + '/' + file);
  const download = $('#download');
  const loader = new GLTFLoader();
  if (descriptor.encoding === 'gzip') {
    const version = accessory ? accessory.sha256 : entry?.model;
    const response = await fetch(assetUrl(bundle + '/' + file + '.gz', version));
    if (!response.ok) throw Error('Cannot read ' + file + '.gz (HTTP ' + response.status + ')');
    let blob = await response.blob();
    // Static hosts may serve the gzip file verbatim or decode it through Content-Encoding.
    const [first, second] = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
    if (first === 0x1f && second === 0x8b) {
      blob = await new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).blob();
    }
    model = (await loader.parseAsync(await blob.arrayBuffer(), new URL('.', url).href)).scene;
    download.href = URL.createObjectURL(blob);
  } else {
    model = (await loader.loadAsync(url)).scene;
    download.href = url;
  }
  download.download = job.split('/').at(-1) + (accessory ? '-' + accessory.id : '') + '.glb';
  download.hidden = false;
  scene.add(model);
  interfaces = indexInterfaces(model);
  const {manufacturer, model: product} = asset.identity ?? {};
  if (product) $('#title').textContent = manufacturer && !product.toLowerCase().startsWith(manufacturer.toLowerCase()) ? manufacturer + ' ' + product : product;
  caseAssembly = accessory ? null : asset.caseAssembly ?? null;
  showCase();
  showProduct(asset);
  for (const row of asset.interfaces ?? []) interfaceContracts.set(row.id, row);
  model.traverse(o => {
    if (!o.isMesh) return;
    originals.set(o, o.material);
    if (o.material.map) o.material.map.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  });
  const presetViews = inspectionViews(accessory ? undefined : kind);
  const bounds = descriptor.bodyBoundsMm;
  if (kind === 'fan' && !accessory && bounds) {
    fixedBodyBounds = new THREE.Box3(new THREE.Vector3(...bounds.min).multiplyScalar(0.001), new THREE.Vector3(...bounds.max).multiplyScalar(0.001));
  }
  for (const view of presetViews) $('#view').add(new Option(view.label, view.id));
  const showView = id => {
    select('');
    const preset = presetViews.find(v => v.id === id);
    if (!preset) return;
    $('#view').value = id;
    frame(model, new THREE.Vector3(...preset.direction), preset.up, fixedBodyBounds);
  };
  $('#view').onchange = () => showView($('#view').value);
  for (const [id, {node, contacts}] of interfaces) {
    const label = [id, node.userData.component];
    if (contacts.length) {
      const countLabel = contacts.length + (contacts.length === 1 ? ' contact' : ' contacts');
      label.push(node.userData.contactEvidence ? countLabel + ' illustrated' : countLabel);
    }
    $('#interfaces').add(new Option(label.filter(Boolean).join(' · '), id));
  }
  $('#interfaces').onchange = () => select($('#interfaces').value);
  $('#whole').onclick = () => select('');
  $('#isolate').onclick = () => setIsolated(!isolated);
  $('#geometry').onclick = () => setGeometryOnly(!geometryOnly);
  let down = [0, 0];
  canvas.onpointerdown = e => {
    down = [e.clientX, e.clientY];
  };
  canvas.onpointerup = e => {
    if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 4) return;
    const box = canvas.getBoundingClientRect(), ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((e.clientX - box.x) / box.width) * 2 - 1, -((e.clientY - box.y) / box.height) * 2 + 1), camera);
    const id = interfaceAt(ray.intersectObject(model, true).find(h => h.object.visible)?.object, interfaces);
    if (id) select(id);
  };
  resize();
  if (requestedInterface || !fixedBodyBounds) select(requestedInterface ?? '');
  else showView('side');
  status.textContent = file + ' · ' + interfaces.size + ' interfaces · ' + (descriptor.units ?? 'unknown units');
}

start().catch(e => {
  status.textContent = e.message;
  console.error(e);
});
