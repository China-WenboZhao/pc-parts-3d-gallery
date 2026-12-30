// The one module that names a job's and the library's files. Pure, with no imports, so the browser viewer, the
// generators and the tools load it cheaply.
//
// jobs/<kind>/<slug>/
//   job.json      the request, the author id and the sources (part_init, source_add)
//   resources/    the fetched manufacturer files, one <source id>.<ext> each (source_add only; the hook blocks others)
//   spec/         what the author writes: part.json, knowledge.json, components/<name>/ (the job models) and
//                 connectors/<id>/<version>/ (connector types the library lacks)
//   evidence/     tool-written records: crops.json, registrations.json, review.json
//   work/         regenerable: crops (photo_crop, part_build), renders (part_render); git-ignored
//   output/       part_build's outputs and report.json; git-ignored

export const LAYOUT = Object.freeze({
  job: 'job.json',
  resources: 'resources',
  part: 'spec/part.json',
  knowledge: 'spec/knowledge.json',
  components: 'spec/components',
  connectors: 'spec/connectors',
  evidence: 'evidence',
  cropIndex: 'evidence/crops.json',
  registrations: 'evidence/registrations.json',
  review: 'evidence/review.json',
  lock: 'evidence/.lock',
  work: 'work',
  crops: 'work/crops',
  renders: 'work/renders',
  renderIndex: 'work/renders/index.json',
  sheets: 'work/renders/sheets',
  views: 'work/renders/views',
  compare: 'work/renders/compare',
  closeups: 'work/renders/closeups',
  output: 'output',
  accessories: 'output/accessories',
  glb: 'output/model.glb',
  model: 'output/model.json',
  asset: 'output/asset.json',
  inventory: 'output/inventory.json',
  manifest: 'output/build-manifest.json',
  report: 'output/report.json'
});

// These kinds include spec/knowledge.json in the build inputs and expose its facts in output/asset.json.
export const exportsProductFacts = kind => ['cooler', 'psu', 'memory', 'storage'].includes(kind);

// The files the generator returns, by job-relative path.
export const BUILD_OUTPUTS = Object.freeze([LAYOUT.glb, LAYOUT.asset, LAYOUT.inventory, LAYOUT.model, LAYOUT.manifest]);

// The descriptor, the CLI and the viewer resolve this same job-relative path.
export function accessoryFile(id) {
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(id)) throw Error('Invalid accessory id: ' + id);
  return LAYOUT.accessories + '/' + id + '.glb';
}

export const cropFile = (sourceId, boxPx) => LAYOUT.crops + '/' + sourceId + '-' + boxPx.join('-') + '.png';
export const sheetFile = n => LAYOUT.sheets + '/sheet-' + n + '.png';
export const viewFile = (view, mode) => LAYOUT.views + '/' + view + '-' + mode + '.png';
export const compareFile = (sourceId, pass) => LAYOUT.compare + '/' + sourceId + '-' + pass + '.png';
export const closeupFile = component => LAYOUT.closeups + '/' + component + '.png';
export const resourceFile = (id, extension) => LAYOUT.resources + '/' + id + extension;
export const MODEL_LAYOUT = Object.freeze({component: 'component.json', model: 'model.mjs'});
export const componentFile = (name, file) => LAYOUT.components + '/' + name + '/' + MODEL_LAYOUT[file];
export const jobConnectorDir = (id, version) => LAYOUT.connectors + '/' + id + '/' + version;

// The library, relative to its root (library/ in the repository, a temporary folder in tests).
export const LIBRARY_LAYOUT = Object.freeze({standards: 'standards', sources: 'sources', sourceIndex: 'sources/index.json'});

// One connector version, in library/standards/<id>/<version>/ or a job's spec/connectors/<id>/<version>/.
export const CONNECTOR_LAYOUT = Object.freeze({standard: 'standard.json', core: 'core.mjs'});

// Absolute paths of one library root.
export function libraryPaths(libraryRoot) {
  const base = String(libraryRoot).replace(/[\/\\]+$/, '');
  return Object.freeze({
    root: base,
    standards: base + '/' + LIBRARY_LAYOUT.standards,
    sources: base + '/' + LIBRARY_LAYOUT.sources,
    sourceIndex: base + '/' + LIBRARY_LAYOUT.sourceIndex,
    sourceFile: name => base + '/' + LIBRARY_LAYOUT.sources + '/' + name,
    standardDir: (id, version) => base + '/' + LIBRARY_LAYOUT.standards + '/' + id + '/' + version
  });
}
