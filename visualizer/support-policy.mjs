/** Source gates for an interior-support concept study. No structural solver. */
export const SUPPORT_STRUCTURAL_STATUS = 'NOT_EVALUATED';

export const supportSourceFacts = Object.freeze({
  span: Object.freeze({definition:'distance_between_actual_supports', sourceId:'spec', pdfPage:14,
    supportCondition:'not_explicitly_defined_in_table_notes', bearingLengthIn:null}),
  preliminary: Object.freeze({sourceId:'spec', pdfPage:18, engineerOfRecordRequired:true}),
  hybridFrame: Object.freeze({sourceId:'manual', pdfPages:Object.freeze([15,20]),
    cltManufacturer:'Sterling', glulamProcurement:'trusted US partners', beamCatalogAvailable:false}),
  roofOverhang: Object.freeze({sourceId:'manual', pdfPage:35, application:'roof_only',
    conditionalOn:Object.freeze(['layup','project location','engineer of record']), balconyAllowance:false}),
  exteriorService: Object.freeze({sourceId:'esr', pdfPages:Object.freeze([2,3]),
    requiredService:'dry', equilibriumMoistureLessThanPct:16, roofCoverEstablishesSuitability:false}),
  balcony: Object.freeze({backspanTableAvailable:false, threeEdgeSupportTableAvailable:false,
    cantileverTableAvailable:false, structuralStatus:SUPPORT_STRUCTURAL_STATUS}),
});

export const supportConceptAssumptions = Object.freeze({
  manualTargetBayIn:96,
  beam:Object.freeze({material:'glulam',width:6,depth:12}),
  column:Object.freeze({material:'glulam',width:6,depth:6}),
  basis:'chosen geometric assumptions; these dimensions establish no required or safe member size',
  memberCatalog:null,
});

const missingBoundary = 'The retrieved span guidance does not explicitly define the complete support boundary model.';
const missingBearing = 'The retrieved span guidance supplies no verified bearing length or connection detail.';
const finalDesign = 'Loads, member capacity, bearing, connections, stability, vibration, deflection, creep, transfer and foundation design require the engineer of record.';
const finite = value => typeof value === 'number' && Number.isFinite(value);

/** An exact cell can be cited as published guidance, never used as approval.
 * Data is injected so this module stays browser-compatible and cannot import the model.
 */
export function lookupPublishedSupportCell(input = {}, tableData) {
  const empty = {status:'not_requested',referenceOnly:true,structuralApproval:false,recordId:null,
    publishedCellStatus:null,conditionsId:null,provenance:[]};
  if (!tableData || !Array.isArray(tableData.tables) || !Array.isArray(tableData.records)) return empty;
  const application = Object.hasOwn(input,'application') ? input.application : 'floor';
  const loadKind = Object.hasOwn(input,'loadKind') ? input.loadKind : (application === 'floor' ? 'floor_live' : application === 'roof' ? 'roof_snow' : null);
  const loadPsf = application === 'roof' ? input.snowPsf ?? input.loadPsf : input.livePsf ?? input.loadPsf;
  const deadPsf = input.superimposedDeadPsf;
  const spanIn = input.spanIn;
  const species=Object.hasOwn(input,'species')?input.species:'Southern Pine';
  const grade=Object.hasOwn(input,'grade')?input.grade:'V3+';
  const axis=Object.hasOwn(input,'axis')?input.axis:'major';
  if (!['floor','roof'].includes(application) || loadKind !== (application === 'floor' ? 'floor_live' : 'roof_snow') ||
      species !== 'Southern Pine' || grade !== 'V3+' || axis !== 'major' ||
      input.openings !== false || input.modifiedPanel !== false)
    return {...empty,status:'outside_source_scope'};
  if (![loadPsf,deadPsf,spanIn].every(finite) || typeof input.layup !== 'string')
    return {...empty,status:'no_exact_published_cell'};
  const table = tableData.tables.find(t => t.load_kind === loadKind && t.load_psf === loadPsf);
  const record = table && tableData.records.find(r => r.table_id === table.id &&
    r.superimposed_dead_load_psf === deadPsf && r.span_in === spanIn && r.layup === input.layup);
  if (!record) return {...empty,status:'no_exact_published_cell'};
  return {...empty,status:'exact_published_cell',recordId:record.id,publishedCellStatus:record.status,
    conditionsId:table.conditions_id,provenance:(record.provenance ?? table.provenance ?? []).map(p=>({...p}))};
}

