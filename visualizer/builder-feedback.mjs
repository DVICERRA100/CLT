/** Short presentation copy. Validation messages and canonical identities stay intact. */
// Engine messages a person can trigger while designing, rewritten as plain next steps.
const plainRules=[
 [/A wall already occupies part of this line/,()=>'There’s already a wall there. Click it to change it.'],
 [/An enclosed room or exterior needs this boundary/,()=>'This wall belongs to a room. Delete the room to remove the wall.'],
 [/diagonal boundaries are not supported/,()=>'Walls run straight across or straight along the plan. Diagonals aren’t supported.'],
 [/boundary (intersects or touches itself|doubles back)/,()=>'That shape folds back on itself. Try a simpler outline.'],
 [/A boundary cannot belong to more than two rooms|\brooms? (would )?overlap/i,()=>'Rooms can’t overlap. Draw it beside the other room.'],
 [/Draw an enclosed rectangle with positive width and depth|endpoints must differ/,()=>'Drag a little further to draw it.'],
 [/^(Room|Zone) (.+) is locked; this edit would change its geometry/,m=>(m[2]??'That room')+' is set to keep its size. Untick “Keep size” to change it.'],
 [/(\S+ )?(.+) is locked; unlock it before editing/,m=>m[2]+' is locked. Unlock it first.'],
 [/This endpoint is attached to the exterior/,()=>'That end is fixed to an outside wall. Drag the outside wall to resize the house instead.'],
 [/This move would make a connected wall diagonal/,()=>'That would bend a connected wall. Move the connected wall first.'],
 [/Move a room boundary perpendicular to itself/,()=>'Drag a wall sideways to move it, or drag its end to change its length.'],
 [/Stretch an endpoint along the existing/,()=>'Drag the end along the wall’s own direction.'],
 [/The stretched endpoint must stay beyond the opposite endpoint/,()=>'That would make the wall shorter than nothing. Drag less far.'],
 [/falls outside the occupied enclosure/,()=>'That would end up outside the house.'],
 [/The footprint is locked/,()=>'The footprint is locked in Construction details. Unlock it to change the outline.'],
 [/Occupied footprint is .* below the .* minimum/,()=>'That’s smaller than the minimum footprint set in Construction details.'],
 [/Overall dimensions must be 48–1200 inches/,()=>'Keep each side between 4 ft and 100 ft.'],
 [/Support members .* overlap in positive volume/,()=>'Beams can’t cross. End it beside the other beam, or move one of them.'],
];
export function conciseBuilderFeedback(message,project=null){
 const text=String(message??''),conflict=/^Column \S+ conflicts with (retained legacy )?keep-open zone (.+)$/.exec(text);
 if(conflict){
  const zones=[...(project?.architecture?.floors??[]).flatMap(f=>f.zones??[]),...(project?.shell?.supportLayout?.keepOpenZones??[])],zone=zones.find(z=>z.id===conflict[2]||z.name===conflict[2]);
  const name=zone?.name??(/^(zone-\d+|legacy[-_])/.test(conflict[2])?'the keep-open area':conflict[2]);
  return 'Column can’t go in '+name+'.';
 }
 if(/^Column \S+ falls outside/.test(text))return 'Place the column inside the house.';
 const objects=(project?.architecture?.floors??[]).flatMap(f=>['walls','rooms','columns','zones'].flatMap(k=>f[k]??[]));
 const named=text.replace(/\b(Wall|Column|room|zone|Room|Zone) ((?:wall|column|room|zone)-\d+)\b/g,(_,kind,id)=>{const o=objects.find(o=>o.id===id);return o?.name?kind+' '+o.name:kind;});
 for(const [pattern,say] of plainRules){const m=pattern.exec(named);if(m)return say(m);}
 return named;
}
