/** Material accounting from the same closed solids used by the viewer.
 * Canonical volume is cubic inches. No prices or structural calculations.
 */
export function materialQuantities(model, solids) {
  const pieces = new Map(model.pieces.map(p => [p.id, p]));
  const parts = new Map(solids.parts.filter(p => p.material === 'clt').map(p => [p.pieceId || p.id, p]));
  let demanded=0, assigned=0, blank=0, assignedBlank=0, profile=0, shape=0;
  const warnings=[];
  for (const piece of pieces.values()) {
    const part=parts.get(piece.id);
    if (!part || !Number.isFinite(part.volumeIn3) || part.volumeIn3 < 0) throw Error(`Missing physical quantity for ${piece.id}`);
    const gross=piece.cutWidth*piece.cutLength*piece.thickness;
    const pre=part.baseVolumeIn3 ?? part.preMachiningVolumeIn3 ?? part.originalVolumeIn3 ?? part.rawVolumeIn3;
    const cut=part.removedVolumeIn3 ?? (Number.isFinite(pre)?pre-part.volumeIn3:null);
    demanded+=part.volumeIn3; blank+=gross;
    if (piece.stockId) {assigned+=part.volumeIn3; assignedBlank+=gross;}
    if (Number.isFinite(pre) && Number.isFinite(cut)) {
      if (cut < -1e-5 || gross-pre < -1e-5) warnings.push(`${piece.id}: blank/solid accounting requires review`);
      profile+=cut; shape+=gross-pre;
    } else warnings.push(`${piece.id}: pre-machining volume unavailable`);
  }
  const catalog=new Map(model.catalogRecords?.map(c=>[c.id,c])||[]);
  const thick=stock=>stock.thickness ?? catalog.get(stock.sku)?.thickness_in ?? model.pieces.find(p=>p.stockId===stock.id)?.thickness;
  const purchased=model.stocks.reduce((v,s)=>v+s.width*s.length*thick(s),0);
  const potential=model.stocks.reduce((v,s)=>v+s.free.filter(f=>f.w>=12&&f.l>=12).reduce((a,f)=>a+f.w*f.l*thick(s),0),0);
  if (!Number.isFinite(purchased) || !Number.isFinite(potential)) throw Error('Stock thickness unavailable for material accounting');
  const splineParts=solids.parts.filter(p=>p.material==='plywood');
  const unresolved=(solids.outlines||[]).filter(p=>p.material==='plywood'||p.application==='spline').length;
  const timberParts=solids.parts.filter(p=>['glulam','generic_timber'].includes(p.material));
  const glulamVolumeIn3=timberParts.filter(p=>p.material==='glulam').reduce((n,p)=>n+p.volumeIn3,0);
  const genericTimberVolumeIn3=timberParts.filter(p=>p.material==='generic_timber').reduce((n,p)=>n+p.volumeIn3,0);
  const memberQuantities=timberParts.map(p=>({id:p.id,assemblyId:p.assemblyId??p.supportAssemblyId,supportAssemblyId:p.supportAssemblyId??p.assemblyId,application:p.application,material:p.material,supportedFloor:p.supportedFloor,storyIndex:p.storyIndex,ownerStoryIndex:p.ownerStoryIndex??p.storyIndex,targetKind:p.targetKind??(p.supportedFloor==='roof'?'roof':'floor'),surfaceId:p.surfaceId??null,baseDomainId:p.baseDomainId??null,faceId:p.faceId??null,segmentId:p.segmentId??null,sectionWidthIn:p.sectionWidthIn,sectionDepthIn:p.sectionDepthIn,sectionDepthInterpretation:p.sectionDepthInterpretation??(p.application==='beam'?'vertical_concept_depth':'world_y_section_depth'),lengthIn:p.lengthIn,projectedLengthIn:p.projectedLengthIn??p.lengthIn,profileLengthIn:p.profileLengthIn??p.lengthIn,segmentProjectedLengthIn:p.segmentProjectedLengthIn??p.projectedLengthIn??p.lengthIn,segmentProfileLengthIn:p.segmentProfileLengthIn??p.profileLengthIn??p.lengthIn,assemblyProjectedLengthIn:p.assemblyProjectedLengthIn??p.projectedLengthIn??p.lengthIn,assemblyProfileLengthIn:p.assemblyProfileLengthIn??p.profileLengthIn??p.lengthIn,beamSpansScope:p.beamSpansScope??'assembly_between_column_contacts',actualVolumeIn3:p.volumeIn3,grossVolumeIn3:p.grossVolumeIn3??p.volumeIn3,shapeTrimVolumeIn3:p.shapeTrimVolumeIn3??0,beamClearSpansIn:[...(p.beamClearSpansIn??[])],projectedBeamClearSpansIn:[...(p.beamProjectedClearSpansIn??p.projectedBeamClearSpansIn??p.beamClearSpansIn??[])],profileBeamClearSpansIn:[...(p.profileBeamClearSpansIn??p.slopeBeamClearSpansIn??p.beamClearSpansIn??[])],stockCount:null,sku:null,procurementStatus:'unresolved',quantityScope:'concept_gross_member',source:p.source,structuralStatus:'NOT_EVALUATED',structuralApproval:false}));
  if((model.supports?.members??[]).length!==timberParts.length)throw Error('Conceptual support member quantity is missing a closed solid');
  return {
    units:'cubic_inches',
    demandedCltVolumeIn3:demanded, assignedCltVolumeIn3:assigned,
    unassignedCltVolumeIn3:demanded-assigned, grossBlankVolumeIn3:blank,
    assignedBlankVolumeIn3:assignedBlank, purchasedCltVolumeIn3:model.bad.length?null:purchased,
    partialPurchasedCltVolumeIn3:purchased,
    machiningRemovedVolumeIn3:warnings.length?null:profile,
    shapeTrimVolumeIn3:warnings.length?null:shape,
    potentialOffcutVolumeIn3:model.bad.length?null:potential,
    partialPotentialOffcutVolumeIn3:potential,
    assignedScrapVolumeIn3:model.bad.length?null:purchased-assigned-potential,
    partialAssignedScrapVolumeIn3:purchased-assigned-potential,
    volumeUtilization:model.bad.length?null:(purchased?assigned/purchased:null),
    splineVolumeIn3:unresolved?null:splineParts.reduce((n,p)=>n+p.volumeIn3,0),
    physicalSplinePieces:splineParts.length, unresolvedSplinePieces:unresolved,
    bearingWallCltVolumeIn3:solids.parts.filter(p=>p.material==='clt'&&p.application==='bearing_wall').reduce((n,p)=>n+p.volumeIn3,0),
    glulamVolumeIn3,genericTimberVolumeIn3,supportMemberVolumeIn3:glulamVolumeIn3+genericTimberVolumeIn3,grossMemberVolumeIn3:timberParts.reduce((n,p)=>n+(p.grossVolumeIn3??p.volumeIn3),0),memberShapeTrimVolumeIn3:timberParts.reduce((n,p)=>n+(p.shapeTrimVolumeIn3??0),0),
    supportMemberStockCount:null,memberQuantities,
    hardwareCount:null, price:null, structuralStatus:'NOT_EVALUATED',structuralApproval:false, warnings
  };
}