/** Additional engineering inputs cannot fill missing source applicability by assertion. */
export function evaluateSupportPolicy(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Support policy: provide an input object');
  const records = input.conditions?.records ?? (Array.isArray(input.conditions) ? input.conditions : []);
  const condition = records.find(r => r.id === 'spec_span_guidance') ??
    (input.conditions && !Array.isArray(input.conditions) && input.conditions.id === 'spec_span_guidance' ? input.conditions : null);
  const reference = lookupPublishedSupportCell(input, input.tableData);
  const reasons = [missingBoundary,missingBearing,finalDesign];
  const application = input.application ?? 'floor';
  const loadPsf=application==='roof'?input.snowPsf??input.loadPsf:input.livePsf??input.loadPsf;
  if (!finite(loadPsf) || !finite(input.superimposedDeadPsf))
    reasons.push(`${application==='roof'?'Roof snow':'Floor live'} load and superimposed dead load have not both been established; the panel self-weight is already included in the source tables.`);
  if (reference.status === 'exact_published_cell') reasons.push('An exact published cell is a source reference only; its printed compliance status grants no approval for this support layout.');
  if (reference.status === 'no_exact_published_cell') reasons.push('No exact published span/load/layup cell matches these inputs; no interpolation, extrapolation or monotonic inference is performed.');
  if (input.openings === true || input.modifiedPanel === true) reasons.push('Openings or modified panels fall outside the unmodified table reference scope.');
  else if (input.tableData && (input.openings !== false || input.modifiedPanel !== false))
    reasons.push('The absence of openings and modified panels has not been explicitly established; unmodified-panel source scope remains unverified.');
  if (application === 'balcony' || input.balcony === true)
    reasons.push('The retrieved sources provide no balcony three-edge-support, backspan or cantilever table; the conditional roof-overhang note on Manual p35 is not a balcony allowance.');
  if (application === 'roof' || input.roofOverhang === true)
    reasons.push('Roof geometry and the conditional overhang note do not evaluate roof bearing, cantilever capacity or connections.');
  if (input.exposed === true || input.balcony === true || application === 'balcony') {
    const established = input.dryService === true && finite(input.equilibriumMoisturePct) && input.equilibriumMoisturePct >= 0 && input.equilibriumMoisturePct < 16;
    reasons.push(established
      ? 'The stated dry-service moisture input does not establish complete exterior detailing or source applicability for an exposed assembly.'
      : 'ESR-5053 requires dry service with equilibrium lumber moisture below 16%; roof cover alone does not establish exposure suitability.');
  }
  const unknownBearing = !condition || condition.bearing_length_in === null || !finite(condition.bearing_length_in);
  return {status:SUPPORT_STRUCTURAL_STATUS,structuralApproval:false,reference,reasons,
    gates:{sourceSupportCondition:condition?.support_condition ?? supportSourceFacts.span.supportCondition,
      sourceBearingLengthIn:unknownBearing ? null : condition.bearing_length_in,
      completeBoundaryModel:'unspecified_in_retrieved_guidance',applicability:'unverified',
      engineeredMembers:'not_evaluated',connections:'not_evaluated',foundation:'unsized',
      interpolation:false,extrapolation:false,equations:false,factorsApplied:false,memberStrengths:false},
    provenance:(condition?.provenance ?? [
      {source_id:'spec',pdf_page:14,printed_page:14,locator:'Span introduction'},
      {source_id:'spec',pdf_page:18,printed_page:18,locator:'Notes 1–5'},
      {source_id:'esr',pdf_page:2,printed_page:2,locator:'4.3'},
      {source_id:'esr',pdf_page:3,printed_page:3,locator:'5.2'},
    ]).map(p=>({...p})),
    assumptions:[`Manual target ${input.manualTargetBayIn ?? supportConceptAssumptions.manualTargetBayIn} inches is a chosen geometric comparison assumption.`,
      'Editable timber sections are chosen concept dimensions without a beam catalog or verified member strengths.',
      'Sterling manufactures the catalog CLT; glulam design, procurement and delivery are through trusted US partners.',
      ...(application==='roof'?[
        'Roof beams use chosen horizontal widths and vertical depths; raking and face-transition clipping are conceptual geometry without a standard glulam section approval.',
        'Roof snow load is distinct from floor live load; a floor live-load input is never used as roof snow demand.',
        'Roof projected clear distance, slope-face clear distance, geometric surface interval and actual panel cut length with bevel allowance are separate quantities.',
      ]:[])]};
}

export const supportPolicy = Object.freeze({status:SUPPORT_STRUCTURAL_STATUS,
  structuralApproval:false,sources:supportSourceFacts,conceptAssumptions:supportConceptAssumptions,
  evaluate:evaluateSupportPolicy});
